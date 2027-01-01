import { describe, expect, it } from 'vitest';
import { defaultCategories, type LedgerDataset, type LedgerTransaction } from '../src/domain/ledger';
import {
  dailyTotals,
  dayCategoryMatrix,
  filterTransactions,
  parseAmountExpression,
  rankExpenseCategories,
  readActiveTrip,
  summarizeTransactions,
  tripAppliesTo,
  tripTotals,
  validateSplit,
  yearSummary,
} from '../src/domain/ledgerReview';

const stamp = '2027-01-31T12:00:00.000Z';
const category = (name: string) => defaultCategories.find((entry) => entry.name === name)!.id;
const dining = category('Dining');
const transport = category('Transport');
const lodging = category('Lodging');
const salary = category('Salary');

function entry(id: string, localDate: string, type: LedgerTransaction['type'], amount: string, categoryId: string | undefined, tagIds: string[] = []): LedgerTransaction {
  return { id, localDate, type, amount, ...(categoryId ? { categoryId } : {}), tagIds, revision: 1, createdAt: stamp, updatedAt: stamp };
}

/** Test E fixture from docs/wealthflow-v2/06-TESTS.md, synthetic USD. */
function fixture(): LedgerDataset {
  return {
    categories: defaultCategories,
    tags: [
      { id: 'coast', name: 'Coast', kind: 'trip', archived: false },
      { id: 'honda', name: 'Honda', kind: 'vehicle', archived: false },
    ],
    transactions: [
      entry('income', '2027-01-02', 'income', '2000.00', salary),
      entry('dining-untagged', '2027-01-05', 'expense', '40.00', dining),
      entry('dining-coast', '2027-01-10', 'expense', '60.00', dining, ['coast']),
      entry('parking', '2027-01-10', 'expense', '20.00', transport, ['coast', 'honda']),
      entry('hotel', '2027-01-11', 'expense', '180.00', lodging, ['coast']),
      entry('hotel-refund', '2027-01-14', 'refund', '30.00', lodging, ['coast']),
      entry('card-payment', '2027-01-20', 'transfer', '300.00', undefined),
      entry('flight', '2026-12-15', 'expense', '120.00', transport, ['coast']),
    ],
    preferences: [],
  };
}

const netExpense = (dataset: LedgerDataset, filter: Parameters<typeof filterTransactions>[1]) =>
  summarizeTransactions(filterTransactions(dataset.transactions, filter)).netExpenseCents;

describe('test E: trip and category queries', () => {
  it('reconciles every expected query to the cent', () => {
    const data = fixture();
    const january = '2027-01';
    expect(netExpense(data, { period: january, categoryId: dining })).toBe(100_00);
    expect(netExpense(data, { period: january, tagIds: ['coast'] })).toBe(230_00);
    expect(netExpense(data, { period: january, tagIds: ['coast', 'honda'], tagMode: 'any' })).toBe(230_00);
    expect(netExpense(data, { period: january, tagIds: ['coast', 'honda'], tagMode: 'all' })).toBe(20_00);
    expect(netExpense(data, { period: january })).toBe(270_00);
    expect(summarizeTransactions(filterTransactions(data.transactions, { period: january })).recordedNetCents).toBe(1730_00);
    expect(netExpense(data, { period: january, excludeTagIds: ['coast'] })).toBe(40_00);
    expect(netExpense(data, { tagIds: ['coast'] })).toBe(350_00);
    expect(tripTotals(data, january)).toEqual([expect.objectContaining({ allDatesCents: 350_00, periodCents: 230_00 })]);
  });

  it('keeps totals after renaming a tag and archiving a category because rows reference ids', () => {
    const data = fixture();
    data.tags[0] = { ...data.tags[0], name: 'Coast weekend' };
    const archived = data.categories.map((item) => item.id === dining ? { ...item, archived: true } : item);
    const changed = { ...data, categories: archived };
    expect(netExpense(changed, { period: '2027-01', tagIds: ['coast'] })).toBe(230_00);
    expect(rankExpenseCategories(filterTransactions(changed.transactions, { period: '2027-01' }), changed.categories)
      .find((total) => total.category.id === dining)?.netExpenseCents).toBe(100_00);
  });

  it('ranks categories by net expense and places refund-only categories last as negatives', () => {
    const data = fixture();
    data.transactions.push(entry('gift-refund', '2027-01-15', 'refund', '5.00', category('Gifts')));
    const ranked = rankExpenseCategories(filterTransactions(data.transactions, { period: '2027-01' }), data.categories);
    expect(ranked.map((total) => [total.category.name, total.netExpenseCents])).toEqual([
      ['Lodging', 150_00], ['Dining', 100_00], ['Transport', 20_00], ['Gifts', -5_00],
    ]);
  });
});

describe('calculator input', () => {
  it('adds bounded decimal terms exactly', () => {
    expect(parseAmountExpression('12.50+8.75+6.25')).toBe('27.50');
    expect(parseAmountExpression(' 5 ')).toBe('5.00');
    expect(parseAmountExpression('0.10 + 0.20')).toBe('0.30');
  });

  it.each(['alert(1)', '2*3', '10-2', '1e3', '(1+2)', '1.234', '0', '+', '1++2', '-5', '12 50', '1 2.5+3', `${'1+'.repeat(20)}1`])('rejects %s', (input) => {
    expect(() => parseAmountExpression(input)).toThrow();
  });
});

describe('split validation', () => {
  it('requires parts that reconcile exactly to the original', () => {
    const original = fixture().transactions[1];
    expect(validateSplit(original, [
      { amount: '15', categoryId: dining, tagIds: [] },
      { amount: '25', categoryId: dining, tagIds: ['coast'] },
    ])).toEqual(['15.00', '25.00']);
    expect(() => validateSplit(original, [
      { amount: '15', categoryId: dining, tagIds: [] },
      { amount: '20', categoryId: dining, tagIds: [] },
    ])).toThrow('5.00 short');
    expect(() => validateSplit(original, [{ amount: '40', categoryId: dining, tagIds: [] }])).toThrow('at least two');
  });
});

describe('calendar, matrix and year views', () => {
  it('produces daily totals for every day of the month, including leap February', () => {
    expect(dailyTotals([], '2028-02')).toHaveLength(29);
    const days = dailyTotals(fixture().transactions, '2027-01');
    expect(days).toHaveLength(31);
    expect(days.find((day) => day.date === '2027-01-10')?.netExpenseCents).toBe(80_00);
    expect(days.find((day) => day.date === '2027-01-14')?.netExpenseCents).toBe(-30_00);
  });

  it('builds a day by category matrix that reconciles to the month', () => {
    const data = fixture();
    const matrix = dayCategoryMatrix(data.transactions, data.categories, '2027-01');
    expect(matrix.rows.map((row) => row.date)).toEqual(['2027-01-05', '2027-01-10', '2027-01-11', '2027-01-14']);
    const total = matrix.rows.reduce((sum, row) => sum + [...row.cells.values()].reduce((a, b) => a + b, 0), 0);
    expect(total).toBe(270_00);
  });

  it('labels months without inferring completion from the date', () => {
    const data = fixture();
    data.transactions.push(entry('march-dining', '2027-03-03', 'expense', '10.00', dining));
    const months = yearSummary(data, '2027', '2027-03-15');
    expect(months[0]).toMatchObject({ status: 'recorded-so-far', recordedNetCents: 1730_00 });
    expect(months[1].status).toBe('no-records');
    expect(months[2]).toMatchObject({ status: 'income-unconfirmed', recordedNetCents: -10_00 });
    expect(months[3].status).toBe('future');
    data.preferences.push({ key: 'income-confirmed-zero:2027-03', value: 'true' });
    expect(yearSummary(data, '2027', '2027-03-15')[2].status).toBe('recorded-so-far');
  });
});

describe('sticky trip mode', () => {
  it('applies only through its end date and ignores archived trips', () => {
    const data = fixture();
    data.preferences.push({ key: 'active-trip', value: 'coast|2027-01-12' });
    const trip = readActiveTrip(data);
    expect(trip).toEqual({ tagId: 'coast', endDate: '2027-01-12' });
    expect(tripAppliesTo(trip, '2027-01-12')).toBe(true);
    expect(tripAppliesTo(trip, '2027-01-13')).toBe(false);
    data.tags[0] = { ...data.tags[0], archived: true };
    expect(readActiveTrip(data)).toBeUndefined();
  });
});
