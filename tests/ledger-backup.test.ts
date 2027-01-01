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
  restoreParsedBackupDocument,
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
  it('exports and restores a large synthetic ledger', async () => {
    const data = ledger();
    data.transactions = Array.from({ length: 10000 }, (_, index) => ({
      ...data.transactions[0], id: `synthetic-${index}`, note: `Synthetic record ${index}`,
    }));
    const text = serializeBackupV2({ ledger: data }, exportedAt);
    const restored = parseBackupV2(text).ledger!;
    expect(restored.transactions).toHaveLength(10000);
    expect(restored.transactions[0]).toEqual(data.transactions[0]);
    expect(restored.transactions[9999]).toEqual(data.transactions[9999]);
    const name = crypto.randomUUID();
    const ledgerRepository = createLedgerRepository(name);
    const revision = await captureBackupRevision(['ledger'], name);
    await restoreBackupDocument(text, { plan: createPlanRepository(name), ledger: ledgerRepository }, revision, name);
    const saved = await ledgerRepository.load();
    expect(saved.transactions).toHaveLength(10000);
    expect(saved.transactions.find((entry) => entry.id === 'synthetic-9999')).toEqual(data.transactions[9999]);
  }, 30000);

  it('exports and atomically restores 100,000 entries in a backup exceeding 100 MiB', async () => {
    const data = ledger();
    data.tags = Array.from({ length: 3 }, (_, index) => ({
      id: `synthetic-tag-${index}`.padEnd(100, 't'), name: `Synthetic tag ${index}`, kind: 'general' as const, archived: false,
    }));
    const tagIds = data.tags.map((tag) => tag.id);
    data.transactions = Array.from({ length: 100000 }, (_, index) => ({
      ...data.transactions[0],
      id: `synthetic-${index}`.padEnd(100, 'i'),
      note: `Synthetic café ${'n'.repeat(180)}`,
      accountId: 'a'.repeat(100),
      splitGroupId: 's'.repeat(100),
      occurrenceId: JSON.stringify([`synthetic-${index}`.padEnd(65, 'o'), '2027-01-15']),
      tagIds,
    }));
    const text = serializeBackupV2({ ledger: data }, exportedAt);
    expect(text.length).toBeGreaterThan(100 * 1024 * 1024);
    const name = crypto.randomUUID();
    const ledgerRepository = createLedgerRepository(name);
    const revision = await captureBackupRevision(['ledger'], name);
    await restoreBackupDocument(text, { plan: createPlanRepository(name), ledger: ledgerRepository }, revision, name);
    const database = await openDB(name);
    expect(await database.count('transactions')).toBe(100000);
    expect(await database.get('transactions', data.transactions[99999].id)).toEqual(data.transactions[99999]);
    database.close();
  }, 180000);

  it('revalidates a preview before any replacement if its data was changed', async () => {
    const name = crypto.randomUUID();
    const ledgerRepository = createLedgerRepository(name);
    await ledgerRepository.replaceDataset(ledger());
    const revision = await captureBackupRevision(['ledger'], name);
    const preview = parseBackupV2(serializeBackupV2({ ledger: ledger() }, exportedAt));
    preview.ledger!.transactions[0].tagIds = ['missing'];
    await expect(restoreParsedBackupDocument(preview, { plan: createPlanRepository(name), ledger: ledgerRepository }, revision, name))
      .rejects.toThrow('invalid');
    expect((await ledgerRepository.load()).transactions[0].id).toBe('synthetic-entry');
  });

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

  it.each(['scaffold-1', 'income-1', 'forecast-1'])('restores a legacy %s plan without replacing ledger entries', async (version) => {
    const name = crypto.randomUUID();
    const planRepository = createPlanRepository(name);
    const ledgerRepository = createLedgerRepository(name);
    const originalLedger = ledger();
    await ledgerRepository.replaceDataset(originalLedger);
    const plan = createEmptyPlan('2027-01-15', 'legacy-plan');
    const text = JSON.stringify({ format: 'wealthflow-backup', backupVersion: 1, calculationVersion: version, exportedAt, plan });
    const revision = await captureBackupRevision(['plan'], name);
    await restoreBackupDocument(text, { plan: planRepository, ledger: ledgerRepository }, revision, name);
    expect(await planRepository.load()).toEqual(plan);
    expect((await ledgerRepository.load()).transactions).toEqual(originalLedger.transactions);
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
