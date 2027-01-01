import { openDB } from 'idb';
import { describe, expect, it, vi } from 'vitest';
import { MAX_BACKUP_BYTES, parseBackup, restoreBackup, serializeBackup } from '../src/storage/backup';
import { createPlanRepository, DATABASE_VERSION, type PlanRepository } from '../src/storage/repository';
import { createEmptyPlan } from '../src/domain/plan';
import { syntheticPlan } from './fixtures';

const exportedAt = '2028-02-01T12:00:00.000Z';

describe('versioned local backups', () => {
  it('round trips every baseline input, exact cents, units, dates and explicit assumptions', () => {
    const fixture = syntheticPlan();
    const text = serializeBackup(fixture, exportedAt);
    expect(text).toContain('"backupVersion": 1');
    expect(text).toContain('"calculationVersion": "forecast-1"');
    expect(parseBackup(text)).toEqual(fixture);
  });

  it.each([
    '{broken', 'null', '{}',
    JSON.stringify({ format: 'different-product', backupVersion: 1 }),
  ])('rejects malformed or foreign files without attempting a save', async (text) => {
    const repository: PlanRepository = { load: vi.fn(), save: vi.fn(), replace: vi.fn() };
    await expect(restoreBackup(text, repository)).rejects.toThrow();
    expect(repository.replace).not.toHaveBeenCalled();
  });

  it('rejects unknown backup, schema and calculation versions without replacing saved data', async () => {
    const baseline = syntheticPlan();
    const repository = createPlanRepository(crypto.randomUUID());
    await repository.save(baseline);
    const backup = JSON.parse(serializeBackup(baseline, exportedAt)) as Record<string, unknown>;
    for (const altered of [
      { ...backup, backupVersion: 2 },
      { ...backup, calculationVersion: 'future-engine' },
      { ...backup, plan: { ...baseline, schemaVersion: 2 } },
    ]) {
      await expect(restoreBackup(JSON.stringify(altered), repository)).rejects.toThrow();
      expect(await repository.load()).toEqual(baseline);
    }
  });

  it('rejects oversized UTF-8 files', () => {
    expect(() => parseBackup(' '.repeat(MAX_BACKUP_BYTES + 1))).toThrow('5 MB');
    expect(() => parseBackup('é'.repeat(MAX_BACKUP_BYTES / 2 + 1))).toThrow('5 MB');
  });

  it('persists across repository instances and atomically restores instead of merging', async () => {
    const databaseName = crypto.randomUUID();
    const repository = createPlanRepository(databaseName);
    expect(await repository.load()).toBeUndefined();
    await repository.save(syntheticPlan());
    const reopened = createPlanRepository(databaseName);
    expect(await reopened.load()).toEqual(syntheticPlan());
    const empty = createEmptyPlan('2028-03-01', 'replacement');
    expect(await restoreBackup(serializeBackup(empty, exportedAt), reopened)).toEqual(empty);
    expect(await repository.load()).toEqual(empty);
  });

  it('preserves the baseline on invalid writes or failed storage', async () => {
    const repository = createPlanRepository(crypto.randomUUID());
    const baseline = syntheticPlan();
    await repository.save(baseline);
    await expect(repository.save({ ...baseline, asOfDate: '2028-02-30' })).rejects.toThrow();
    expect(await repository.load()).toEqual(baseline);
    const failing: PlanRepository = { load: vi.fn(), save: vi.fn(), replace: vi.fn().mockRejectedValue(new Error('Storage failed')) };
    await expect(restoreBackup(serializeBackup(baseline, exportedAt), failing)).rejects.toThrow('Storage failed');
  });

  it('does not overwrite damaged or incompatible stored data during load', async () => {
    const name = crypto.randomUUID();
    const repository = createPlanRepository(name);
    await repository.save(syntheticPlan());
    const database = await openDB(name, DATABASE_VERSION);
    await database.put('plans', { schemaVersion: 99 }, 'baseline');
    await expect(repository.load()).rejects.toThrow('has not been replaced');
    expect(await database.get('plans', 'baseline')).toEqual({ schemaVersion: 99 });
    database.close();
  });

  it('blocks stale-tab writes and permits a fresh read before saving again', async () => {
    const name = crypto.randomUUID();
    const first = createPlanRepository(name);
    await first.save(syntheticPlan());
    const second = createPlanRepository(name);
    const stale = await second.load();
    await first.save({ ...syntheticPlan(), displayName: 'Synthetic first-tab update' });
    await expect(second.save({ ...stale!, displayName: 'Synthetic stale-tab update' })).rejects.toThrow('Another tab changed');
    expect((await first.load())?.displayName).toBe('Synthetic first-tab update');
    const fresh = await second.load();
    await second.save({ ...fresh!, displayName: 'Synthetic reloaded update' });
    expect((await first.load())?.displayName).toBe('Synthetic reloaded update');
  });

  it('never silently replaces an incompatible record on normal save but allows explicit validated replacement', async () => {
    const name = crypto.randomUUID();
    const repository = createPlanRepository(name);
    await repository.save(syntheticPlan());
    const database = await openDB(name, DATABASE_VERSION);
    await database.put('plans', { schemaVersion: 99 }, 'baseline');
    await expect(repository.save(syntheticPlan())).rejects.toThrow('incompatible or damaged');
    expect(await database.get('plans', 'baseline')).toEqual({ schemaVersion: 99 });
    await repository.replace(syntheticPlan());
    expect(await repository.load()).toEqual(syntheticPlan());
    database.close();
  });

  it('refuses a newer physical database version without erasing it', async () => {
    const name = crypto.randomUUID();
    const repository = createPlanRepository(name);
    await repository.save(syntheticPlan());
    const newer = await openDB(name, DATABASE_VERSION + 1);
    await expect(repository.load()).rejects.toThrow('newer app');
    expect(await newer.get('plans', 'baseline')).toEqual(syntheticPlan());
    newer.close();
  });

  it('preserves all saved data when an explicit replacement hits a write failure', async () => {
    const repository = createPlanRepository(crypto.randomUUID());
    await repository.save(syntheticPlan());
    const write = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('Synthetic storage quota failure', 'QuotaExceededError');
    });
    await expect(repository.replace(createEmptyPlan('2028-03-01', 'reset'))).rejects.toThrow('quota');
    write.mockRestore();
    expect(await repository.load()).toEqual(syntheticPlan());
  });
});
