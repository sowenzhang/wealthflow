import { openDB } from 'idb';
import { describe, expect, it, vi } from 'vitest';
import { defaultCategories, type LedgerDataset } from '../src/domain/ledger';
import { createEmptyPlan } from '../src/domain/plan';
import {
  captureBackupRevision,
  parseBackupDocument,
  parseBackupV2,
  readPersistedSnapshot,
  restoreBackupDocument,
  serializeBackup,
  serializeBackupV2,
} from '../src/storage/backup';
import { createLedgerRepository } from '../src/storage/ledgerRepository';
import { createPlanRepository } from '../src/storage/repository';

const exportedAt = '2027-01-15T12:00:00.000Z';

function ledger(): LedgerDataset {
  return {
    categories: defaultCategories,
    tags: [],
    transactions: [{
      id: 'synthetic-entry',
      localDate: '2027-01-15',
      type: 'expense',
      amount: '12.25',
      categoryId: defaultCategories.find((category) => category.name === 'Dining')!.id,
      tagIds: [],
      revision: 1,
      createdAt: exportedAt,
      updatedAt: exportedAt,
    }],
    preferences: [],
  };
}

describe('version 2 backups', () => {
  it('round trips ledger-only and combined payloads with explicit included sections', () => {
    const data = ledger();
    const onlyLedger = parseBackupV2(serializeBackupV2({ ledger: data }, exportedAt));
    expect(onlyLedger.includedSections).toEqual(['ledger']);
    expect(onlyLedger.ledger).toEqual(data);

    const plan = createEmptyPlan('2027-01-15', 'synthetic-plan');
    const combined = parseBackupV2(serializeBackupV2({ plan, ledger: data }, exportedAt));
    expect(combined.includedSections).toEqual(['plan', 'ledger']);
    expect(combined.plan).toEqual(plan);
    expect(combined.ledger).toEqual(data);
  });

  it('continues reading legacy plan-only backups', () => {
    const plan = createEmptyPlan('2027-01-15', 'legacy-plan');
    const backup = serializeBackup(plan, exportedAt);
    expect(parseBackupDocument(backup)).toEqual({ backupVersion: 1, plan });
  });

  it('rejects invalid ledger references and payload/section mismatches before restore', () => {
    const text = serializeBackupV2({ ledger: ledger() }, exportedAt);
    const invalid = JSON.parse(text) as { ledger: LedgerDataset };
    invalid.ledger.transactions[0].tagIds = ['missing-tag'];
    expect(() => parseBackupV2(JSON.stringify(invalid))).toThrow('not a supported');

    const mismatch = JSON.parse(text) as { includedSections: string[] };
    mismatch.includedSections = ['plan'];
    expect(() => parseBackupV2(JSON.stringify(mismatch))).toThrow('not a supported');
  });

  it('rejects unknown calculation versions in version 2 backups', () => {
    const backup = JSON.parse(serializeBackupV2({ ledger: ledger() }, exportedAt)) as Record<string, unknown>;
    expect(() => parseBackupV2(JSON.stringify({ ...backup, calculationVersion: 'future-9' }))).toThrow();
  });

  it('rejects a restore preview after an ordinary ledger edit', async () => {
    const name = crypto.randomUUID();
    const ledgerRepository = createLedgerRepository(name);
    await ledgerRepository.replaceDataset(ledger());
    const revision = await captureBackupRevision(['ledger'], name);
    const saved = (await ledgerRepository.load()).transactions[0];
    await ledgerRepository.updateTransaction({ ...saved, note: 'Edited after preview' });

    const incoming = serializeBackupV2({ ledger: { ...ledger(), transactions: [] } }, exportedAt);
    await expect(restoreBackupDocument(incoming, { plan: createPlanRepository(name), ledger: ledgerRepository }, revision, name))
      .rejects.toThrow('changed');
    expect((await ledgerRepository.load()).transactions[0].note).toBe('Edited after preview');
  });

  it('reads a persisted snapshot without needing a saved plan', async () => {
    const name = crypto.randomUUID();
    await createLedgerRepository(name).replaceDataset(ledger());
    const snapshot = await readPersistedSnapshot(name);
    expect(snapshot.plan).toBeUndefined();
    expect(snapshot.planUnreadable).toBe(false);
    expect(snapshot.ledger.transactions).toEqual(ledger().transactions.map((entry) => expect.objectContaining({ id: entry.id })));
  });

  it('keeps device-only trip mode out of exports and restores', async () => {
    const name = crypto.randomUUID();
    const ledgerRepository = createLedgerRepository(name);
    const data = { ...ledger(), tags: [{ id: 'trip-1', name: 'Synthetic trip', kind: 'trip' as const, archived: false }],
      preferences: [{ key: 'active-trip', value: 'trip-1' }, { key: 'income-confirmed-zero:2027-01', value: 'true' }] };
    await ledgerRepository.replaceDataset(data);
    expect((await readPersistedSnapshot(name)).ledger.preferences.map((preference) => preference.key)).toEqual(['income-confirmed-zero:2027-01']);

    const revision = await captureBackupRevision(['ledger'], name);
    await restoreBackupDocument(serializeBackupV2({ ledger: data }, exportedAt), { plan: createPlanRepository(name), ledger: ledgerRepository }, revision, name);
    expect((await ledgerRepository.load()).preferences.map((preference) => preference.key)).toEqual(['income-confirmed-zero:2027-01']);
  });

  it('replaces plan and ledger atomically only against the previewed revision', async () => {
    const name = crypto.randomUUID();
    const planRepository = createPlanRepository(name);
    const ledgerRepository = createLedgerRepository(name);
    const baseline = createEmptyPlan('2027-01-15', 'baseline-plan');
    await planRepository.save(baseline);
    await ledgerRepository.replaceDataset(ledger());

    const incomingPlan = createEmptyPlan('2027-02-01', 'replacement-plan');
    const incomingLedger = { ...ledger(), transactions: [] };
    const text = serializeBackupV2({ plan: incomingPlan, ledger: incomingLedger }, exportedAt);
    const revision = await captureBackupRevision(['plan', 'ledger'], name);
    await restoreBackupDocument(text, { plan: planRepository, ledger: ledgerRepository }, revision, name);
    expect(await planRepository.load()).toEqual(incomingPlan);
    expect((await ledgerRepository.load()).transactions).toEqual([]);

    const staleRevision = await captureBackupRevision(['plan', 'ledger'], name);
    await planRepository.save({ ...incomingPlan, displayName: 'Newer saved plan' });
    const rejected = serializeBackupV2({ plan: baseline, ledger: ledger() }, exportedAt);
    await expect(restoreBackupDocument(rejected, { plan: planRepository, ledger: ledgerRepository }, staleRevision, name)).rejects.toThrow('changed');
    expect((await planRepository.load())?.displayName).toBe('Newer saved plan');
    expect((await ledgerRepository.load()).transactions).toEqual([]);
  });

  it('rolls back both sections when an atomic restore write fails', async () => {
    const name = crypto.randomUUID();
    const planRepository = createPlanRepository(name);
    const ledgerRepository = createLedgerRepository(name);
    const baseline = createEmptyPlan('2027-01-15', 'baseline-plan');
    await planRepository.save(baseline);
    const beforeLedger = ledger();
    await ledgerRepository.replaceDataset(beforeLedger);
    const revision = await captureBackupRevision(['plan', 'ledger'], name);
    const replacement = serializeBackupV2({
      plan: createEmptyPlan('2027-02-01', 'replacement-plan'),
      ledger: beforeLedger,
    }, exportedAt);

    const originalPut = IDBObjectStore.prototype.put;
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
      if (this.name === 'transactions') throw new DOMException('Synthetic quota failure', 'QuotaExceededError');
      return originalPut.call(this, ...args);
    });
    try {
      await expect(restoreBackupDocument(replacement, { plan: planRepository, ledger: ledgerRepository }, revision, name)).rejects.toThrow('not restored');
    } finally { put.mockRestore(); }

    const database = await openDB(name);
    expect(await database.get('plans', 'baseline')).toEqual(baseline);
    expect(await database.getAll('transactions')).toHaveLength(1);
    database.close();
  });
});
