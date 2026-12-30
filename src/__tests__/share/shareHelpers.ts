import { vi } from 'vitest';
import type { ItemSearchResult } from '@/types';
import { makeItem } from '../inventory/testHelpers';

/** `n` items, names that sort in id order. */
export function manyItems(n: number, over: (i: number) => Partial<ItemSearchResult> = () => ({})): ItemSearchResult[] {
  return Array.from({ length: n }, (_, i) =>
    makeItem({ itemId: i + 1, name: `Item ${String(i + 1).padStart(3, '0')}`, ...over(i + 1) }),
  );
}

/** A catalog that pages, searches and filters like the backend. */
export function catalog(items: ItemSearchResult[]) {
  return vi.fn(async (f: { search?: string | null; lowStockOnly?: boolean | null; page?: number; limit?: number }) => {
    const rows = items.filter(
      (i) => (!f.lowStockOnly || i.isLowStock) && (!f.search || i.name.toLowerCase().includes(f.search.toLowerCase())),
    );
    const page = f.page ?? 1;
    const limit = f.limit ?? 50;
    return { items: rows.slice((page - 1) * limit, page * limit), total: rows.length, page, limit };
  });
}
