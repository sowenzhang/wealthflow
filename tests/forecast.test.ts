import { describe, expect, it } from 'vitest';
import { forecastPlan, monthlyForecastMetrics, planForecast } from '../src/domain/forecast';
import { createEmptyPlan, type Plan, type PurchaseSchedule, type TransferSchedule } from '../src/domain/plan';
import { formatCash } from '../src/domain/money';
import { parseBackup, serializeBackup } from '../src/storage/backup';
import { deleteAccount } from '../src/domain/changes';

function fixture(start = '2027-07-01'): Plan {
  const plan = createEmptyPlan(start, 'synthetic-forecast');
  plan.accounts = [
    { accountId: 'checking', name: 'Synthetic checking', kind: 'spendable', snapshotDate: start, startingCashCents: 100000, startingHoldings: [] },
    { accountId: 'hysa', name: 'Synthetic HYSA', kind: 'savings', snapshotDate: start, startingCashCents: 0, startingHoldings: [] },
    { accountId: 'brokerage', name: 'Synthetic brokerage', kind: 'brokerage', snapshotDate: start, startingCashCents: 0, startingHoldings: [] },
    { accountId: 'college', name: 'Synthetic 529', kind: '529', snapshotDate: start, startingCashCents: 0, startingHoldings: [] },
  ];
  plan.incomeSchedules = [{
    scheduleId: 'salary', targetAccountId: 'checking', amountCents: 300000, label: 'Synthetic salary', active: true, startDate: start,
    recurrence: { type: 'semimonthly', anchorDate: start, days: [15, 'last-day'], weekendPolicy: 'none' },
  }];
  plan.assetReferences = [{
    assetId: 'fund', identifier: 'SYNTHETIC', name: 'Synthetic fund', referencePriceCents: 1000,
    referenceDate: start, annualPriceReturnPercent: 0, sharePrecision: 12,
  }];
  return plan;
}

function transfer(plan: Plan, scheduleId: string, amountCents: number, destinationAccountId: string): TransferSchedule {
  return { scheduleId, sourceAccountId: 'checking', destinationAccountId, amountCents,
    startDate: plan.asOfDate, active: true, recurrence: { type: 'per-paycheck', incomeScheduleId: 'salary' } };
}

function buy(plan: Plan, date: string, amountCents = 5000, scheduleId = 'buy'): PurchaseSchedule {
  return { scheduleId, fundingAccountId: 'brokerage', destinationAccountId: 'brokerage', assetId: 'fund',
    amountCents, fractionalShares: true, startDate: plan.asOfDate, active: true,
    recurrence: { type: 'once', anchorDate: date, weekendPolicy: 'none' } };
}

function allocatedPlan() {
  const plan = fixture();
  plan.transferSchedules = [
    transfer(plan, 'hysa-payday', 50000, 'hysa'),
    transfer(plan, 'brokerage-payday', 20000, 'brokerage'),
    { ...transfer(plan, 'college-monthly', 15000, 'college'),
      recurrence: { type: 'monthly', anchorDate: plan.asOfDate, day: 1, weekendPolicy: 'none' } },
  ];
  return plan;
}

const project = (plan: Plan, end = '2027-07-31') => forecastPlan(plan, end, 'contributions-only');

describe('Slice 2 transfers, cashflow and confidence', () => {
  it('A/B: exact income, allocations and no second saving allocation for brokerage-funded purchases', () => {
    const plan = allocatedPlan();
    const before = project(plan);
    expect(before.incomeCents).toBe(600000);
    expect(before.newAllocationsCents).toBe(155000);
    expect(before.savingRatePercent).toBeCloseTo(25.8333333333, 8);
    expect(before.unallocatedCents).toBe(445000);
    plan.purchaseSchedules = [buy(plan, '2027-07-16', 10000, 'buy-1'), buy(plan, '2027-07-30', 10000, 'buy-2')];
    const after = project(plan);
    expect(after.newAllocationsCents).toBe(before.newAllocationsCents);
    expect(after.savingRatePercent).toBe(before.savingRatePercent);
    expect(after.accounts.find((account) => account.accountId === 'brokerage')).toMatchObject({
      endingCashCents: 20000, endingHoldingsCents: 20000, endingWealthCents: 40000, newContributionsCents: 40000,
    });
    expect(after.destinationWealthCents).toBe(155000);
    plan.paycheckActuals = [{ scheduleId: 'salary', nominalOccurrenceDate: '2027-07-15', amountCents: 320000 }];
    expect(project(plan).incomeCents).toBe(620000);
    expect(project(plan).events.find((event) => event.kind === 'income')?.incomeSource).toBe('actual');
    expect(project(plan).events.filter((event) => event.scheduleId === 'hysa-payday')).toHaveLength(2);
  });

  it('F: target, cashflow and buffer are independent and an absent target receives no verdict', () => {
    const plan = fixture();
    plan.incomeSchedules = [{ ...plan.incomeSchedules[0], amountCents: 10000,
      recurrence: { type: 'once', anchorDate: '2027-07-15', weekendPolicy: 'none' } }];
    plan.transferSchedules = [transfer(plan, 'save', 2700, 'hysa')];
    expect(project(plan).targetStatus).toBe('no-target');
    plan.settings.desiredSavingsRatePercent = 25;
    plan.settings.minimumSpendableBufferCents = 110000;
    const result = project(plan);
    expect(result.targetStatus).toBe('above-target');
    expect(result.savingRatePercent).toBe(27);
    expect(result.cashflow).toBe('nonnegative');
    expect(result.bufferStatus).toBe('below-buffer');
    expect(result.warnings.some((warning) => warning.kind === 'below-buffer')).toBe(true);
  });

  it('G: reserves reduce remaining income; buffers do not get subtracted like expenses', () => {
    const plan = allocatedPlan();
    expect(project(plan).afterReserveCents).toBeUndefined();
    plan.settings.monthlyEssentialReserveCents = 300000;
    plan.settings.reserveDay = 1;
    plan.settings.minimumSpendableBufferCents = 100000;
    const result = project(plan);
    expect(result.reserveCents).toBe(300000);
    expect(result.afterReserveCents).toBe(145000);
    expect(result.unallocatedCents).toBe(445000);
    expect(result.events.find((event) => event.kind === 'reserve')?.label).toContain('planning allowance');
    expect(result.cashflow).toBe('negative');
  });

  it('H: internal transfers conserve every cent and do not increase new allocations', () => {
    const plan = fixture();
    plan.incomeSchedules = [];
    plan.accounts[2].startingCashCents = 100000;
    plan.transferSchedules = [{ ...transfer(plan, 'internal', 100000, 'hysa'), sourceAccountId: 'brokerage',
      recurrence: { type: 'once', anchorDate: plan.asOfDate, weekendPolicy: 'none' } }];
    const result = project(plan);
    expect(result.newAllocationsCents).toBe(0);
    expect(result.savingRatePercent).toBeNull();
    expect(result.destinationStartingCents).toBe(100000);
    expect(result.destinationWealthCents).toBe(100000);
    expect(result.events[0].postings.reduce((sum, posting) => sum + posting.deltaCents, 0)).toBe(0);
  });

  it('K: spendable commitments post in full with negative cash and explicit warnings', () => {
    const plan = fixture();
    plan.incomeSchedules = [];
    plan.accounts[0].startingCashCents = 0;
    plan.transferSchedules = [{ ...transfer(plan, 'commitment', 100000, 'hysa'),
      recurrence: { type: 'once', anchorDate: plan.asOfDate, weekendPolicy: 'none' } }];
    const result = project(plan);
    expect(result.accounts[0].endingCashCents).toBe(-100000);
    expect(result.accounts[1].endingCashCents).toBe(100000);
    expect(result.newAllocationsCents).toBe(100000);
    expect(result.cashflow).toBe('negative');
    expect(result.warnings).toContainEqual(expect.objectContaining({ kind: 'negative-cash', shortfallCents: 100000 }));
    expect(formatCash(-1)).toBe('-$0.01');
    expect(formatCash(-100000)).toBe('-$1,000.00');
  });

  it('skips an unfunded internal transfer without inventing credit or a partial transfer', () => {
    const plan = fixture();
    plan.incomeSchedules = [];
    plan.accounts[2].startingCashCents = 8000;
    plan.transferSchedules = [{ ...transfer(plan, 'internal', 10000, 'hysa'), sourceAccountId: 'brokerage',
      recurrence: { type: 'once', anchorDate: plan.asOfDate, weekendPolicy: 'none' } }];
    const result = project(plan);
    expect(result.events[0]).toMatchObject({ requestedCents: 10000, executedCents: 0, unfundedCents: 10000, postings: [] });
    expect(result.warnings[0]).toMatchObject({ kind: 'unfunded-transfer', shortfallCents: 2000 });
    expect(result.destinationWealthCents).toBe(8000);
  });

  it('processes same-day income, reserve, external move, internal move and buy deterministically', () => {
    const plan = fixture();
    plan.accounts[0].startingCashCents = 0;
    plan.incomeSchedules = [{ ...plan.incomeSchedules[0], amountCents: 1000,
      recurrence: { type: 'once', anchorDate: plan.asOfDate, weekendPolicy: 'none' } }];
    plan.settings.monthlyEssentialReserveCents = 100;
    plan.settings.reserveDay = 1;
    plan.transferSchedules = [
      transfer(plan, 'zzz-external', 500, 'brokerage'),
      { ...transfer(plan, 'aaa-internal', 200, 'hysa'), sourceAccountId: 'brokerage',
        recurrence: { type: 'once', anchorDate: plan.asOfDate, weekendPolicy: 'none' } },
    ];
    plan.purchaseSchedules = [buy(plan, plan.asOfDate, 100)];
    plan.assetReferences[0].referencePriceCents = 100;
    const result = project(plan);
    expect(result.events.map((event) => event.kind)).toEqual(['income', 'reserve', 'transfer', 'transfer', 'purchase']);
    expect(result.accounts[0].endingCashCents).toBe(400);
    expect(result.destinationWealthCents).toBe(500);
    expect(result.newAllocationsCents).toBe(500);
    expect(result.events.filter((event) => event.kind === 'transfer').every((event) =>
      event.postings.reduce((sum, posting) => sum + posting.deltaCents, 0) === 0)).toBe(true);
    expect(project({ ...plan, transferSchedules: [...plan.transferSchedules].reverse() })).toEqual(result);
  });

  it('refuses mixed snapshot dates without modifying inputs or assuming a reconciliation', () => {
    const plan = fixture();
    plan.accounts[1].snapshotDate = '2027-06-30';
    const before = structuredClone(plan);
    expect(() => project(plan)).toThrow('Align every account balance date');
    expect(plan).toEqual(before);
  });

  it('uses explicit reserve funding and checks each spendable account, not a misleading combined balance', () => {
    const plan = fixture();
    plan.accounts.push({ ...plan.accounts[0], accountId: 'second-checking', startingCashCents: 0 });
    plan.settings.monthlyEssentialReserveCents = 1000;
    plan.settings.reserveDay = 1;
    expect(() => project(plan)).toThrow('Choose which spendable account');
    plan.settings.reserveAccountId = 'second-checking';
    const result = project(plan);
    expect(result.cashflow).toBe('negative');
    expect(result.accounts[0].endingCashCents).toBe(700000);
    expect(result.accounts.at(-1)?.endingCashCents).toBe(-1000);
  });

  it('partial months only post reserves on the configured date, without silently prorating', () => {
    const plan = fixture('2027-07-15');
    plan.settings.monthlyEssentialReserveCents = 300000;
    plan.settings.reserveDay = 1;
    expect(project(plan, '2027-08-15').events.filter((event) => event.kind === 'reserve').map((event) => event.date))
      .toEqual(['2027-08-01']);
  });

  it('cash overflow fails explicitly rather than silently losing cents', () => {
    const plan = fixture();
    plan.accounts[0].startingCashCents = Number.MAX_SAFE_INTEGER;
    expect(() => project(plan)).toThrow('exceeds the supported limit');
  });

  it('monthly rates keep brokerage-funded buys out of the numerator and disclose partial periods', () => {
    const plan = allocatedPlan();
    plan.purchaseSchedules = [buy(plan, '2027-07-16', 10000)];
    const rows = monthlyForecastMetrics(project(plan));
    expect(rows[0]).toMatchObject({ month: '2027-07', incomeCents: 600000, allocatedCents: 155000,
      unallocatedCents: 445000, partial: false });
    expect(rows[0].savingRatePercent).toBeCloseTo(25.8333333333, 8);
    const partial = fixture('2027-07-15');
    expect(monthlyForecastMetrics(project(partial, '2027-08-15')).map((row) => row.partial)).toEqual([true, true]);
  });

  it('protects both explicitly and implicitly referenced reserve accounts from deletion', () => {
    const plan = fixture();
    plan.incomeSchedules = [];
    plan.settings.monthlyEssentialReserveCents = 1000;
    plan.settings.reserveDay = 1;
    expect(() => deleteAccount(plan, 'checking')).toThrow('essential reserve');
    plan.settings.reserveAccountId = 'checking';
    expect(() => deleteAccount(plan, 'checking')).toThrow('essential reserve');
  });
});

describe('Slice 3 investment units, funding and assumed prices', () => {
  it('C: distinct weekly and biweekly cadences buy exact fixed-price quantities', () => {
    const plan = fixture();
    plan.accounts[2].startingCashCents = 100000;
    plan.purchaseSchedules = [
      { ...buy(plan, '2027-07-02', 5000, 'weekly'), recurrence: { type: 'weekly', anchorDate: '2027-07-02', weekendPolicy: 'none' } },
      { ...buy(plan, '2027-07-07', 10000, 'biweekly'), recurrence: { type: 'biweekly', anchorDate: '2027-07-07', weekendPolicy: 'none' } },
    ];
    const result = project(plan);
    expect(result.events.filter((event) => event.scheduleId === 'weekly').map((event) => event.date))
      .toEqual(['2027-07-02', '2027-07-09', '2027-07-16', '2027-07-23', '2027-07-30']);
    expect(result.events.filter((event) => event.scheduleId === 'biweekly').map((event) => event.date)).toEqual(['2027-07-07', '2027-07-21']);
    expect(result.holdings[0]).toMatchObject({ purchasedUnits: '45.000000000000', purchaseSpendCents: 45000, endingValueCents: 45000 });
  });

  it('I: four $50 buys at $20/unit produce 10 units and no hypothetical gain', () => {
    const plan = fixture();
    plan.accounts[2].startingCashCents = 20000;
    plan.assetReferences[0].referencePriceCents = 2000;
    plan.purchaseSchedules = ['02', '09', '16', '23'].map((day) => buy(plan, `2027-07-${day}`, 5000, `buy-${day}`));
    const result = project(plan);
    expect(result.holdings[0]).toMatchObject({
      startingUnits: '0', purchasedUnits: '10.000000000000', endingUnits: '10.000000000000',
      purchaseSpendCents: 20000, endingValueCents: 20000, gainLossCents: 0,
    });
    expect(result.accounts[2].endingWealthCents).toBe(20000);
  });

  it('keeps existing positions, whole-share residual cash and purchased principal separate', () => {
    const plan = fixture();
    plan.accounts[2].startingCashCents = 10000;
    plan.accounts[2].startingHoldings = [{ assetId: 'fund', units: '2' }];
    plan.assetReferences[0].referencePriceCents = 2000;
    plan.purchaseSchedules = [{ ...buy(plan, '2027-07-02'), fractionalShares: false }];
    const result = project(plan);
    expect(result.events.find((event) => event.kind === 'purchase')).toMatchObject({ executedCents: 4000, residualCents: 1000, unfundedCents: 0, units: '2' });
    expect(result.holdings[0]).toMatchObject({
      startingUnits: '2', endingUnits: '4.000000000000', startingValueCents: 4000, purchaseSpendCents: 4000, endingValueCents: 8000, gainLossCents: 0,
    });
    expect(result.accounts[2]).toMatchObject({ endingCashCents: 6000, endingWealthCents: 14000 });
    expect(result.warnings.some((warning) => warning.kind === 'unfunded-purchase')).toBe(false);
  });

  it('K: caps partial purchases, never fabricates units or negative brokerage cash', () => {
    const plan = fixture();
    plan.accounts[2].startingCashCents = 7500;
    plan.assetReferences[0].referencePriceCents = 2000;
    plan.purchaseSchedules = [buy(plan, '2027-07-02', 10000)];
    const result = project(plan);
    expect(result.events.find((event) => event.kind === 'purchase')).toMatchObject({ executedCents: 7500, unfundedCents: 2500, units: '3.750000000000' });
    expect(result.accounts[2].endingCashCents).toBe(0);
    expect(result.holdings[0].endingValueCents).toBe(7500);
    plan.accounts[2].startingCashCents = 0;
    expect(project(plan).holdings[0].endingUnits).toBe('0.000000000000');
    expect(project(plan).events.find((event) => event.kind === 'purchase')?.unfundedCents).toBe(10000);
  });

  it('counts only executed direct spendable-funded purchase cash as a new allocation', () => {
    const plan = fixture();
    plan.incomeSchedules = [];
    plan.accounts[0].startingCashCents = 7500;
    plan.purchaseSchedules = [{ ...buy(plan, '2027-07-02', 10000), fundingAccountId: 'checking' }];
    const result = project(plan);
    expect(result.newAllocationsCents).toBe(7500);
    expect(result.accounts[0].endingCashCents).toBe(0);
    expect(result.destinationWealthCents).toBe(7500);
  });

  it('I: hypothetical growth changes each purchase price, units and ending valuation', () => {
    const plan = fixture('2027-01-01');
    plan.accounts[2].startingCashCents = 20000;
    plan.assetReferences[0].referencePriceCents = 2000;
    plan.assetReferences[0].annualPriceReturnPercent = 100;
    plan.purchaseSchedules = [buy(plan, '2027-01-01', 10000, 'first'), buy(plan, '2027-07-02', 10000, 'second')];
    const fixed = project(plan, '2028-01-01');
    const growth = forecastPlan(plan, '2028-01-01', 'hypothetical');
    expect(fixed.holdings[0].endingUnits).toBe('10.000000000000');
    expect(growth.events.find((event) => event.scheduleId === 'second')?.assumedPriceCents).toBe(2825);
    expect(growth.holdings[0]).toMatchObject({
      endingUnits: '8.539823008849', endingPriceCents: 3998,
      endingValueCents: 34142, purchaseSpendCents: 20000, gainLossCents: 14142,
    });
    expect(growth.newAllocationsCents).toBe(fixed.newAllocationsCents);
  });

  it('allows a negative hypothetical return and fails explicitly on a sub-cent assumed price', () => {
    const plan = fixture('2027-01-01');
    plan.accounts[2].startingCashCents = 10000;
    plan.assetReferences[0].annualPriceReturnPercent = -50;
    plan.purchaseSchedules = [buy(plan, '2027-01-01', 10000)];
    expect(forecastPlan(plan, '2028-01-01', 'hypothetical').holdings[0].gainLossCents).toBeLessThan(0);
    plan.assetReferences[0].annualPriceReturnPercent = -99.99;
    plan.assetReferences[0].referencePriceCents = 1;
    expect(() => forecastPlan(plan, '2031-12-31', 'hypothetical')).toThrow('below one cent');
  });

  it('reproduces all account balances, warnings and units after a versioned backup restore', () => {
    const plan = allocatedPlan();
    plan.purchaseSchedules = [buy(plan, '2027-07-16', 10000)];
    plan.settings.desiredSavingsRatePercent = 25;
    plan.settings.minimumSpendableBufferCents = 100000;
    const before = project(plan);
    const text = serializeBackup(plan, '2027-07-01T12:00:00.000Z');
    expect(project(parseBackup(text))).toEqual(before);
    expect(project(plan)).toEqual(before);
    expect(planForecast(plan).window).toEqual({ startDate: '2027-07-01', endDate: '2028-06-30' });
  });

  it('keeps cents and quantities exact for 200 weekly schedules over five years', () => {
    const plan = fixture('2027-01-01');
    plan.accounts[2].startingCashCents = 30000000;
    const income = plan.incomeSchedules[0];
    plan.incomeSchedules = Array.from({ length: 100 }, (_, index) => ({
      ...income, scheduleId: `income-${index}`, amountCents: 1000,
      recurrence: { type: 'weekly', anchorDate: plan.asOfDate, weekendPolicy: 'none' },
    }));
    plan.purchaseSchedules = Array.from({ length: 100 }, (_, index) => ({
      ...buy(plan, plan.asOfDate, 1000, `buy-${index}`),
      recurrence: { type: 'weekly', anchorDate: plan.asOfDate, weekendPolicy: 'none' },
    }));
    const result = project(plan, '2031-12-31');
    expect(result.events).toHaveLength(52200);
    expect(result.holdings[0].endingUnits).toBe('26100.000000000000');
    expect(result.destinationWealthCents).toBe(30000000);
    expect(result.warnings).toEqual([]);
  });
});
