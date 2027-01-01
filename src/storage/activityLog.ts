import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction } from 'idb';
import { ZodError } from 'zod';
import { PlanInputError } from '../domain/money';
import { StorageError } from './database';

/**
 * A private, device-only activity log: what the user did and what went wrong, kept as one rolling
 * segment per local day. It never leaves the device, is not part of backups, and by design holds no
 * amounts, names, notes or dates of records — only allowlisted event and diagnostic categories.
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
  error?: { name: string };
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
  /** Records a failed action without copying the exception's text or stack. */
  failure(event: string, cause: unknown, detail?: ActivityDetail): void;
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

/** Classes are checked directly because a production build renames them. */
function errorName(cause: Error | DOMException) {
  if (cause instanceof PlanInputError) return 'PlanInputError';
  if (cause instanceof StorageError) return 'StorageError';
  if (cause instanceof ZodError) return 'ZodError';
  if (cause instanceof TypeError) return 'TypeError';
  if (cause instanceof RangeError) return 'RangeError';
  if (cause instanceof SyntaxError) return 'SyntaxError';
  if (cause instanceof DOMException) {
    return ['AbortError', 'ConstraintError', 'InvalidStateError', 'NotAllowedError', 'QuotaExceededError', 'VersionError']
      .includes(cause.name) ? cause.name : 'DOMException';
  }
  return 'Error';
}

const isRefusal = (cause: Error | DOMException) => cause instanceof PlanInputError || cause instanceof StorageError
  || cause instanceof ZodError || cause.name === 'ConstraintError' || Object.getPrototypeOf(cause) === Error.prototype;

/**
 * Records only a fixed error category. Exception messages, names and stacks can contain arbitrary
 * financial data, even when they originate from the browser rather than a user-visible input.
 */
export function describeFailure(cause: unknown, unexpected = false): { level: ActivityLevel; error: NonNullable<ActivityEntry['error']> } {
  try {
    if (cause instanceof Error || cause instanceof DOMException) {
      const name = errorName(cause);
      return { level: !unexpected && isRefusal(cause) ? 'warning' : 'error', error: { name } };
    }
    return { level: 'error', error: { name: 'NonError' } };
  } catch {
    return { level: 'error', error: { name: 'Error' } };
  }
}

const EVENTS = new Set([
  'app.open', 'app.exception', 'app.unhandled-rejection', 'app.crash',
  'navigate.workspace', 'navigate.page', 'navigate.ledger-view', 'navigate.planning-tab', 'navigate.flow-mode',
  'ledger.load', 'entry.add', 'entry.edit', 'entry.delete', 'entry.restore', 'entry.split', 'entry.split-undo',
  'income.confirm-zero', 'category.save', 'tag.create', 'tag.save', 'tag.delete', 'trip.change',
  'outlook.save', 'occurrence.record', 'occurrence.record-undo', 'occurrence.link', 'occurrence.unlink',
  'occurrence.skip', 'expectation.save', 'expectation.delete', 'backup.export', 'backup.inspect', 'backup.restore',
  'plan.load', 'plan.save', 'plan.export', 'plan.inspect', 'plan.restore', 'plan.reset', 'reserve.copy',
  'reserve.undo', 'log.retention', 'log.download',
]);

const DETAIL_VALUES: Record<string, readonly string[]> = {
  type: ['income', 'expense', 'refund', 'transfer'],
  kind: ['income', 'expense', 'trip', 'project', 'vehicle', 'general'],
  amount: ['positive', 'negative', 'zero', 'not a number'],
  category: ['chosen', 'missing', 'none needed'],
  date: ['chosen', 'missing'],
  mode: ['ledger', 'combined', 'available', 'create', 'update'],
  result: ['saved', 'download', 'cancelled'],
  from: ['bookkeeping', 'planning', 'flow', 'workspace', 'settings', 'help', 'activity'],
  to: ['bookkeeping', 'planning', 'flow', 'workspace', 'settings', 'help', 'activity',
    'ledger', 'calendar', 'categories', 'tags', 'outlook', 'year', 'projection', 'accounts', 'income',
    'transfers', 'purchases', 'recorded', 'planned'],
  workspace: ['bookkeeping', 'planning', 'flow'],
  page: ['workspace', 'settings', 'help', 'activity'],
  app: ['installed'],
  stage: ['read', 'first save of an empty plan', 'refresh after the change was saved', 'refresh after the restore was saved'],
  source: ['file picker'],
  recurrence: ['once', 'weekly', 'biweekly', 'monthly', 'semimonthly', 'per-paycheck'],
};
const BOOLEAN_DETAILS = new Set(['addedAmounts', 'otherMonth', 'split', 'archived', 'isNew', 'tripDates', 'plan']);

function safeDetail(detail: ActivityDetail | undefined): ActivityDetail | undefined {
  if (!detail) return undefined;
  const safe: ActivityDetail = {};
  for (const [key, value] of Object.entries(detail)) {
    if (typeof value === 'string' && Object.hasOwn(DETAIL_VALUES, key) && DETAIL_VALUES[key].includes(value)) safe[key] = value;
    else if (typeof value === 'boolean' && BOOLEAN_DETAILS.has(key)) safe[key] = value;
  }
  return safe;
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
  let database: Promise<IDBPDatabase<ActivitySchema>> | undefined;
  let prunedDay = '';
  let queue: Promise<unknown> = Promise.resolve();
  const open = () => database ??= openDB<ActivitySchema>(`${databaseName}-activity`, 2, {
    upgrade(db, oldVersion, _newVersion, transaction) {
      if (oldVersion < 1) {
        const entries = db.createObjectStore('entries', { keyPath: 'seq', autoIncrement: true });
        entries.createIndex('by-day', 'day');
        db.createObjectStore('settings', { keyPath: 'key' });
      } else if (oldVersion < 2) {
        transaction.objectStore('entries').clear();
      }
    },
    blocking(_current, _blocked, event) { if (event.target instanceof IDBDatabase) event.target.close(); },
  });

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

  function enqueue<T>(work: (db: IDBPDatabase<ActivitySchema>) => Promise<T>): Promise<T> {
    const next = queue.then(async () => {
      const db = await open();
      return work(db);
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

  return {
    action(event, detail) {
      try { record('action', EVENTS.has(event) ? event : 'app.unknown', safeDetail(detail)); } catch { /* logging never interrupts an action */ }
    },
    failure(event, cause, detail) {
      try {
        const safeEvent = EVENTS.has(event) ? event : 'app.unknown';
        const { level, error } = describeFailure(cause, safeEvent.startsWith('app.'));
        record(level, safeEvent, safeDetail(detail), error);
      } catch { /* logging never interrupts an action */ }
    },
    async list() {
      const entries = await enqueue(async (db) => {
        const transaction = both(db);
        await prune(transaction, await readRetention(transaction.objectStore('settings')));
        const all = await transaction.objectStore('entries').getAll();
        await transaction.done;
        return all;
      });
      return entries.reverse();
    },
    async clear() { await enqueue((db) => db.clear('entries')); },
    async retention() {
      return enqueue(async (db) => readRetention({ get: (key) => db.get('settings', key) }));
    },
    async setRetention(days) {
      if (!isRetention(days)) throw new RangeError('Choose a supported number of days.');
      // One transaction: the new setting and the deletion it implies commit together or not at all.
      await enqueue(async (db) => {
        const transaction = both(db);
        await transaction.objectStore('settings').put({ key: 'retention-days', value: days });
        await prune(transaction, days);
        await transaction.done;
      });
    },
    async flush() { await queue; },
  };
}

/** A log that records nothing, for tests and contexts without a provider. */
export const silentActivityLog: ActivityLog = {
  action() {}, failure() {}, list: async () => [], clear: async () => {}, retention: async () => DEFAULT_RETENTION,
  setRetention: async () => {}, flush: async () => {},
};
