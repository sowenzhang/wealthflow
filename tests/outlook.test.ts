import { openDB } from 'idb';
import { describe, expect, it } from 'vitest';
import { occurrenceId } from '../src/domain/calendar';
import { defaultCategories, validateLedgerDataset, type LedgerDataset, type LedgerExpectation, type LedgerTransaction } from '../src/domain/ledger';
import { encodeOutlookSettings, matchCandidates, monthOutlook, outlookKey, yearProjection, type OutlookSettings } from '../src/domain/outlook';
import { parseBackupV2, serializeBackupV2 } from '../src/storage/backup';
import { createLedgerRepository } from '../src/storage/ledgerRepository';

const stamp = '2027-01-01T12:00:00.000Z';
const category = (name: string) => defaultCategories.find((entry) => entry.name === name)!.id;
const salary = category('Salary');
const groceries = category('Groceries');
const housing = category('Housing');

function entry(id: string, localDate: string, type: LedgerTransaction['type'], amount: string, categoryId: string, occurrence?: string): LedgerTransaction {
  return { id, localDate, type, amount, categoryId, tagIds: [], revision: 1, createdAt: stamp, updatedAt: stamp, ...(occurrence ? { occurrenceId: occurrence } : {}) };
}

function expectation(id: string, type: 'income' | 'expense', amount: string, categoryId: string, day: number, skippedDates: string[] = []): LedgerExpectation {
  return {
    id, name: id, type, amount, categoryId,
    recurrence: { type: 'monthly', anchorDate: `2027-01-${String(day).padStart(2, '0')}`, weekendPolicy: 'none', day },
    skippedDates, revision: 1, createdAt: stamp, updatedAt: stamp,
  };
}

const paycheckSlot = occurrenceId('paycheck', '2027-01-25');
const confirmed = (allowance?: OutlookSettings['allowance']): OutlookSettings =>
  ({ incomeConfirmed: true, billsConfirmed: true, ...(allowance ? { allowance } : {}) });

/** Test F fixture from docs/wealthflow-v2/06-TESTS.md: recorded net 400, paycheck 900 expected, rent 1,200 upcoming. */
function fixture(settings: OutlookSettings = confirmed({ mode: 'remaining', amount: '150.00' }), extra: LedgerTransaction[] = [], skipped: string[] = []): LedgerDataset {
  return validateLedgerDataset({
    categories: defaultCategories,
    tags: [],
    transactions: [
      entry('salary', '2027-01-02', 'income', '1000.00', salary),
      entry('market', '2027-01-05', 'expense', '600.00', groceries),
      ...extra,
    ],
    preferences: [{ key: outlookKey('2027-01'), value: encodeOutlookSettings(settings) }],
    expectations: [expectation('paycheck', 'income', '900.00', salary, 25, skipped), expectation('rent', 'expense', '1200.00', housing, 28)],
  });
}

describe('projected months (test F)', () => {
  it('projects recorded net plus outstanding income less bills and remaining allowance', () => {
    const outlook = monthOutlook(fixture(), '2027-01', '2027-01-10');
    expect(outlook.recordedNetCents).toBe(40000);
    expect(outlook.outstandingIncomeCents).toBe(90000);
    expect(outlook.outstandingExpenseCents).toBe(120000);
    expect(outlook.allowanceCents).toBe(15000);
    expect(outlook.projectedNetCents).toBe(-5000);
    expect(outlook.complete).toBe(true);
  });

  it('replaces a matched paycheck once with its actual amount, and undo restores the expectation', () => {
    const matched = monthOutlook(fixture(undefined, [entry('paid', '2027-01-24', 'income', '880.00', salary, paycheckSlot)]), '2027-01', '2027-01-10');
    expect(matched.occurrences.find((occurrence) => occurrence.id === paycheckSlot)?.state).toBe('matched');
    expect(matched.projectedNetCents).toBe(-7000);
    expect(monthOutlook(fixture(), '2027-01', '2027-01-10').projectedNetCents).toBe(-5000);
  });

  it('books a shifted paycheck in its posted month and suppresses the original slot without duplication', () => {
    const shifted = fixture(undefined, [entry('paid', '2027-02-01', 'income', '880.00', salary, paycheckSlot)]);
    const january = monthOutlook(shifted, '2027-01', '2027-01-10');
    const february = monthOutlook(shifted, '2027-02', '2027-01-10');
    expect(january.outstandingIncomeCents).toBe(0);
    expect(january.projectedNetCents).toBe(40000 - 120000 - 15000);
    expect(february.incomeCents).toBe(88000);
    expect(february.occurrences.filter((occurrence) => occurrence.expectation.id === 'paycheck').map((occurrence) => occurrence.nominalDate)).toEqual(['2027-02-25']);
  });

  it('marks a missing allowance as incomplete and accepts an explicit zero', () => {
    const missing = monthOutlook(fixture(confirmed()), '2027-01', '2027-01-10');
    expect(missing.complete).toBe(false);
    expect(missing.missing).toEqual(['allowance']);
    expect(missing.allowanceCents).toBeUndefined();
    const zero = monthOutlook(fixture(confirmed({ mode: 'remaining', amount: '0.00' })), '2027-01', '2027-01-10');
    expect(zero.complete).toBe(true);
    expect(zero.projectedNetCents).toBe(10000);
  });

  it('requires income and bill confirmation before the estimate is complete', () => {
    const outlook = monthOutlook(fixture({ incomeConfirmed: false, billsConfirmed: false, allowance: { mode: 'remaining', amount: '150.00' } }), '2027-01', '2027-01-10');
    expect(outlook.missing).toEqual(['income', 'bills']);
    expect(outlook.projectedNetCents).toBe(-5000);
  });

  it('subtracts eligible posted spending from a monthly target, floors at zero and ignores paid bills', () => {
    const paidRent = entry('rent-paid', '2027-01-28', 'expense', '1200.00', housing, occurrenceId('rent', '2027-01-28'));
    const target = monthOutlook(fixture(confirmed({ mode: 'target', amount: '700.00' }), [paidRent]), '2027-01', '2027-01-10');
    expect(target.variableSpendingCents).toBe(60000);
    expect(target.allowanceCents).toBe(10000);
    const exhausted = monthOutlook(fixture(confirmed({ mode: 'target', amount: '300.00' })), '2027-01', '2027-01-10');
    expect(exhausted.allowanceCents).toBe(0);
    expect(exhausted.projectedNetCents).toBe(10000);
  });

  it('flags overdue unmatched expectations but keeps counting them, and drops skipped ones', () => {
    const overdue = monthOutlook(fixture(), '2027-01', '2027-01-26');
    expect(overdue.overdueCount).toBe(1);
    expect(overdue.projectedNetCents).toBe(-5000);
    const skipped = monthOutlook(fixture(undefined, [], ['2027-01-25']), '2027-01', '2027-01-10');
    expect(skipped.occurrences.find((occurrence) => occurrence.id === paycheckSlot)?.state).toBe('skipped');
    expect(skipped.projectedNetCents).toBe(-5000 - 90000);
  });

  it('reports actual and projected net for each month of the year', () => {
    const year = yearProjection(fixture(), '2027', '2027-01-10');
    expect(year).toHaveLength(12);
    expect(year[0]).toMatchObject({ month: '2027-01', recordedNetCents: 40000, projectedNetCents: -5000, complete: true });
    expect(year[1]).toMatchObject({ recordedNetCents: 0, projectedNetCents: 90000 - 120000, complete: false, hasInputs: true });
  });

  it('offers unlinked entries of the same type near the expected date', () => {
    const dataset = fixture(undefined, [entry('paid', '2027-01-24', 'income', '880.00', salary), entry('bonus', '2027-04-01', 'income', '50.00', salary)]);
    const occurrence = monthOutlook(dataset, '2027-01', '2027-01-10').occurrences.find((item) => item.id === paycheckSlot)!;
    expect(matchCandidates(dataset, occurrence).map((candidate) => candidate.id)).toEqual(['paid', 'salary']);
  });

  it('rejects two entries replacing one occurrence and a link with the wrong type', () => {
    const twice = [entry('a', '2027-01-24', 'income', '880.00', salary, paycheckSlot), entry('b', '2027-01-25', 'income', '20.00', salary, paycheckSlot)];
    expect(() => fixture(undefined, twice)).toThrow(/more than one entry/);
    expect(() => fixture(undefined, [entry('wrong', '2027-01-24', 'expense', '880.00', groceries, paycheckSlot)])).toThrow(/different type/);
  });
});

describe('expected item storage', () => {
  async function seeded() {
    const repository = createLedgerRepository(crypto.randomUUID(), () => new Date(stamp));
    await repository.load();
    const saved = await repository.saveExpectation(expectation('paycheck', 'income', '900.00', salary, 25), 'create');
    const first = await repository.createTransaction(entry('first', '2027-01-24', 'income', '880.00', salary));
    const second = await repository.createTransaction(entry('second', '2027-01-26', 'income', '20.00', salary));
    return { repository, saved, first, second };
  }

  it('links one entry per occurrence, unlinks, and rejects unknown dates', async () => {
    const { repository, first, second } = await seeded();
    const linked = await repository.linkTransaction(first.id, first.revision, paycheckSlot);
    expect(linked.occurrenceId).toBe(paycheckSlot);
    await expect(repository.linkTransaction(second.id, second.revision, paycheckSlot)).rejects.toThrow(/already matched/);
    await expect(repository.createTransaction(entry('third', '2027-01-25', 'income', '1.00', salary, paycheckSlot))).rejects.toThrow(/already matched/);
    await expect(repository.linkTransaction(second.id, second.revision, occurrenceId('paycheck', '2027-01-26'))).rejects.toThrow(/not part/);
    const unlinked = await repository.linkTransaction(linked.id, linked.revision, undefined);
    expect(unlinked.occurrenceId).toBeUndefined();
    expect((await repository.linkTransaction(second.id, second.revision, paycheckSlot)).occurrenceId).toBe(paycheckSlot);
  });

  it('refuses stale edits and type changes that would break a link', async () => {
    const { repository, saved, first } = await seeded();
    const updated = await repository.saveExpectation({ ...saved, amount: '950.00' }, 'update');
    expect(updated.revision).toBe(2);
    await expect(repository.saveExpectation({ ...saved, amount: '990.00' }, 'update')).rejects.toThrow(/changed in another tab/);
    const linked = await repository.linkTransaction(first.id, first.revision, paycheckSlot);
    await expect(repository.updateTransaction({ ...linked, type: 'expense', categoryId: groceries })).rejects.toThrow(/Unlink it before/);
  });

  it('deletes an expected item and unlinks its entries without changing amounts', async () => {
    const { repository, saved, first } = await seeded();
    await repository.linkTransaction(first.id, first.revision, paycheckSlot);
    expect(await repository.deleteExpectation(saved.id, saved.revision)).toEqual({ unlinkedEntries: 1 });
    const dataset = await repository.load();
    expect(dataset.expectations).toBeUndefined();
    expect(dataset.transactions.find((transaction) => transaction.id === first.id)).toMatchObject({ amount: '880.00', revision: 3 });
    expect(dataset.transactions.some((transaction) => transaction.occurrenceId !== undefined)).toBe(false);
  });

  it('upgrades a version 2 ledger by adding the expectations store without touching records', async () => {
    const name = crypto.randomUUID();
    const old = await openDB(name, 2, {
      upgrade(database) {
        database.createObjectStore('plans');
        database.createObjectStore('transactions', { keyPath: 'id' });
        database.createObjectStore('categories', { keyPath: 'id' }).put(defaultCategories[0]);
        database.createObjectStore('tags', { keyPath: 'id' });
        database.createObjectStore('preferences', { keyPath: 'key' });
        const metadata = database.createObjectStore('metadata', { keyPath: 'key' });
        metadata.put({ key: 'generation', value: 4 });
      },
    });
    await old.put('transactions', entry('kept', '2027-01-02', 'income', '10.00', defaultCategories[0].id));
    old.close();
    const repository = createLedgerRepository(name);
    const dataset = await repository.load();
    expect(dataset.transactions.map((transaction) => transaction.id)).toEqual(['kept']);
    expect(await repository.saveExpectation(expectation('later', 'income', '5.00', defaultCategories[0].id, 3), 'create')).toMatchObject({ revision: 1 });
  });

  it('round-trips expected items through a backup and a dataset replacement', async () => {
    const dataset = fixture(undefined, [entry('paid', '2027-01-24', 'income', '880.00', salary, paycheckSlot)]);
    const restored = parseBackupV2(serializeBackupV2({ ledger: dataset }, stamp)).ledger!;
    expect(restored.expectations).toEqual(dataset.expectations);
    const repository = createLedgerRepository(crypto.randomUUID());
    await repository.load();
    await repository.replaceDataset(restored);
    const loaded = await repository.load();
    expect(monthOutlook(loaded, '2027-01', '2027-01-10').projectedNetCents).toBe(-7000);
  });

  it('rejects dangling links and schedule edits that would orphan a recorded entry, but keeps older imported links', async () => {
    const { repository, saved, first } = await seeded();
    await expect(repository.createTransaction(entry('ghost', '2027-01-25', 'income', '1.00', salary, occurrenceId('gone', '2027-01-25'))))
      .rejects.toThrow(/no longer exists/);
    await expect(repository.createTransaction(entry('offday', '2027-01-26', 'income', '1.00', salary, occurrenceId('paycheck', '2027-01-26'))))
      .rejects.toThrow(/not part/);
    await repository.linkTransaction(first.id, first.revision, paycheckSlot);
    await expect(repository.saveExpectation({ ...saved, recurrence: { type: 'monthly', anchorDate: '2027-01-20', weekendPolicy: 'none', day: 20 } }, 'update'))
      .rejects.toThrow(/1 recorded entry is matched to dates this change removes/);
    expect((await repository.saveExpectation({ ...saved, amount: '950.00' }, 'update')).revision).toBe(2);

    const legacy = createLedgerRepository(crypto.randomUUID(), () => new Date(stamp));
    await legacy.load();
    await legacy.replaceDataset(validateLedgerDataset({
      categories: defaultCategories, tags: [], preferences: [],
      transactions: [entry('imported', '2027-01-03', 'income', '5.00', salary, occurrenceId('old-rule', '2027-01-03'))],
    }));
    const [imported] = (await legacy.load()).transactions;
    expect((await legacy.updateTransaction({ ...imported, note: 'kept' })).occurrenceId).toBe(imported.occurrenceId);
  });

  it('blocks splitting an entry that replaces an expected item, while undo restores still succeed', async () => {
    const { repository, first } = await seeded();
    const linked = await repository.linkTransaction(first.id, first.revision, paycheckSlot);
    const parts = [
      { ...entry('part-a', linked.localDate, 'income', '800.00', salary, paycheckSlot), splitGroupId: 'group' },
      { ...entry('part-b', linked.localDate, 'income', '80.00', salary), splitGroupId: 'group' },
    ];
    await expect(repository.replaceTransactions([{ id: linked.id, revision: linked.revision }], parts)).rejects.toThrow(/Unlink it in Outlook before splitting/);
    const { added } = await repository.replaceTransactions([{ id: linked.id, revision: linked.revision }], parts, { restoring: true });
    expect(added[0].occurrenceId).toBe(paycheckSlot);
  });

  it('caps expected items and rejects outlook settings changed in another tab', async () => {
    const repository = createLedgerRepository(crypto.randomUUID(), () => new Date(stamp));
    await repository.load();
    await repository.replaceDataset(validateLedgerDataset({
      categories: defaultCategories, tags: [], transactions: [], preferences: [],
      expectations: Array.from({ length: 1000 }, (_, index) => expectation(`rule-${index}`, 'expense', '1.00', housing, 5)),
    }));
    await expect(repository.saveExpectation(expectation('one-more', 'expense', '1.00', housing, 5), 'create')).rejects.toThrow(/up to 1000/);

    const key = outlookKey('2027-01');
    await repository.savePreference({ key, value: encodeOutlookSettings(confirmed()) }, null);
    await expect(repository.savePreference({ key, value: encodeOutlookSettings({ incomeConfirmed: false, billsConfirmed: true }) }, null))
      .rejects.toThrow(/changed in another tab/);
    await repository.savePreference({ key, value: encodeOutlookSettings({ incomeConfirmed: false, billsConfirmed: true }) }, encodeOutlookSettings(confirmed()));
  });

  it('offers every nearby unmatched entry as a match candidate', () => {
    const many = Array.from({ length: 30 }, (_, index) => entry(`pay-${index}`, '2027-01-20', 'income', '1.00', salary));
    const dataset = fixture(undefined, many);
    const occurrence = monthOutlook(dataset, '2027-01', '2027-01-10').occurrences.find((item) => item.id === paycheckSlot)!;
    expect(matchCandidates(dataset, occurrence)).toHaveLength(31);
  });
});
