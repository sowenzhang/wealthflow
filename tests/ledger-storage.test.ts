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

  it('splits atomically so the original cannot also count, and undo restores it', async () => {
    const repository = createLedgerRepository(crypto.randomUUID());
    const original = await repository.createTransaction(expense('combined'));
    const parts = [
      { ...expense('part-a'), amount: '5.25', splitGroupId: 'group-1' },
      { ...expense('part-b'), amount: '7.00', splitGroupId: 'group-1' },
    ];
    const { added } = await repository.replaceTransactions([{ id: original.id, revision: original.revision }], parts);
    expect((await repository.load()).transactions.map((entry) => entry.id).sort()).toEqual(['part-a', 'part-b']);

    await expect(repository.replaceTransactions([{ id: original.id, revision: original.revision }], parts)).rejects.toThrow('changed');
    await repository.replaceTransactions(added.map((entry) => ({ id: entry.id, revision: entry.revision })), [original]);
    const restored = (await repository.load()).transactions;
    expect(restored).toEqual([expect.objectContaining({ id: 'combined', amount: '12.25', revision: original.revision + 1 })]);
  });

  it('renames and archives categories and tags without duplicates or losing the last active category', async () => {
    const repository = createLedgerRepository(crypto.randomUUID());
    const { categories } = await repository.load();
    const diningCategory = categories.find((entry) => entry.name === 'Dining')!;
    await expect(repository.saveCategory({ ...diningCategory, name: 'groceries' })).rejects.toThrow('already named');
    await repository.saveCategory({ ...diningCategory, name: 'Restaurants', archived: true });
    expect((await repository.load()).categories.find((entry) => entry.id === diningCategory.id))
      .toMatchObject({ name: 'Restaurants', archived: true });
    await expect(repository.saveCategory({ ...diningCategory, kind: 'income' })).rejects.toThrow('switch');

    const income = categories.filter((entry) => entry.kind === 'income');
    for (const entry of income.slice(1)) await repository.saveCategory({ ...entry, archived: true });
    await expect(repository.saveCategory({ ...income[0], archived: true })).rejects.toThrow('at least one active');

    await repository.createTag({ id: 'tag-1', name: 'Coast', kind: 'trip', archived: false });
    await repository.createTag({ id: 'tag-2', name: 'Honda', kind: 'vehicle', archived: false });
    await expect(repository.saveTag({ id: 'tag-2', name: 'coast', kind: 'vehicle', archived: false })).rejects.toThrow('already exists');
    await repository.saveTag({ id: 'tag-1', name: 'Coast weekend', kind: 'trip', archived: true });
    expect((await repository.load()).tags[0]).toMatchObject({ name: 'Coast weekend', archived: true });
  });

  it('archives an older duplicate-named tag because only changed names must be unique', async () => {
    const name = crypto.randomUUID();
    const repository = createLedgerRepository(name);
    await repository.load();
    const database = await openDB(name);
    await database.put('tags', { id: 'dup-1', name: 'Coast', kind: 'trip', archived: false });
    await database.put('tags', { id: 'dup-2', name: 'coast', kind: 'trip', archived: false });
    database.close();
    await expect(repository.saveTag({ id: 'dup-1', name: 'Coast', kind: 'trip', archived: true })).resolves.toMatchObject({ archived: true });
  });

  it('deletes a tag permanently, untagging its entries without changing amounts, and ends its trip mode', async () => {
    const repository = createLedgerRepository(crypto.randomUUID());
    await repository.createTag({ id: 'tag-gone', name: 'Synthetic trip', kind: 'trip', archived: false });
    await repository.createTag({ id: 'tag-kept', name: 'Synthetic car', kind: 'vehicle', archived: false });
    const tagged = await repository.createTransaction({ ...expense('tagged'), tagIds: ['tag-gone', 'tag-kept'] });
    await repository.createTransaction(expense('untagged'));
    await repository.savePreference({ key: 'active-trip', value: 'tag-gone|2027-02-01' });

    expect(await repository.deleteTag('tag-gone')).toEqual({ untaggedEntries: 1 });
    const after = await repository.load();
    expect(after.tags.map((tag) => tag.id)).toEqual(['tag-kept']);
    expect(after.transactions.find((entry) => entry.id === 'tagged')).toMatchObject({
      amount: '12.25', tagIds: ['tag-kept'], revision: tagged.revision + 1,
    });
    expect(after.preferences.some((preference) => preference.key === 'active-trip')).toBe(false);
    await expect(repository.deleteTag('tag-gone')).rejects.toThrow('no longer exists');
  });
});
