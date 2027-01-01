import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { ZodError } from 'zod';
import { PlanInputError } from '../domain/money';
import { StorageError } from './database';

/**
 * A private, device-only activity log: what the user did and what went wrong, kept as one rolling
 * segment per local day. It never leaves the device, is not part of backups, and by design holds no
 * amounts, names, notes or dates of records — only event names, entry types, counts and error details.
 */
export type ActivityLevel = 'action' | 'warning' | 'error';
export type ActivityDetail = Record<string, string | number | boolean>;

export interface ActivityEntry {
  seq?: number;
  /** ISO timestamp of when the event happened. */
  at: string;
  /** Local calendar day (YYYY-MM-DD) the event belongs to; each day is one rolling segment. */
  day: string;
  level: ActivityLevel;
  event: string;
  detail?: ActivityDetail;
  error?: { name: string; message?: string; stack?: string };
}

export const RETENTION_CHOICES = [0, 1, 3, 7, 14] as const;
export type RetentionDays = typeof RETENTION_CHOICES[number];
export const DEFAULT_RETENTION: RetentionDays = 3;
/** Upper bound so a loop of errors cannot fill the device. The oldest entries go first. */
export const MAX_ENTRIES = 5000;

interface ActivitySchema extends DBSchema {
  entries: { key: number; value: ActivityEntry; indexes: { 'by-day': string } };
  settings: { key: string; value: { key: string; value: number } };
}

export interface ActivityLog {
  action(event: string, detail?: ActivityDetail): void;
  /** Records a failed action with its reason; private names and amounts are removed from the message. */
  failure(event: string, cause: unknown, detail?: ActivityDetail): void;
  /** Names the user typed (tags, categories, accounts…) that must never appear in a message, grouped by source. */
  setPrivateTerms(source: string, terms: readonly string[]): void;
  list(): Promise<ActivityEntry[]>;
  clear(): Promise<void>;
  retention(): Promise<RetentionDays>;
  setRetention(days: RetentionDays): Promise<void>;
  /** Resolves once queued writes are stored. */
  flush(): Promise<void>;
}

export function localDay(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** The oldest local day kept when keeping `days` days including today. */
export function oldestKeptDay(today: Date, days: number) {
  return localDay(new Date(today.getFullYear(), today.getMonth(), today.getDate() - Math.max(days, 1) + 1));
}

export type AmountSign = 'positive' | 'negative' | 'zero' | 'not a number';

/** The sign of an amount. Failure details keep this instead of the amount itself. */
export function amountSign(value: string | number | undefined): AmountSign {
  if (value === undefined || (typeof value === 'string' && !value.trim())) return 'not a number';
  const number = typeof value === 'number' ? value
    : Number(value.trim().replace(/^\((.*)\)$/, '-$1').replace(/−/g, '-').replace(/[$€£¥,\s]/g, ''));
  if (!Number.isFinite(number)) return 'not a number';
  return number > 0 ? 'positive' : number < 0 ? 'negative' : 'zero';
}

const AMOUNT = /(?:[-−]\s?)?[$€£¥]\s?[-−]?[\d,]+(?:\.\d+)?|[-−]?\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b|[-−]?\b\d+\.\d+\b/g;

/**
 * Keeps a message readable for troubleshooting while removing private values: names the user typed
 * become “[name]”, quoted text becomes “…”, and amounts become their sign.
 */
export function redact(text: string, privateTerms: readonly string[] = []) {
  let result = text;
  for (const term of [...privateTerms].filter((item) => item.trim().length > 1).sort((first, second) => second.length - first.length)) {
    result = result.split(term).join('[name]');
  }
  return result
    .replace(/[“"‘][^“”"‘’]{1,200}[”"’]/g, '“…”')
    .replace(AMOUNT, (match) => /[-−]/.test(match) ? '[negative number]' : '[positive number]')
    .slice(0, 500);
}

/** Classes are checked directly because a production build renames them. */
function errorName(cause: Error | DOMException) {
  if (cause instanceof PlanInputError) return 'PlanInputError';
  if (cause instanceof StorageError) return 'StorageError';
  if (cause instanceof ZodError) return 'ZodError';
  return cause.name || 'Error';
}

/**
 * Keeps the reason for a failure with private values removed. Expected refusals (validation, conflicts,
 * duplicates) are warnings; anything else is an error and also keeps a shortened stack.
 */
export function describeFailure(cause: unknown, privateTerms: readonly string[] = []): { level: ActivityLevel; error: NonNullable<ActivityEntry['error']> } {
  if (cause instanceof Error || cause instanceof DOMException) {
    const name = errorName(cause);
    const message = redact(cause.message, privateTerms);
    const expected = cause instanceof PlanInputError || cause instanceof StorageError || cause instanceof ZodError
      || name === 'ConstraintError' || Object.getPrototypeOf(cause) === Error.prototype;
    if (expected) return { level: 'warning', error: { name, message } };
    const stack = cause.stack ? redact(cause.stack, privateTerms).slice(0, 2000) : undefined;
    return { level: 'error', error: { name, message, ...(stack ? { stack } : {}) } };
  }
  return { level: 'error', error: { name: typeof cause, message: typeof cause === 'string' ? redact(cause, privateTerms) : 'A non-error value was thrown.' } };
}

export function isRetention(value: unknown): value is RetentionDays {
  return RETENTION_CHOICES.some((choice) => choice === value);
}

/** One JSON object per line, oldest first, as a downloadable log file. */
export function formatLogFile(entries: readonly ActivityEntry[]) {
  return [...entries].sort((first, second) => (first.seq ?? 0) - (second.seq ?? 0))
    .map((entry) => JSON.stringify({ ...entry, seq: undefined })).join('\n') + (entries.length ? '\n' : '');
}

export function createActivityLog(databaseName = 'wealthflow', now: () => Date = () => new Date()): ActivityLog {
  let database: Promise<IDBPDatabase<ActivitySchema> | undefined> | undefined;
  let retentionDays: RetentionDays | undefined;
  let prunedDay = '';
  let writes = 0;
  let queue: Promise<unknown> = Promise.resolve();
  const privateTerms = new Map<string, readonly string[]>();

  const open = () => database ??= openDB<ActivitySchema>(`${databaseName}-activity`, 1, {
    upgrade(db) {
      const entries = db.createObjectStore('entries', { keyPath: 'seq', autoIncrement: true });
      entries.createIndex('by-day', 'day');
      db.createObjectStore('settings', { keyPath: 'key' });
    },
    blocking(_current, _blocked, event) { if (event.target instanceof IDBDatabase) event.target.close(); },
  }).catch(() => undefined);

  async function readRetention(db: IDBPDatabase<ActivitySchema>) {
    if (retentionDays !== undefined) return retentionDays;
    const saved = (await db.get('settings', 'retention-days'))?.value;
    retentionDays = isRetention(saved) ? saved : DEFAULT_RETENTION;
    return retentionDays;
  }

  async function prune(db: IDBPDatabase<ActivitySchema>, days: RetentionDays) {
    const transaction = db.transaction('entries', 'readwrite');
    if (days === 0) await transaction.store.clear();
    else await transaction.store.index('by-day').openCursor(IDBKeyRange.upperBound(oldestKeptDay(now(), days), true))
      .then(async function remove(cursor): Promise<void> { if (cursor) { await cursor.delete(); await remove(await cursor.continue()); } });
    const count = await transaction.store.count();
    if (count > MAX_ENTRIES) {
      let extra = count - MAX_ENTRIES;
      let cursor = await transaction.store.openCursor();
      while (cursor && extra > 0) { await cursor.delete(); extra -= 1; cursor = await cursor.continue(); }
    }
    await transaction.done;
  }

  function enqueue<T>(work: (db: IDBPDatabase<ActivitySchema>) => Promise<T>): Promise<T | undefined> {
    const next = queue.then(async () => {
      const db = await open();
      return db ? work(db) : undefined;
    });
    queue = next.catch(() => undefined);
    return next;
  }

  function record(level: ActivityLevel, event: string, detail?: ActivityDetail, error?: ActivityEntry['error']) {
    const at = now();
    void enqueue(async (db) => {
      const days = await readRetention(db);
      if (days === 0) return;
      await db.add('entries', { at: at.toISOString(), day: localDay(at), level, event,
        ...(detail && Object.keys(detail).length ? { detail } : {}), ...(error ? { error } : {}) });
      writes += 1;
      const today = localDay(now());
      if (prunedDay !== today || writes % 200 === 0) { prunedDay = today; await prune(db, days); }
    }).catch(() => undefined);
  }

  return {
    action: (event, detail) => record('action', event, detail),
    failure(event, cause, detail) {
      const { level, error } = describeFailure(cause, [...privateTerms.values()].flat());
      record(level, event, detail, error);
    },
    setPrivateTerms(source, terms) { privateTerms.set(source, [...terms]); },
    async list() {
      const entries = await enqueue(async (db) => {
        await prune(db, await readRetention(db));
        return db.getAll('entries');
      });
      return (entries ?? []).reverse();
    },
    async clear() { await enqueue((db) => db.clear('entries')); },
    async retention() { return (await enqueue(readRetention)) ?? DEFAULT_RETENTION; },
    async setRetention(days) {
      if (!isRetention(days)) throw new RangeError('Choose a supported number of days.');
      const stored = await enqueue(async (db) => {
        await db.put('settings', { key: 'retention-days', value: days });
        retentionDays = days;
        await prune(db, days);
        return true;
      });
      if (!stored) throw new Error('This browser could not open the activity log storage.');
    },
    async flush() { await queue; },
  };
}

/** A log that records nothing, for tests and contexts without a provider. */
export const silentActivityLog: ActivityLog = {
  action() {}, failure() {}, setPrivateTerms() {}, list: async () => [], clear: async () => {}, retention: async () => DEFAULT_RETENTION,
  setRetention: async () => {}, flush: async () => {},
};
