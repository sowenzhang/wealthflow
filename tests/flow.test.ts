import { describe, expect, it } from 'vitest';
import { forecastPlan, planForecast } from '../src/domain/forecast';
import {
  applyReserveChange, forecastMonths, groupSmallUses, plannedFlow, proposedReserve, recordedFlow, reserveChange, reserveEstimate,
  reserveMonthOptions, reserveSettings, withReserveSettings, type FlowTotals,
} from '../src/domain/flow';
import { defaultCategories, validateLedgerDataset, type LedgerTransaction } from '../src/domain/ledger';
import { createEmptyPlan, type Plan } from '../src/domain/plan';
import { syntheticPlan } from './fixtures';

const stamp = '2027-01-01T12:00:00.000Z';
const category = (name: string) => defaultCategories.find((entry) => entry.name === name)!.id;

function entry(id: string, localDate: string, type: LedgerTransaction['type'], amount: string, categoryName?: string): LedgerTransaction {
  return { id, localDate, type, amount, ...(categoryName ? { categoryId: category(categoryName) } : {}), tagIds: [], revision: 1, createdAt: stamp, updatedAt: stamp };
}

function ledger(transactions: LedgerTransaction[], preferences: { key: string; value: string }[] = []) {
  return validateLedgerDataset({ categories: defaultCategories, tags: [], transactions, preferences });
}

/** Worked example from docs/wealthflow-v2/04-FLOW.md (synthetic USD). */
const worked = [
  entry('salary', '2027-01-02', 'income', '3000.00', 'Salary'),
  entry('other', '2027-01-20', 'income', '200.00', 'Other income'),
  entry('rent', '2027-01-03', 'expense', '1800.00', 'Housing'),
  entry('market', '2027-01-05', 'expense', '400.00', 'Groceries'),
  entry('dinner', '2027-01-09', 'expense', '150.00', 'Dining'),
];

function reconciles(flow: FlowTotals) {
  const total = (side: FlowTotals['sources']) => side.reduce((sum, link) => sum + link.cents, 0);
  expect(total(flow.sources)).toBe(flow.totalCents);
  expect(total(flow.uses)).toBe(flow.totalCents);
  expect([...flow.sources, ...flow.uses].every((link) => Number.isSafeInteger(link.cents) && link.cents > 0)).toBe(true);
}

describe('recorded flow (test G)', () => {
  it('reconciles the first worked example to cents with a positive remainder', () => {
    const flow = recordedFlow(ledger(worked), '2027-01');
    expect(flow.sources.map((link) => [link.label, link.cents])).toEqual([['Salary', 300000], ['Other income', 20000]]);
    expect(flow.uses.map((link) => [link.label, link.cents])).toEqual([['Housing', 180000], ['Groceries', 40000], ['Dining', 15000], ['Remainder', 85000]]);
    expect(flow.totalCents).toBe(320000);
    expect(flow.recordedNetCents).toBe(85000);
    reconciles(flow);
  });

  it('puts a deficit on the source side as an unfunded difference with no remainder', () => {
    const flow = recordedFlow(ledger([...worked, entry('repair', '2027-01-14', 'expense', '1100.00', 'Home repairs')]), '2027-01');
    expect(flow.netExpenseCents).toBe(345000);
    expect(flow.sources.at(-1)).toMatchObject({ kind: 'unfunded', label: 'Unfunded difference', cents: 25000 });
    expect(flow.uses.some((link) => link.kind === 'remainder')).toBe(false);
    expect(flow.totalCents).toBe(345000);
    reconciles(flow);
  });

  it('moves a refund-only category to the source side as net refunds', () => {
    const flow = recordedFlow(ledger([...worked, entry('returned', '2027-01-11', 'refund', '35.50', 'Shopping')]), '2027-01');
    expect(flow.sources).toContainEqual(expect.objectContaining({ kind: 'net-refund', label: 'Net refunds — Shopping', cents: 3550, transactionIds: ['returned'] }));
    expect(flow.uses.some((link) => link.label === 'Shopping')).toBe(false);
    expect(flow.uses.at(-1)).toMatchObject({ kind: 'remainder', cents: 88550 });
    reconciles(flow);
  });

  it('nets refunds within a category and excludes transfers', () => {
    const flow = recordedFlow(ledger([...worked,
      entry('refund', '2027-01-06', 'refund', '0.01', 'Groceries'),
      entry('card', '2027-01-25', 'transfer', '999.99'),
    ]), '2027-01');
    expect(flow.uses.find((link) => link.label === 'Groceries')).toMatchObject({ cents: 39999, transactionIds: ['market', 'refund'] });
    expect(flow.transferCount).toBe(1);
    expect(flow.uses.at(-1)).toMatchObject({ kind: 'remainder', cents: 85001 });
    reconciles(flow);
  });

  it('uses a half-open local month', () => {
    const flow = recordedFlow(ledger([
      entry('before', '2026-12-31', 'expense', '10.00', 'Dining'),
      entry('inside', '2027-01-31', 'expense', '20.00', 'Dining'),
      entry('after', '2027-02-01', 'expense', '40.00', 'Dining'),
    ]), '2027-01');
    expect(flow.netExpenseCents).toBe(2000);
    expect(flow.uses[0].transactionIds).toEqual(['inside']);
  });

  it('handles empty data, all zeros and unconfirmed income', () => {
    const empty = recordedFlow(ledger([]), '2027-01');
    expect(empty).toMatchObject({ status: 'no-records', totalCents: 0, sources: [], uses: [] });
    const zeros = recordedFlow(ledger([
      entry('buy', '2027-01-04', 'expense', '25.00', 'Dining'),
      entry('back', '2027-01-05', 'refund', '25.00', 'Dining'),
    ], [{ key: 'income-confirmed-zero:2027-01', value: 'true' }]), '2027-01');
    expect(zeros).toMatchObject({ status: 'recorded-so-far', totalCents: 0, sources: [], uses: [] });
    const unconfirmed = recordedFlow(ledger([entry('buy', '2027-01-04', 'expense', '25.00', 'Dining')]), '2027-01');
    expect(unconfirmed.status).toBe('income-unconfirmed');
    expect(unconfirmed.sources).toEqual([expect.objectContaining({ kind: 'unconfirmed', label: 'Income unconfirmed', cents: 2500 })]);
    reconciles(unconfirmed);
    const confirmedZero = recordedFlow(ledger([entry('buy', '2027-01-04', 'expense', '25.00', 'Dining')],
      [{ key: 'income-confirmed-zero:2027-01', value: 'true' }]), '2027-01');
    expect(confirmedZero.sources[0]).toMatchObject({ kind: 'unfunded', cents: 2500 });
  });

  it('folds the smallest categories into an expandable bucket that keeps the remainder separate', () => {
    const names = ['Housing', 'Groceries', 'Dining', 'Utilities', 'Transport', 'Health', 'Pets', 'Gifts', 'Insurance'];
    const rows = [entry('pay', '2027-01-01', 'income', '10000.00', 'Salary'),
      ...names.map((name, index) => entry(name, '2027-01-02', 'expense', `${(index + 1) * 100}.00`, name))];
    const flow = recordedFlow(ledger(rows), '2027-01');
    const grouped = groupSmallUses(flow, 6);
    const other = grouped.uses.find((link) => link.kind === 'other')!;
    expect(other.members?.map((link) => link.label)).toEqual(['Dining', 'Groceries', 'Housing']);
    expect(other.cents).toBe(60000);
    expect(other.transactionIds.sort()).toEqual(['Dining', 'Groceries', 'Housing']);
    expect(grouped.uses.at(-1)?.kind).toBe('remainder');
    reconciles(grouped);
    expect(groupSmallUses(recordedFlow(ledger(worked), '2027-01'), 6).uses.some((link) => link.kind === 'other')).toBe(false);
  });
});

function brokeragePlan(): Plan {
  const base = createEmptyPlan('2027-01-01', 'flow-plan');
  return {
    ...base,
    accounts: [
      { accountId: 'checking', name: 'Checking', kind: 'spendable', startingCashCents: 100000, snapshotDate: base.asOfDate, startingHoldings: [] },
      { accountId: 'brokerage', name: 'Brokerage', kind: 'brokerage', startingCashCents: 0, snapshotDate: base.asOfDate, startingHoldings: [] },
    ],
    incomeSchedules: [{ scheduleId: 'pay', targetAccountId: 'checking', amountCents: 300000, label: 'Salary',
      recurrence: { type: 'monthly', anchorDate: '2027-01-01', day: 1, weekendPolicy: 'none' }, startDate: base.asOfDate, active: true }],
    transferSchedules: [{ scheduleId: 'invest', sourceAccountId: 'checking', destinationAccountId: 'brokerage', amountCents: 50000,
      recurrence: { type: 'monthly', anchorDate: '2027-01-05', day: 5, weekendPolicy: 'none' }, startDate: base.asOfDate, active: true }],
    purchaseSchedules: [{ scheduleId: 'buy', fundingAccountId: 'brokerage', destinationAccountId: 'brokerage', assetId: 'fund',
      amountCents: 40000, fractionalShares: true,
      recurrence: { type: 'monthly', anchorDate: '2027-01-06', day: 6, weekendPolicy: 'none' }, startDate: base.asOfDate, active: true }],
    assetReferences: [{ assetId: 'fund', identifier: 'SYN', name: 'Synthetic fund', referencePriceCents: 1000,
      referenceDate: base.asOfDate, annualPriceReturnPercent: 0, sharePrecision: 6 }],
    settings: { projectionMonths: 3 },
  };
}

describe('planned flow (test G)', () => {
  it('counts a 500 brokerage transfer once and keeps the 400 purchase as a destination detail', () => {
    const plan = brokeragePlan();
    const flow = plannedFlow(plan, planForecast(plan), '2027-01');
    expect(flow.allocationCents).toBe(50000);
    expect(flow.uses.filter((link) => link.kind === 'allocation')).toEqual([expect.objectContaining({ label: 'New saving — Brokerage', cents: 50000 })]);
    expect(flow.destinations).toEqual([expect.objectContaining({
      accountId: 'brokerage', allocationCents: 50000, purchasedFromCashCents: 40000, netCashChangeCents: 10000,
    })]);
    expect(flow.uses.at(-1)).toMatchObject({ kind: 'unallocated', label: 'Unallocated', cents: 250000 });
    expect(flow.reserveEntered).toBe(false);
    reconciles(flow);
  });

  it('includes the essential reserve and reports an unfunded difference instead of a negative remainder', () => {
    const plan = { ...brokeragePlan(), settings: { projectionMonths: 3 as const, monthlyEssentialReserveCents: 280000, reserveDay: 2 } };
    const flow = plannedFlow(plan, planForecast(plan), '2027-02');
    expect(flow.uses.map((link) => [link.kind, link.cents])).toEqual([['reserve', 280000], ['allocation', 50000]]);
    expect(flow.sources.at(-1)).toMatchObject({ kind: 'unfunded', cents: 30000 });
    expect(flow.unallocatedCents).toBe(-30000);
    reconciles(flow);
  });

  it('keeps transfers between owned savings accounts and unmet commitments out of new saving', () => {
    const plan = brokeragePlan();
    plan.accounts.push({ accountId: 'savings', name: 'Savings', kind: 'savings', startingCashCents: 0, snapshotDate: plan.asOfDate, startingHoldings: [] });
    plan.transferSchedules.push({ scheduleId: 'move', sourceAccountId: 'brokerage', destinationAccountId: 'savings', amountCents: 5000,
      recurrence: { type: 'monthly', anchorDate: '2027-01-07', day: 7, weekendPolicy: 'none' }, startDate: plan.asOfDate, active: true });
    plan.transferSchedules.push({ scheduleId: 'too-big', sourceAccountId: 'savings', destinationAccountId: 'brokerage', amountCents: 999999,
      recurrence: { type: 'monthly', anchorDate: '2027-01-08', day: 8, weekendPolicy: 'none' }, startDate: plan.asOfDate, active: true });
    const flow = plannedFlow(plan, planForecast(plan), '2027-01');
    expect(flow.allocationCents).toBe(50000);
    expect(flow.destinations.find((item) => item.accountId === 'brokerage')).toMatchObject({ movedOutCents: 5000, netCashChangeCents: 5000 });
    expect(flow.destinations.find((item) => item.accountId === 'savings')).toMatchObject({ movedInCents: 5000, allocationCents: 0, netCashChangeCents: 5000 });
    expect(flow.unmet).toEqual([expect.objectContaining({ label: 'Transfer', unfundedCents: 999999, executedCents: 0 })]);
    reconciles(flow);
  });

  it('reports the shortfall of an all-or-nothing transfer separately from the amount not moved', () => {
    const plan = brokeragePlan();
    plan.accounts.push({ accountId: 'savings', name: 'Savings', kind: 'savings', startingCashCents: 100000, snapshotDate: plan.asOfDate, startingHoldings: [] });
    plan.transferSchedules.push({ scheduleId: 'too-big', sourceAccountId: 'savings', destinationAccountId: 'brokerage', amountCents: 300000,
      recurrence: { type: 'monthly', anchorDate: '2027-01-08', day: 8, weekendPolicy: 'none' }, startDate: plan.asOfDate, active: true });
    const flow = plannedFlow(plan, planForecast(plan), '2027-01');
    expect(flow.unmet).toEqual([expect.objectContaining({ executedCents: 0, unfundedCents: 300000, shortfallCents: 200000 })]);
  });

  it('lists spendable cash that goes below zero before payday', () => {
    const plan = brokeragePlan();
    plan.accounts[0] = { ...plan.accounts[0], startingCashCents: 0 };
    plan.incomeSchedules[0] = { ...plan.incomeSchedules[0], recurrence: { type: 'monthly', anchorDate: '2027-01-15', day: 15, weekendPolicy: 'none' } };
    plan.transferSchedules = [];
    plan.purchaseSchedules = [];
    plan.settings = { projectionMonths: 3, monthlyEssentialReserveCents: 100000, reserveDay: 2 };
    const flow = plannedFlow(plan, planForecast(plan), '2027-01');
    expect(flow.negativeCash).toEqual([expect.objectContaining({ accountId: 'checking', name: 'Checking', shortfallCents: 100000 })]);
    reconciles(flow);
  });

  it('carries a spendable balance that ended the previous month below zero into the next month', () => {
    const plan = brokeragePlan();
    plan.incomeSchedules = [];
    plan.purchaseSchedules = [];
    plan.transferSchedules[0] = { ...plan.transferSchedules[0], amountCents: 150000,
      recurrence: { type: 'once', anchorDate: '2027-01-10', weekendPolicy: 'none' } };
    const forecast = planForecast(plan);
    expect(plannedFlow(plan, forecast, '2027-02').negativeCash).toEqual([
      expect.objectContaining({ accountId: 'checking', date: '2027-02-01', shortfallCents: 50000 }),
    ]);
  });

  it('reads the existing synthetic plan without double counting and flags partial months', () => {
    const plan = syntheticPlan();
    const forecast = forecastPlan(plan, '2028-04-15', 'contributions-only');
    const months = forecastMonths(forecast);
    expect(months).toEqual(['2028-02', '2028-03', '2028-04']);
    const flows = months.map((month) => plannedFlow(plan, forecast, month));
    flows.forEach(reconciles);
    expect(flows.reduce((total, flow) => total + flow.allocationCents, 0)).toBe(forecast.newAllocationsCents);
    expect(flows.reduce((total, flow) => total + flow.incomeCents, 0)).toBe(forecast.incomeCents);
    expect(flows.map((flow) => flow.partial)).toEqual([false, false, true]);
    expect(() => plannedFlow(plan, forecast, '2028-05')).toThrow('inside the forecast period');
  });
});

describe('reserve snapshot', () => {
  const rows = [
    entry('rent-11', '2026-11-03', 'expense', '1800.00', 'Housing'),
    entry('food-11', '2026-11-05', 'expense', '400.00', 'Groceries'),
    entry('fun-11', '2026-11-06', 'expense', '90.00', 'Entertainment'),
    entry('rent-12', '2026-12-03', 'expense', '1800.00', 'Housing'),
    entry('food-12', '2026-12-05', 'expense', '400.01', 'Groceries'),
    entry('back-12', '2026-12-06', 'refund', '0.02', 'Groceries'),
    entry('card-12', '2026-12-20', 'transfer', '500.00'),
    entry('food-01', '2027-01-05', 'expense', '300.00', 'Groceries'),
  ];

  it('offers earlier months only and averages the chosen categories with visible exclusions', () => {
    const data = ledger(rows);
    expect(reserveMonthOptions(data, '2027-01-15').map((option) => option.month)).toEqual(['2026-12', '2026-11']);
    const estimate = reserveEstimate(data, ['2026-12', '2026-11'], [category('Housing'), category('Groceries')]);
    expect(estimate).toMatchObject({ firstMonth: '2026-11', lastMonth: '2026-12', divisor: 2, includedCents: 439999, monthlyCents: 220000,
      excludedCents: 9000, transferCount: 1 });
    expect(estimate.excluded.map((row) => row.category.name)).toEqual(['Entertainment']);
  });

  it('keeps a month whose amounts cannot be added safely but leaves its total unknown', () => {
    const data = ledger([
      entry('big-1', '2026-10-01', 'expense', '90000000000000.00', 'Housing'),
      entry('big-2', '2026-10-02', 'expense', '90000000000000.00', 'Housing'),
      entry('small', '2026-09-02', 'expense', '10.00', 'Housing'),
    ]);
    expect(reserveMonthOptions(data, '2027-01-15')).toEqual([
      { month: '2026-10', transactionCount: 2 },
      { month: '2026-09', netExpenseCents: 1000, transactionCount: 1 },
    ]);
  });

  it('rounds half up and rejects empty choices', () => {
    const data = ledger([entry('a', '2026-10-01', 'expense', '0.05', 'Housing')]);
    expect(reserveEstimate(data, ['2026-10', '2026-09'], [category('Housing')]).monthlyCents).toBe(3);
    expect(() => reserveEstimate(data, [], [category('Housing')])).toThrow('at least one complete month');
    expect(() => reserveEstimate(data, ['2026-10'], [])).toThrow('essential category');
    expect(() => reserveEstimate(data, ['2026-10'], [category('Salary')])).toThrow('expense categories');
    expect(() => reserveEstimate(data, ['2026-10'], [category('Dining')])).toThrow('no net spending');
  });

  it('replaces only reserve settings and requires a day and account when none exist', () => {
    const plan = brokeragePlan();
    expect(() => proposedReserve(plan, 220000)).toThrow('day of the month');
    const next = proposedReserve(plan, 220000, 1);
    expect(next).toEqual({ monthlyEssentialReserveCents: 220000, reserveDay: 1, reserveAccountId: undefined });
    const updated = withReserveSettings(plan, next);
    expect(reserveSettings(updated)).toEqual(next);
    expect({ ...updated, settings: { projectionMonths: 3 } }).toEqual(plan);
    expect(withReserveSettings(updated, reserveSettings(plan))).toEqual(plan);
    plan.accounts.push({ accountId: 'joint', name: 'Joint', kind: 'spendable', startingCashCents: 0, snapshotDate: plan.asOfDate, startingHoldings: [] });
    expect(() => proposedReserve(plan, 220000, 1)).toThrow('spendable account funds');
    expect(proposedReserve(plan, 220000, 1, 'joint').reserveAccountId).toBe('joint');
    expect(() => proposedReserve(createEmptyPlan('2027-01-01', 'none'), 100, 1)).toThrow('Add a spendable account');
  });
});

describe('reserve change (apply and undo)', () => {
  function twoAccounts() {
    const plan = brokeragePlan();
    plan.accounts.push({ accountId: 'joint', name: 'Joint', kind: 'spendable', startingCashCents: 0, snapshotDate: plan.asOfDate, startingHoldings: [] });
    return plan;
  }

  it('applies and undoes a reviewed change against the same plan', () => {
    const plan = brokeragePlan();
    const change = reserveChange(plan, proposedReserve(plan, 220000, 1));
    expect(change.afterFundingAccountId).toBe('checking');
    const applied = applyReserveChange(plan, change, 'apply');
    expect(reserveSettings(applied).monthlyEssentialReserveCents).toBe(220000);
    expect(applyReserveChange(applied, change, 'undo')).toEqual(plan);
    expect(() => applyReserveChange(applied, change, 'apply')).toThrow('reserve changed');
  });

  it('refuses a different plan with matching settings', () => {
    const plan = brokeragePlan();
    const change = reserveChange(plan, proposedReserve(plan, 220000, 1));
    const applied = applyReserveChange(plan, change, 'apply');
    expect(() => applyReserveChange({ ...applied, planId: 'replacement' }, change, 'undo')).toThrow('different plan');
  });

  it('refuses when the implied funding account changed since review', () => {
    const plan = brokeragePlan();
    const change = reserveChange(plan, proposedReserve(plan, 220000, 1));
    const applied = applyReserveChange(plan, change, 'apply');
    const withSecond = twoAccounts();
    withSecond.settings = applied.settings;
    expect(() => applyReserveChange(withSecond, change, 'undo')).toThrow('reserve changed');
    const undone = twoAccounts();
    expect(() => applyReserveChange(undone, change, 'apply')).toThrow(/changed since this was reviewed/);
  });
});
