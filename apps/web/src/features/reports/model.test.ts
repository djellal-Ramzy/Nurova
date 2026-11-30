import { describe, expect, it } from 'vitest';
import { attributionRange, chartRows, columnsFor, csvFilename, tabFromParams } from './model';

describe('tabFromParams', () => {
  it('reads the tab from the URL, unknown or missing → sales', () => {
    expect(tabFromParams(new URLSearchParams('tab=wilayas'))).toBe('wilayas');
    expect(tabFromParams(new URLSearchParams('tab=campaigns'))).toBe('campaigns');
    expect(tabFromParams(new URLSearchParams('tab=profits'))).toBe('sales');
    expect(tabFromParams(new URLSearchParams())).toBe('sales');
  });
});

describe('columnsFor', () => {
  it('the margin column only with reports.financial', () => {
    expect(columnsFor('products', false).map((column) => column.id)).not.toContain('margin');
    expect(columnsFor('products', true).map((column) => column.id)).toContain('margin');
  });

  it('every tab has columns; non-product tabs are the same with or without reports.financial', () => {
    expect(columnsFor('sales', false).map((column) => column.id)).toEqual(['date', 'placed', 'confirmed', 'delivered', 'deliveredMoney', 'refusedOrReturned']);
    expect(columnsFor('wilayas', true)).toEqual(columnsFor('wilayas', false));
  });
});

describe('csvFilename', () => {
  it('report-<kind>-<from>-<to>.csv', () => {
    expect(csvFilename('carriers', { from: '2026-11-01', to: '2026-11-30' })).toBe('report-carriers-2026-11-01-2026-11-30.csv');
  });
});

describe('attributionRange', () => {
  it('Algiers days to instants: first day 00:00 to the day after the last, exclusive', () => {
    expect(attributionRange({ from: '2026-11-01', to: '2026-11-30' })).toEqual({ from: '2026-11-01T00:00:00+01:00', to: '2026-12-01T00:00:00+01:00' });
  });
});

describe('chartRows', () => {
  const campaign = (source: string, campaignName: string, deliveredRevenue: string) => ({ source, medium: null, campaign: campaignName, orders: 1, confirmed: 1, delivered: 1, returned: 0, cancelled: 0, deliveredRevenue });

  it('campaigns are summed per source and ranked by money', () => {
    const rows = [campaign('facebook', 'a', '100.00'), campaign('tiktok', 'b', '250.00'), campaign('facebook', 'c', '200.00')];
    expect(chartRows('campaigns', rows)).toEqual([
      { label: 'facebook', value: Number('300') },
      { label: 'tiktok', value: Number('250') },
    ]);
  });

  it('rows without a value are left out', () => {
    const carrier = { providerId: 'p', name: 'Yalidine', shipped: 1, delivered: 0, refusedOrReturned: 0, deliveryRate: null, averageDeliveryDays: null };
    expect(chartRows('carriers', [carrier])).toEqual([]);
  });
});
