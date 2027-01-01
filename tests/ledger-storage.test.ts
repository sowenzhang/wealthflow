import { openDB } from 'idb';
import { describe, expect, it } from 'vitest';
import { defaultCategories } from '../src/domain/ledger';
import { createEmptyPlan } from '../src/domain/plan';
import { createPlanRepository } from '../src/storage/repository';
import { createLedgerRepository } from '../src/storage/ledgerRepository';

const createdAt = '2027-01-15T12:00:00.000Z';

function expense(id: string) {
  return {
    id,
    localDate: '2027-01-15',
    type: 'expense' as const,
    amount: '12.25',
    categoryId: defaultCategories.find((category) => category.name === 'Dining')!.id,
    tagIds: [],
    createdAt,
    updatedAt: createdAt,
  };
}

describe('ledger database upgrade and row safety', () => {
  it('creates ledger stores and default categories on a fresh install', async () => {
    const repository = createLedgerRepository(crypto.randomUUID());
    const dataset = await repository.load();
    expect(dataset.categories).toEqual(defaultCategories);
    expect(dataset.transactions).toEqual([]);
    expect(dataset.tags).toEqual([]);
    expect(dataset.preferences).toEqual([]);
  });

  it('upgrades a version 1 planner without changing its saved plan', async () => {
    const name = crypto.randomUUID();
    const plan = createEmptyPlan('2027-01-15', 'synthetic-plan');
    const oldDatabase = await openDB(name, 1, {
      upgrade(database) {
        database.createObjectStore('plans');
      },
    });
    await oldDatabase.put('plans', plan, 'baseline');
    oldDatabase.close();

    expect(await createPlanRepository(name).load()).toEqual(plan);
    const repository = createLedgerRepository(name);
    const ledger = await repository.load();
    expect(ledger.categories).toEqual(defaultCategories);
    expect(ledger.transactions).toEqual([]);
    expect(await repository.takeLegacyPlanLanding()).toBe(true);
    expect(await repository.takeLegacyPlanLanding()).toBe(false);
  });

  it('rejects a stale edit and leaves the newer transaction intact', async () => {
    const name = crypto.randomUUID();
    const first = createLedgerRepository(name);
    const second = createLedgerRepository(name);
    const original = await first.createTransaction(expense('purchase-1'));
    const stale = (await second.load()).transactions[0];
    const newer = await first.updateTransaction({ ...original, note: 'Newer edit' });

    await expect(second.updateTransaction({ ...stale, note: 'Stale edit' })).rejects.toThrow('changed');
    expect((await second.load()).transactions[0]).toEqual(newer);
  });

  it('deletes only the requested revision and supports an explicit undo restore', async () => {
    const repository = createLedgerRepository(crypto.randomUUID());
    const saved = await repository.createTransaction(expense('purchase-2'));
    const deleted = await repository.deleteTransaction(saved.id, saved.revision);
    expect((await repository.load()).transactions).toEqual([]);

    await expect(repository.deleteTransaction(saved.id, saved.revision)).rejects.toThrow('changed');
    const restored = await repository.restoreTransaction(deleted);
    expect(restored.revision).toBe(saved.revision + 1);
    expect((await repository.load()).transactions).toEqual([restored]);
  });

  it('keeps refund links valid by blocking retyping or deleting their original expense', async () => {
    const repository = createLedgerRepository(crypto.randomUUID());
    const original = await repository.createTransaction(expense('purchase-3'));
    await repository.createTransaction({ ...expense('refund-3'), type: 'refund', amount: '2.00', originalExpenseId: original.id });

    await expect(repository.updateTransaction({ ...original, type: 'income',
      categoryId: defaultCategories.find((category) => category.kind === 'income')!.id })).rejects.toThrow('Refunds are linked');
    await expect(repository.deleteTransaction(original.id, original.revision)).rejects.toThrow('Refunds are linked');
    expect((await repository.load()).transactions).toHaveLength(2);
    await expect(repository.updateTransaction({ ...original, note: 'Still an expense' })).resolves.toMatchObject({ revision: 2 });
  });
});
