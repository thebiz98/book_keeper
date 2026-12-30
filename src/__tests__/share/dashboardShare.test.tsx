import { describe, it, expect, beforeEach } from 'vitest';
import { render } from '../testUtils';
import { installApi, waitFor, click, bodyText } from '../pages/helpers';
import { DashboardPage, resetDashboardCache } from '@/pages/DashboardPage';
import { useAppStore } from '@/store/useAppStore';

const low = { id: 1, name: 'Pencil', category: null, baseUnit: 'PCS', currentStock: 1, defaultSalePrice: 5, mrp: null, lowStockThreshold: 10 };
const metrics = {
  todaySalesAmount: 0, todaySalesCount: 0, todayPurchaseAmount: 0, todayPurchaseCount: 0, totalStockValuation: 0,
  customerReceivables: 0, vendorPayables: 0, cashInHand: 0, todayExpensesAmount: 0,
};
const share = () => document.querySelector('[data-testid="share-low-stock"]');

describe('Dashboard low stock share', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    window.history.replaceState(null, '', '/');
    useAppStore.setState({ activeRoute: 'dashboard' });
    resetDashboardCache();
  });

  it('hands off to Inventory with the shareLowStock param', async () => {
    installApi({ getDashboardMetrics: metrics, getLowStockAlerts: [low], getRecentTransactions: [] });
    render(<DashboardPage />);
    await waitFor(() => bodyText().includes('Pencil'));
    click(share()!);
    expect(useAppStore.getState().activeRoute).toBe('inventory');
    expect(new URL(window.location.href).searchParams.get('shareLowStock')).toBe('1');
  });

  it('has no Share button without low stock items', async () => {
    installApi({ getDashboardMetrics: metrics, getLowStockAlerts: [], getRecentTransactions: [] });
    render(<DashboardPage />);
    await waitFor(() => bodyText().includes('No items below'));
    expect(share()).toBeNull();
  });
});
