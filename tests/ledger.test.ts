import { describe, expect, it } from 'vitest';
import {
  calculateMonthTotals,
  defaultCategories,
  normalizeLedgerAmount,
  validateLedgerDataset,
  validateNewTransaction,
  type LedgerDataset,
} from '../src/domain/ledger';

const createdAt = '2027-01-15T12:00:00.000Z';

function fixture(): LedgerDataset {
  const categories = defaultCategories;
  const dining = categories.find((category) => category.name === 'Dining')!;
  const salary = categories.find((category) => category.name === 'Salary')!;
  return {
    categories,
    tags: [{ id: 'trip-coast', name: 'Coast', kind: 'trip', archived: false, startDate: '2027-01-10', endDate: '2027-01-20' }],
    preferences: [],
    transactions: [
      { id: 'income-1', localDate: '2027-01-02', type: 'income', amount: '3200.00', categoryId: salary.id, tagIds: [], revision: 1, createdAt, updatedAt: createdAt },
      { id: 'expense-1', localDate: '2027-01-14', type: 'expense', amount: '18.50', categoryId: dining.id, tagIds: ['trip-coast'], revision: 1, createdAt, updatedAt: createdAt },
      { id: 'refund-1', localDate: '2027-01-18', type: 'refund', amount: '3.25', categoryId: dining.id, tagIds: ['trip-coast'], revision: 1, createdAt, updatedAt: createdAt },
      { id: 'transfer-1', localDate: '2027-01-22', type: 'transfer', amount: '500.00', tagIds: [], revision: 1, createdAt, updatedAt: createdAt },
    ],
  };
}

describe('manual ledger domain', () => {
  it('normalizes simple positive amounts to exact USD cents and rejects invalid precision', () => {
    expect(normalizeLedgerAmount('5')).toBe('5.00');
    expect(normalizeLedgerAmount('5.2')).toBe('5.20');
    expect(normalizeLedgerAmount('0.01')).toBe('0.01');
    for (const value of ['0', '-1', 'NaN', '1.001', '1e2', '1,000']) {
      expect(() => normalizeLedgerAmount(value)).toThrow();
    }
  });

  it('reconciles recorded monthly totals exactly and excludes transfers', () => {
    expect(calculateMonthTotals(fixture(), '2027-01')).toEqual({
      incomeCents: 320000,
      netExpenseCents: 1525,
      recordedNetCents: 318475,
      transactionCount: 4,
    });
  });

  it('validates dates, category kinds, unique tags, and all referenced records', () => {
    const data = fixture();
    expect(() => validateLedgerDataset(data)).not.toThrow();

    expect(() => validateLedgerDataset({
      ...data,
      transactions: [{ ...data.transactions[0], localDate: '2027-02-29' }, ...data.transactions.slice(1)],
    })).toThrow();
    expect(() => validateLedgerDataset({
      ...data,
      transactions: [{ ...data.transactions[1], categoryId: 'missing-category' }, ...data.transactions.slice(1)],
    })).toThrow();
    expect(() => validateLedgerDataset({
      ...data,
      transactions: [{ ...data.transactions[1], tagIds: ['trip-coast', 'trip-coast'] }, ...data.transactions.slice(1)],
    })).toThrow();
  });

  it('keeps archived categories available to historical transactions but not new assignments', () => {
    const data = fixture();
    const diningIndex = data.categories.findIndex((category) => category.name === 'Dining');
    const archived = {
      ...data,
      categories: data.categories.map((category, index) => index === diningIndex ? { ...category, archived: true } : category),
    };
    expect(() => validateLedgerDataset(archived)).not.toThrow();
    expect(() => validateNewTransaction({
      id: 'new-expense',
      localDate: '2027-01-14',
      type: 'expense',
      amount: '18.50',
      categoryId: archived.categories[diningIndex].id,
      tagIds: ['trip-coast'],
      createdAt,
      updatedAt: createdAt,
    }, archived)).toThrow('archived category');
  });
});
