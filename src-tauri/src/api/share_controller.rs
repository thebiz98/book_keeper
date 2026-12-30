//! Save / share the printable document in `#print-root`: PDF or PNG pages from WebView2, then the
//! Windows share window.

use tauri::WebviewWindow;
use crate::core::dtos::ExportFormat;
use crate::core::error::AppError;

/// Writes the current page as PDF or PNG pages and returns the file paths. `dest` is the path the
/// save dialog returned; `None` writes `file_name` into the share folder.
#[tauri::command]
pub async fn export_document(
    window: WebviewWindow,
    format: ExportFormat,
    dest: Option<String>,
    file_name: String,
    overwrite: bool,
) -> Result<Vec<String>, AppError> {
    #[cfg(windows)]
    return native::export_document(window, format, dest, file_name, overwrite).await;
    #[cfg(not(windows))]
    {
        let _ = (window, format, dest, file_name, overwrite);
        Err(AppError::OperationNotAllowed("Saving as PDF or image needs Windows".into()))
    }
}

/// Opens the Windows share window with files made by `export_document` (share folder only).
#[tauri::command]
pub async fn share_files(window: WebviewWindow, paths: Vec<String>, title: String) -> Result<(), AppError> {
    #[cfg(windows)]
    return native::share_files(window, paths, title).await;
    #[cfg(not(windows))]
    {
        let _ = (window, paths, title);
        Err(AppError::OperationNotAllowed("Sharing needs Windows".into()))
    }
}

#[cfg(windows)]
mod native {
    use std::cell::RefCell;
    use std::path::{Path, PathBuf};
    use std::sync::mpsc;
    use std::time::{Duration, SystemTime};

    use tauri::WebviewWindow;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Environment6, ICoreWebView2_7, COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT,
    };
    use webview2_com::PrintToPdfCompletedHandler;
    use windows::core::{factory, AgileReference, Interface, Ref, HSTRING, PCWSTR};
    use windows::ApplicationModel::DataTransfer::{DataRequestedEventArgs, DataTransferManager};
    use windows::Data::Pdf::{PdfDocument, PdfPageRenderOptions};
    use windows::Foundation::TypedEventHandler;
    use windows::Graphics::Imaging::{
        BitmapAlphaMode, BitmapDecoder, BitmapEncoder, BitmapPixelFormat, BitmapTransform, ColorManagementMode,
        ExifOrientationMode,
    };
    use windows::Storage::Streams::{DataReader, InMemoryRandomAccessStream};
    use windows::Storage::{IStorageItem, StorageFile};
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::Shell::IDataTransferManagerInterop;
    use windows::UI::Color;
    use windows_collections::IIterable;

    use crate::api::run_blocking;
    use crate::core::dtos::ExportFormat;
    use crate::core::error::AppError;
    use crate::services::r#impl::share_export as files;

    const PRINT_TIMEOUT: Duration = Duration::from_secs(60);
    const IMAGE_WIDTH: u32 = 1600;
    const MM_PER_INCH: f64 = 25.4;

    fn print_error(e: impl std::fmt::Display) -> AppError {
        AppError::IoError(format!("Could not create the PDF: {e}"))
    }

    fn image_error(e: impl std::fmt::Display) -> AppError {
        AppError::IoError(format!("Could not create the images: {e}"))
    }

    fn share_error(e: impl std::fmt::Display) -> AppError {
        AppError::IoError(format!("Could not open the share window: {e}"))
    }

    pub async fn export_document(
        window: WebviewWindow,
        format: ExportFormat,
        dest: Option<String>,
        file_name: String,
        overwrite: bool,
    ) -> Result<Vec<String>, AppError> {
        let ext = match format {
            ExportFormat::Pdf => "pdf",
            ExportFormat::Png => "png",
        };
        // (folder, stem) of the outputs; `confirmed` is set only for a user-chosen path.
        let confirmed = dest.map(|d| d.trim().to_string()).filter(|d| !d.is_empty());
        let (dir, stem) = match &confirmed {
            Some(d) => {
                let path = files::with_format_extension(d, ext);
                let dir = path.parent().map(Path::to_path_buf).unwrap_or_default();
                let stem = path.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
                if !dir.is_dir() || stem.is_empty() {
                    return Err(AppError::ValidationError {
                        field: "dest".into(),
                        message: "Choose a file in an existing folder".into(),
                    });
                }
                (dir, stem)
            }
            None => {
                let dir = files::share_dir();
                std::fs::create_dir_all(&dir)?;
                files::remove_old_files(&dir, files::SHARE_MAX_AGE, SystemTime::now());
                (dir, files::sanitise_file_name(&file_name))
            }
        };
        let targets = move |pages: usize| -> Result<Vec<PathBuf>, AppError> {
            let stem = match &confirmed {
                Some(_) => stem.clone(),
                None => files::free_stem(&dir, &stem, ext, pages),
            };
            let paths: Vec<PathBuf> = files::output_names(&stem, ext, pages).iter().map(|n| dir.join(n)).collect();
            if let Some(d) = &confirmed {
                files::check_overwrite(&paths, d, overwrite)?;
            }
            Ok(paths)
        };

        match format {
            ExportFormat::Pdf => {
                let target = targets(1)?.remove(0);
                let tmp = files::temp_path(&target);
                if let Err(e) = print_pdf(&window, &tmp).await {
                    let _ = std::fs::remove_file(&tmp);
                    return Err(e);
                }
                files::commit_files(&[(tmp, target)])
            }
            ExportFormat::Png => {
                let pdf = std::env::temp_dir().join(format!("bk_print_{}.pdf", uuid::Uuid::new_v4().simple()));
                let printed = print_pdf(&window, &pdf).await;
                let result = match printed {
                    Ok(()) => {
                        let source = pdf.clone();
                        run_blocking(move || {
                            let pages = render_pages(&source).map_err(image_error)?;
                            files::write_files(&targets(pages.len())?, &pages)
                        })
                        .await
                    }
                    Err(e) => Err(e),
                };
                let _ = std::fs::remove_file(&pdf);
                result
            }
        }
    }

    /// Prints the webview to an A4 PDF at `path`.
    async fn print_pdf(window: &WebviewWindow, path: &Path) -> Result<(), AppError> {
        let (tx, rx) = mpsc::channel::<Result<(), String>>();
        let target = HSTRING::from(path.as_os_str());
        // Runs on the main thread: only starts the print, the handler reports the outcome.
        window
            .with_webview(move |webview| {
                let done = tx.clone();
                let start = move || -> windows::core::Result<()> {
                    unsafe {
                        let core: ICoreWebView2_7 = webview.controller().CoreWebView2()?.cast()?;
                        let environment: ICoreWebView2Environment6 = webview.environment().cast()?;
                        let settings = environment.CreatePrintSettings()?;
                        settings.SetOrientation(COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT)?;
                        settings.SetScaleFactor(1.0)?;
                        settings.SetPageWidth(8.27)?;
                        settings.SetPageHeight(11.69)?;
                        settings.SetMarginTop(8.0 / MM_PER_INCH)?;
                        settings.SetMarginBottom(8.0 / MM_PER_INCH)?;
                        settings.SetMarginLeft(10.0 / MM_PER_INCH)?;
                        settings.SetMarginRight(10.0 / MM_PER_INCH)?;
                        settings.SetShouldPrintHeaderAndFooter(false)?;
                        let handler = PrintToPdfCompletedHandler::create(Box::new(move |status, success| {
                            let outcome = match status {
                                Ok(()) if success => Ok(()),
                                Ok(()) => Err("the file could not be written".to_string()),
                                Err(e) => Err(e.to_string()),
                            };
                            let _ = done.send(outcome);
                            Ok(())
                        }));
                        core.PrintToPdf(PCWSTR(target.as_ptr()), &settings, &handler)
                    }
                };
                if let Err(e) = start() {
                    let _ = tx.send(Err(e.to_string()));
                }
            })
            .map_err(print_error)?;
        run_blocking(move || match rx.recv_timeout(PRINT_TIMEOUT) {
            Ok(outcome) => outcome.map_err(print_error),
            Err(e) => Err(print_error(e)),
        })
        .await
    }

    /// Every page of the PDF as PNG bytes, about `IMAGE_WIDTH` wide; the last one is cropped.
    fn render_pages(pdf: &Path) -> windows::core::Result<Vec<Vec<u8>>> {
        let file = StorageFile::GetFileFromPathAsync(&HSTRING::from(pdf.as_os_str()))?.join()?;
        let document = PdfDocument::LoadFromFileAsync(&file)?.join()?;
        let options = PdfPageRenderOptions::new()?;
        options.SetDestinationWidth(IMAGE_WIDTH)?;
        options.SetBackgroundColor(Color { A: 255, R: 255, G: 255, B: 255 })?;
        let count = document.PageCount()?;
        (0..count)
            .map(|i| {
                let stream = InMemoryRandomAccessStream::new()?;
                document.GetPage(i)?.RenderWithOptionsToStreamAsync(&stream, &options)?.join()?;
                if i + 1 == count {
                    crop_bottom(&stream)
                } else {
                    read_all(&stream)
                }
            })
            .collect()
    }

    fn crop_bottom(page: &InMemoryRandomAccessStream) -> windows::core::Result<Vec<u8>> {
        page.Seek(0)?;
        let decoder = BitmapDecoder::CreateAsync(page)?.join()?;
        let (width, height) = (decoder.PixelWidth()?, decoder.PixelHeight()?);
        let pixels = decoder
            .GetPixelDataTransformedAsync(
                BitmapPixelFormat::Bgra8,
                BitmapAlphaMode::Premultiplied,
                &BitmapTransform::new()?,
                ExifOrientationMode::IgnoreExifOrientation,
                ColorManagementMode::DoNotColorManage,
            )?
            .join()?
            .DetachPixelData()?;
        let keep = files::crop_height(&pixels, width as usize, height as usize);

        let out = InMemoryRandomAccessStream::new()?;
        let encoder = BitmapEncoder::CreateAsync(BitmapEncoder::PngEncoderId()?, &out)?.join()?;
        encoder.SetPixelData(
            BitmapPixelFormat::Bgra8,
            BitmapAlphaMode::Premultiplied,
            width,
            keep as u32,
            96.0,
            96.0,
            &pixels[..keep * width as usize * 4],
        )?;
        encoder.FlushAsync()?.join()?;
        read_all(&out)
    }

    fn read_all(stream: &InMemoryRandomAccessStream) -> windows::core::Result<Vec<u8>> {
        let size = stream.Size()? as u32;
        let reader = DataReader::CreateDataReader(&stream.GetInputStreamAt(0)?)?;
        reader.LoadAsync(size)?.join()?;
        let mut bytes = vec![0; size as usize];
        reader.ReadBytes(&mut bytes)?;
        Ok(bytes)
    }

    thread_local! {
        /// Main thread only: the manager and the handler token of the last share.
        static SHARE: RefCell<Option<(DataTransferManager, i64)>> = const { RefCell::new(None) };
    }

    pub async fn share_files(window: WebviewWindow, paths: Vec<String>, title: String) -> Result<(), AppError> {
        if paths.is_empty() {
            return Err(AppError::ValidationError { field: "paths".into(), message: "Nothing to share".into() });
        }
        let shared = run_blocking(move || {
            let dir = files::share_dir();
            paths
                .iter()
                .map(|p| {
                    let path = files::file_in_dir(&dir, p)?;
                    StorageFile::GetFileFromPathAsync(&HSTRING::from(path.as_os_str()))
                        .and_then(|op| op.join())
                        // Agile reference: carries the file to the main thread.
                        .and_then(|file| AgileReference::new(&file))
                        .map_err(share_error)
                })
                .collect::<Result<Vec<_>, _>>()
        })
        .await?;
        // The share window refuses a package without a title.
        let title = match title.trim() {
            "" => "Book Keeper".to_string(),
            t => t.to_string(),
        };

        let hwnd = window.hwnd().map_err(share_error)?.0 as isize;
        let (tx, rx) = mpsc::channel();
        window
            .run_on_main_thread(move || {
                let _ = tx.send(show_share_window(HWND(hwnd as *mut _), shared, title));
            })
            .map_err(share_error)?;
        run_blocking(move || rx.recv().map_err(share_error)?.map_err(share_error)).await
    }

    fn show_share_window(hwnd: HWND, files: Vec<AgileReference<StorageFile>>, title: String) -> windows::core::Result<()> {
        let interop = factory::<DataTransferManager, IDataTransferManagerInterop>()?;
        let manager: DataTransferManager = unsafe { interop.GetForWindow(hwnd)? };
        if let Some((previous, token)) = SHARE.take() {
            let _ = previous.RemoveDataRequested(token);
        }
        let title = HSTRING::from(title);
        let token = manager.DataRequested(&TypedEventHandler::new(
            move |_, args: Ref<DataRequestedEventArgs>| {
                let data = args.ok()?.Request()?.Data()?;
                data.Properties()?.SetTitle(&title)?;
                let items = files.iter().map(|f| f.resolve()?.cast().map(Some)).collect::<windows::core::Result<Vec<_>>>()?;
                data.SetStorageItems(&IIterable::<IStorageItem>::from(items), true)
            },
        ))?;
        SHARE.set(Some((manager, token)));
        unsafe { interop.ShowShareUIForWindow(hwnd) }
    }
}
