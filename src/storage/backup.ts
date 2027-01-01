import { z } from 'zod';
import { validateLedgerDataset, type LedgerDataset, type LedgerPreference } from '../domain/ledger';
import { ACTIVE_TRIP_KEY } from '../domain/ledgerReview';
import { CALCULATION_VERSION, planSchema, type Plan } from '../domain/plan';
import { connectDatabase, StorageError } from './database';
import type { PlanRepository } from './repository';

/** Per-device UI state such as trip mode never leaves the device or arrives through a restore. */
const portablePreference = (preference: LedgerPreference) => preference.key !== ACTIVE_TRIP_KEY;

const supportedCalculationVersion = z.enum(['scaffold-1', 'income-1', CALCULATION_VERSION]);

const backupSchema = z.strictObject({
  format: z.literal('wealthflow-backup'),
  backupVersion: z.literal(1),
  calculationVersion: supportedCalculationVersion,
  exportedAt: z.iso.datetime(),
  plan: planSchema,
});

const backupV2Schema = z.strictObject({
  format: z.literal('wealthflow-backup'),
  backupVersion: z.literal(2),
  exportedAt: z.iso.datetime(),
  calculationVersion: supportedCalculationVersion,
  includedSections: z.array(z.enum(['plan', 'ledger'])).min(1).max(2),
  plan: planSchema.optional(),
  ledger: z.unknown().optional(),
}).superRefine((backup, context) => {
  const sections = new Set(backup.includedSections);
  if (sections.size !== backup.includedSections.length) {
    context.addIssue({ code: 'custom', path: ['includedSections'], message: 'Backup sections must be unique.' });
  }
  if (sections.has('plan') !== (backup.plan !== undefined)) {
    context.addIssue({ code: 'custom', path: ['plan'], message: 'Backup plan section does not match its contents.' });
  }
  if (sections.has('ledger') !== (backup.ledger !== undefined)) {
    context.addIssue({ code: 'custom', path: ['ledger'], message: 'Backup ledger section does not match its contents.' });
  }
});

export interface BackupV2 {
  format: 'wealthflow-backup';
  backupVersion: 2;
  exportedAt: string;
  calculationVersion: string;
  includedSections: ('plan' | 'ledger')[];
  plan?: Plan;
  ledger?: LedgerDataset;
}

export interface BackupRevision {
  planIncluded: boolean;
  planFingerprint?: string;
  ledgerIncluded: boolean;
  ledgerGeneration?: number;
  ledgerFingerprint?: string;
}

const ledgerStores = ['categories', 'tags', 'transactions', 'preferences', 'expectations'] as const;
type LedgerStoreReader = { objectStore(name: typeof ledgerStores[number]): { getAll(): Promise<unknown[]> } };

// Ordinary ledger writes do not bump the restore generation, so compare stored rows as well.
async function fingerprintLedger(transaction: LedgerStoreReader) {
  return JSON.stringify(await Promise.all(ledgerStores.map((store) => transaction.objectStore(store).getAll())));
}

export interface PersistedSnapshot {
  plan?: Plan;
  planUnreadable: boolean;
  ledger: LedgerDataset;
}

/** Reads saved Planning and Ledger data in one transaction without changing any editor's conflict baseline. */
export async function readPersistedSnapshot(databaseName = 'wealthflow'): Promise<PersistedSnapshot> {
  const database = await connectDatabase(databaseName);
  try {
    const transaction = database.transaction(['plans', ...ledgerStores], 'readonly');
    const [storedPlan, categories, tags, transactions, preferences, expectations] = await Promise.all([
      transaction.objectStore('plans').get('baseline'),
      transaction.objectStore('categories').getAll(),
      transaction.objectStore('tags').getAll(),
      transaction.objectStore('transactions').getAll(),
      transaction.objectStore('preferences').getAll(),
      transaction.objectStore('expectations').getAll(),
    ]);
    await transaction.done;
    const plan = storedPlan === undefined ? undefined : planSchema.safeParse(storedPlan);
    categories.sort((first, second) => first.kind === second.kind
      ? first.displayOrder - second.displayOrder
      : first.kind === 'income' ? -1 : 1);
    return {
      ...(plan?.success ? { plan: plan.data } : {}),
      planUnreadable: plan !== undefined && !plan.success,
      ledger: validateLedgerDataset({
        categories, tags, transactions, preferences: preferences.filter(portablePreference),
        ...(expectations.length ? { expectations } : {}),
      }),
    };
  } finally { database.close(); }
}

export async function captureBackupRevision(
  includedSections: ('plan' | 'ledger')[],
  databaseName = 'wealthflow',
): Promise<BackupRevision> {
  const database = await connectDatabase(databaseName);
  try {
    const stores = includedSections.includes('plan') && includedSections.includes('ledger')
      ? ['plans', 'metadata', ...ledgerStores] as const
      : includedSections.includes('plan') ? ['plans'] as const : ['metadata', ...ledgerStores] as const;
    const transaction = database.transaction(stores, 'readonly');
    let planFingerprint: string | undefined;
    let ledgerGeneration: number | undefined;
    let ledgerFingerprint: string | undefined;
    if (includedSections.includes('plan')) {
      const current = await transaction.objectStore('plans').get('baseline');
      planFingerprint = current === undefined ? undefined : JSON.stringify(current);
    }
    if (includedSections.includes('ledger')) {
      const marker = await transaction.objectStore('metadata').get('generation');
      if (!marker || typeof marker.value !== 'number') throw new StorageError('Ledger generation marker is missing. Saved records were not changed.');
      ledgerGeneration = marker.value;
      ledgerFingerprint = await fingerprintLedger(transaction as unknown as LedgerStoreReader);
    }
    await transaction.done;
    return {
      planIncluded: includedSections.includes('plan'),
      ...(includedSections.includes('plan') ? { planFingerprint } : {}),
      ledgerIncluded: includedSections.includes('ledger'),
      ...(includedSections.includes('ledger') ? { ledgerGeneration, ledgerFingerprint } : {}),
    };
  } finally { database.close(); }
}

export function serializeBackup(plan: Plan, exportedAt: string): string {
  const text = JSON.stringify(backupSchema.parse({
    format: 'wealthflow-backup',
    backupVersion: 1,
    calculationVersion: CALCULATION_VERSION,
    exportedAt,
    plan,
  }), null, 2);
  return text;
}

export function serializeBackupV2(
  sections: { plan?: Plan; ledger?: LedgerDataset },
  exportedAt: string,
): string {
  const includedSections: ('plan' | 'ledger')[] = [];
  if (sections.plan) includedSections.push('plan');
  if (sections.ledger) includedSections.push('ledger');
  if (!includedSections.length) throw new Error('Choose at least one section to include in the backup.');
  const ledger = sections.ledger ? validateLedgerDataset(sections.ledger) : undefined;
  const text = JSON.stringify(backupV2Schema.parse({
    format: 'wealthflow-backup',
    backupVersion: 2,
    exportedAt,
    calculationVersion: CALCULATION_VERSION,
    includedSections,
    ...(sections.plan ? { plan: sections.plan } : {}),
    ...(ledger ? { ledger } : {}),
  }));
  return text;
}

function parseBackupV2Value(value: unknown): BackupV2 {
  const result = backupV2Schema.safeParse(value);
  if (!result.success) {
    throw new Error('This is not a supported Wealthflow backup, or its data is invalid. Your saved data has not changed.');
  }
  let ledger: LedgerDataset | undefined;
  try {
    ledger = result.data.ledger === undefined ? undefined : validateLedgerDataset(result.data.ledger);
  } catch (cause) {
    if (cause instanceof RangeError) {
      throw new Error('This device could not validate the backup with the available memory. Saved data has not changed.');
    }
    if (!(cause instanceof Error)) throw cause;
    throw new Error('This is not a supported Wealthflow backup, or its data is invalid. Your saved data has not changed.');
  }
  return {
    format: result.data.format,
    backupVersion: result.data.backupVersion,
    exportedAt: result.data.exportedAt,
    calculationVersion: result.data.calculationVersion,
    includedSections: result.data.includedSections,
    ...(result.data.plan ? { plan: result.data.plan } : {}),
    ...(ledger ? { ledger } : {}),
  };
}

export function parseBackupV2(text: string): BackupV2 {
  let value: unknown;
  try { value = JSON.parse(text); }
  catch (cause) {
    if (!(cause instanceof SyntaxError)) throw cause;
    throw new Error('This file is not valid JSON. Your saved data has not changed.');
  }
  return parseBackupV2Value(value);
}

function parseBackupValue(value: unknown): Plan {
  const result = backupSchema.safeParse(value);
  if (!result.success) {
    throw new Error('This is not a supported Wealthflow backup, or its data is invalid. Your current plan has not changed.');
  }
  return result.data.plan;
}

export function parseBackup(text: string): Plan {
  let value: unknown;
  try { value = JSON.parse(text); }
  catch (cause) {
    if (!(cause instanceof SyntaxError)) throw cause;
    throw new Error('This file is not valid JSON. Your current plan has not changed.');
  }
  return parseBackupValue(value);
}

export function parseBackupDocument(text: string): BackupV2 | { backupVersion: 1; plan: Plan } {
  let value: unknown;
  try { value = JSON.parse(text); }
  catch (cause) {
    if (!(cause instanceof SyntaxError)) throw cause;
    throw new Error('This file is not valid JSON. Your saved data has not changed.');
  }
  if (typeof value === 'object' && value !== null && 'backupVersion' in value && value.backupVersion === 2) {
    return parseBackupV2Value(value);
  }
  return { backupVersion: 1, plan: parseBackupValue(value) };
}

export async function restoreBackup(text: string, repository: PlanRepository): Promise<Plan> {
  const plan = parseBackup(text);
  await repository.replace(plan);
  return plan;
}

export async function restoreBackupDocument(
  text: string,
  repositories: { plan: PlanRepository; ledger: { load(): Promise<LedgerDataset> } },
  revision?: BackupRevision,
  databaseName = 'wealthflow',
): Promise<BackupV2 | { backupVersion: 1; plan: Plan }> {
  return restoreParsedBackupDocument(parseBackupDocument(text), repositories, revision, databaseName);
}

export async function restoreParsedBackupDocument(
  backup: BackupV2 | { backupVersion: 1; plan: Plan },
  repositories: { plan: PlanRepository; ledger: { load(): Promise<LedgerDataset> } },
  revision?: BackupRevision,
  databaseName = 'wealthflow',
): Promise<BackupV2 | { backupVersion: 1; plan: Plan }> {
  backup = backup.backupVersion === 1
    ? { backupVersion: 1, plan: planSchema.parse(backup.plan) }
    : parseBackupV2Value(backup);
  if (backup.backupVersion === 1) {
    if (!revision?.planIncluded || revision.ledgerIncluded) {
      throw new StorageError('The backup preview is out of date. Review the file again before replacing saved data.');
    }
    const database = await connectDatabase(databaseName);
    try {
      const transaction = database.transaction('plans', 'readwrite');
      try {
        const store = transaction.objectStore('plans');
        const current = await store.get('baseline');
        if (JSON.stringify(current) !== revision.planFingerprint) {
          throw new StorageError('The saved plan changed in another tab. Review the backup again before replacing it.');
        }
        await store.put(backup.plan, 'baseline');
        await transaction.done;
      } catch (cause) {
        try { transaction.abort(); } catch (abortError) {
          if (!(abortError instanceof DOMException && abortError.name === 'InvalidStateError')) throw abortError;
        }
        void transaction.done.catch(() => undefined);
        if (cause instanceof DOMException && cause.name === 'QuotaExceededError') {
          throw new StorageError('Local storage is full. The backup was not restored; saved data is unchanged.');
        }
        throw cause;
      }
    } finally { database.close(); }
    await repositories.plan.load();
    return backup;
  }
  if (!revision || revision.planIncluded !== backup.includedSections.includes('plan') ||
      revision.ledgerIncluded !== backup.includedSections.includes('ledger')) {
    throw new StorageError('The backup preview is out of date. Review the file again before replacing saved data.');
  }
  const database = await connectDatabase(databaseName);
  try {
    const stores = ['plans', 'categories', 'tags', 'transactions', 'preferences', 'expectations', 'metadata'] as const;
    const transaction = database.transaction(stores, 'readwrite');
    try {
      const planStore = transaction.objectStore('plans');
      const metadata = transaction.objectStore('metadata');
      const currentPlan = await planStore.get('baseline');
      const marker = await metadata.get('generation');
      if (!marker || typeof marker.value !== 'number') throw new StorageError('Ledger generation marker is missing. Saved records were not changed.');
      if (revision.planIncluded && JSON.stringify(currentPlan) !== revision.planFingerprint) {
        throw new StorageError('The saved plan changed in another tab. Review the backup again before replacing it.');
      }
      if (revision.ledgerIncluded && (marker.value !== revision.ledgerGeneration ||
          await fingerprintLedger(transaction as unknown as LedgerStoreReader) !== revision.ledgerFingerprint)) {
        throw new StorageError('The ledger changed in another tab. Review the backup again before replacing it.');
      }
      if (backup.plan) await planStore.put(backup.plan, 'baseline');
      if (backup.ledger) {
        await Promise.all([
          transaction.objectStore('categories').clear(),
          transaction.objectStore('tags').clear(),
          transaction.objectStore('transactions').clear(),
          transaction.objectStore('preferences').clear(),
          transaction.objectStore('expectations').clear(),
        ]);
        for (const category of backup.ledger.categories) await transaction.objectStore('categories').put(category);
        for (const tag of backup.ledger.tags) await transaction.objectStore('tags').put(tag);
        for (const entry of backup.ledger.transactions) await transaction.objectStore('transactions').put(entry);
        for (const preference of backup.ledger.preferences.filter(portablePreference)) await transaction.objectStore('preferences').put(preference);
        for (const expectation of backup.ledger.expectations ?? []) await transaction.objectStore('expectations').put(expectation);
        await metadata.put({ key: 'generation', value: marker.value + 1 });
      }
      await transaction.done;
    } catch (cause) {
      try { transaction.abort(); } catch (abortError) {
        if (!(abortError instanceof DOMException && abortError.name === 'InvalidStateError')) throw abortError;
      }
      void transaction.done.catch(() => undefined);
      if (cause instanceof DOMException && cause.name === 'QuotaExceededError') {
        throw new StorageError('Local storage is full. The backup was not restored; saved data is unchanged.');
      }
      throw cause;
    }
  } finally { database.close(); }
  await Promise.all([
    backup.plan ? repositories.plan.load() : Promise.resolve(undefined),
    backup.ledger ? repositories.ledger.load() : Promise.resolve(undefined),
  ]);
  return backup;
}
