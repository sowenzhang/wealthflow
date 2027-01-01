import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction } from 'idb';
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

/** The owner capped retention at 3 days. */
export const RETENTION_CHOICES = [0, 1, 2, 3] as const;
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
 * become “[name]” (ignoring case), quoted text becomes “…”, dates become “[date]”, and amounts become
 * their sign. Bare whole numbers are kept: Wealthflow's messages use them only for counts and limits.
 */
export function redact(text: string, privateTerms: readonly string[] = [], limit = 500) {
  let result = text;
  const terms = [...new Set(privateTerms.map((item) => item.trim()).filter((item) => item.length > 1))].sort((first, second) => second.length - first.length);
  for (const term of terms) result = result.replace(new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '[name]');
  return result
    .replace(/[“"‘][^“”"‘’]{1,200}[”"’]/g, '“…”')
    .replace(/\b\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z?)?\b/g, '[date]')
    .replace(/\b\d{4}-\d{2}\b(?!-)/g, '[month]')
    .replace(AMOUNT, (match) => /[-−]/.test(match) ? '[negative number]' : '[positive number]')
    .slice(0, limit);
}

/** Classes are checked directly because a production build renames them. */
function errorName(cause: Error | DOMException) {
  if (cause instanceof PlanInputError) return 'PlanInputError';
  if (cause instanceof StorageError) return 'StorageError';
  if (cause instanceof ZodError) return 'ZodError';
  return /^[A-Za-z]{1,40}$/.test(cause.name) ? cause.name : 'Error';
}

const isRefusal = (cause: Error | DOMException) => cause instanceof PlanInputError || cause instanceof StorageError
  || cause instanceof ZodError || cause.name === 'ConstraintError' || Object.getPrototypeOf(cause) === Error.prototype;

/**
 * Keeps the reason for a failure with private values removed. Expected refusals (validation, conflicts,
 * duplicates, plain `Error` messages written for the user) are warnings; anything else — and anything
 * reported as `unexpected`, such as an uncaught error or a crashed screen — is an error with a
 * shortened stack. It never throws, even for unusual thrown values.
 */
export function describeFailure(cause: unknown, privateTerms: readonly string[] = [], unexpected = false): { level: ActivityLevel; error: NonNullable<ActivityEntry['error']> } {
  try {
    if (cause instanceof Error || cause instanceof DOMException) {
      const name = errorName(cause);
      const message = redact(String(cause.message), privateTerms);
      if (!unexpected && isRefusal(cause)) return { level: 'warning', error: { name, message } };
      const stack = typeof cause.stack === 'string' && cause.stack ? redact(cause.stack, privateTerms, 2000) : undefined;
      return { level: 'error', error: { name, message, ...(stack ? { stack } : {}) } };
    }
    return { level: 'error', error: { name: typeof cause, message: typeof cause === 'string' ? redact(cause, privateTerms) : 'A non-error value was thrown.' } };
  } catch {
    return { level: 'error', error: { name: 'Error', message: 'The failure could not be described.' } };
  }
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
  let prunedDay = '';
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

  type Both = IDBPTransaction<ActivitySchema, ('entries' | 'settings')[], 'readwrite'>;
  const both = (db: IDBPDatabase<ActivitySchema>): Both => db.transaction(['entries', 'settings'], 'readwrite');

  // Retention is read inside each transaction, so turning the log off in one tab stops every other tab too.
  async function readRetention(settings: { get(key: string): Promise<{ key: string; value: number } | undefined> }) {
    const saved = (await settings.get('retention-days'))?.value;
    return isRetention(saved) ? saved : DEFAULT_RETENTION;
  }

  async function prune(transaction: Both, days: RetentionDays) {
    const entries = transaction.objectStore('entries');
    if (days === 0) { await entries.clear(); return; }
    let old = await entries.index('by-day').openCursor(IDBKeyRange.upperBound(oldestKeptDay(now(), days), true));
    while (old) { await old.delete(); old = await old.continue(); }
    await trim(transaction);
  }

  async function trim(transaction: Both) {
    const entries = transaction.objectStore('entries');
    let extra = await entries.count() - MAX_ENTRIES;
    let cursor = extra > 0 ? await entries.openCursor() : null;
    while (cursor && extra > 0) { await cursor.delete(); extra -= 1; cursor = await cursor.continue(); }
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
      const transaction = both(db);
      const days = await readRetention(transaction.objectStore('settings'));
      if (days > 0) {
        await transaction.objectStore('entries').add({ at: at.toISOString(), day: localDay(at), level, event,
          ...(detail && Object.keys(detail).length ? { detail } : {}), ...(error ? { error } : {}) });
        const today = localDay(now());
        if (prunedDay !== today) { prunedDay = today; await prune(transaction, days); }
        else await trim(transaction);
      }
      await transaction.done;
    }).catch(() => undefined);
  }

  /** Detail values are chosen by the code, but strings are still redacted in case one carries typed text. */
  function safeDetail(detail: ActivityDetail | undefined, terms: readonly string[]) {
    if (!detail) return undefined;
    return Object.fromEntries(Object.entries(detail).map(([key, value]) => [key, typeof value === 'string' ? redact(value, terms, 200) : value]));
  }

  return {
    action(event, detail) {
      try { record('action', event, safeDetail(detail, [...privateTerms.values()].flat())); } catch { /* logging never interrupts an action */ }
    },
    failure(event, cause, detail) {
      try {
        const terms = [...privateTerms.values()].flat();
        const { level, error } = describeFailure(cause, terms, event.startsWith('app.'));
        record(level, event, safeDetail(detail, terms), error);
      } catch { /* logging never interrupts an action */ }
    },
    setPrivateTerms(source, terms) { privateTerms.set(source, [...terms]); },
    async list() {
      const entries = await enqueue(async (db) => {
        const transaction = both(db);
        await prune(transaction, await readRetention(transaction.objectStore('settings')));
        const all = await transaction.objectStore('entries').getAll();
        await transaction.done;
        return all;
      });
      return (entries ?? []).reverse();
    },
    async clear() { await enqueue((db) => db.clear('entries')); },
    async retention() {
      return (await enqueue(async (db) => readRetention({ get: (key) => db.get('settings', key) }))) ?? DEFAULT_RETENTION;
    },
    async setRetention(days) {
      if (!isRetention(days)) throw new RangeError('Choose a supported number of days.');
      // One transaction: the new setting and the deletion it implies commit together or not at all.
      const stored = await enqueue(async (db) => {
        const transaction = both(db);
        await transaction.objectStore('settings').put({ key: 'retention-days', value: days });
        await prune(transaction, days);
        await transaction.done;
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
