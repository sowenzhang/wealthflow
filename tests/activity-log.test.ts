import { describe, expect, it } from 'vitest';
import { openDB } from 'idb';
import { PlanInputError } from '../src/domain/money';
import {
  amountSign, createActivityLog, describeFailure, formatLogFile, oldestKeptDay, type ActivityEntry,
} from '../src/storage/activityLog';

describe('activity log privacy', () => {
  it('reports the sign of a typed amount without the amount', () => {
    expect(amountSign('18.50')).toBe('positive');
    expect(amountSign('(4.00)')).toBe('negative');
    expect(amountSign('−$3')).toBe('negative');
    expect(amountSign(0)).toBe('zero');
    expect(amountSign('12+')).toBe('not a number');
    expect(amountSign('')).toBe('not a number');
  });

  it('treats refusals as warnings and records only fixed error categories', () => {
    expect(describeFailure(new PlanInputError('Enter an amount above $0.00.'))).toEqual({
      level: 'warning', error: { name: 'PlanInputError' },
    });
    const crash = new TypeError('Cannot read Synthetic fund');
    crash.stack = 'TypeError: Cannot read Synthetic fund\n    at save (app.js:10:4)';
    const failure = describeFailure(crash);
    expect(failure.level).toBe('error');
    expect(failure.error).toEqual({ name: 'TypeError' });
    expect(describeFailure({ amount: 5 })).toEqual({ level: 'error', error: { name: 'NonError' } });
  });

  it('never throws while describing a hostile failure', () => {
    const hostile = new Error('x');
    Object.defineProperty(hostile, 'name', { get() { throw new Error('boom'); } });
    expect(() => describeFailure(hostile)).not.toThrow();
  });

  it('does not persist arbitrary error text, stack, event names or detail values', async () => {
    const log = createActivityLog(crypto.randomUUID());
    const error = new TypeError('X 12345 Synthetic name');
    error.stack = 'X 12345 Synthetic name';
    log.failure('entry.add', error, { type: 'expense', amount: 'positive', note: 'X', category: '12345', revision: 12345 });
    log.action('X 12345 Synthetic name', { to: 'X', bytes: 12345 });
    await log.flush();
    const entries = await log.list();
    expect(entries[1]).toMatchObject({ event: 'entry.add', detail: { type: 'expense', amount: 'positive' }, error: { name: 'TypeError' } });
    expect(entries[0].event).toBe('app.unknown');
    expect(JSON.stringify(entries)).not.toMatch(/12345|Synthetic|"X"|stack|revision/);
  });

  it('deletes old potentially sensitive log entries on upgrade and preserves retention', async () => {
    const name = crypto.randomUUID();
    const db = await openDB(`${name}-activity`, 1, {
      upgrade(database) {
        const entries = database.createObjectStore('entries', { keyPath: 'seq', autoIncrement: true });
        entries.createIndex('by-day', 'day');
        database.createObjectStore('settings', { keyPath: 'key' });
      },
    });
    await db.add('entries', { at: new Date().toISOString(), day: oldestKeptDay(new Date(), 1), level: 'error', event: 'entry.add', error: { message: 'Synthetic 12345' } });
    await db.put('settings', { key: 'retention-days', value: 1 });
    db.close();
    const log = createActivityLog(name);
    expect(await log.list()).toEqual([]);
    expect(await log.retention()).toBe(1);
  });

  it('surfaces an unavailable log instead of presenting it as empty', async () => {
    const name = crypto.randomUUID();
    const newer = await openDB(`${name}-activity`, 3);
    newer.close();
    const log = createActivityLog(name);
    await expect(log.list()).rejects.toMatchObject({ name: 'VersionError' });
    await expect(log.retention()).rejects.toMatchObject({ name: 'VersionError' });
  });

  it('writes one JSON line per entry, oldest first, without internal keys', () => {
    const entries: ActivityEntry[] = [
      { seq: 2, at: '2027-01-02T00:00:00.000Z', day: '2027-01-02', level: 'action', event: 'entry.delete' },
      { seq: 1, at: '2027-01-01T00:00:00.000Z', day: '2027-01-01', level: 'action', event: 'entry.add', detail: { type: 'expense' } },
    ];
    expect(formatLogFile(entries)).toBe('{"at":"2027-01-01T00:00:00.000Z","day":"2027-01-01","level":"action","event":"entry.add","detail":{"type":"expense"}}\n'
      + '{"at":"2027-01-02T00:00:00.000Z","day":"2027-01-02","level":"action","event":"entry.delete"}\n');
  });
});

describe('activity log retention', () => {
  it('counts today as the first kept day, across a month end', () => {
    expect(oldestKeptDay(new Date(2027, 2, 2), 3)).toBe('2027-02-28');
    expect(oldestKeptDay(new Date(2027, 2, 2), 1)).toBe('2027-03-02');
  });

  it('keeps the last three local days by default and drops older days as the date moves on', async () => {
    let now = new Date(2027, 0, 1, 9);
    const log = createActivityLog(crypto.randomUUID(), () => now);
    expect(await log.retention()).toBe(3);
    for (const day of [1, 2, 3, 4]) {
      now = new Date(2027, 0, day, 9);
      log.action('entry.add');
    }
    await log.flush();
    expect((await log.list()).map((entry) => entry.day)).toEqual(['2027-01-04', '2027-01-03', '2027-01-02']);

    now = new Date(2027, 0, 6, 9);
    expect((await log.list()).map((entry) => entry.day)).toEqual(['2027-01-04']);
  });

  it('stops recording and deletes history when turned off, and remembers the choice', async () => {
    const name = crypto.randomUUID();
    const log = createActivityLog(name);
    log.action('entry.add');
    log.failure('entry.add', new PlanInputError('Enter an amount.'));
    await log.flush();
    expect(await log.list()).toHaveLength(2);

    await log.setRetention(0);
    log.action('entry.delete');
    await log.flush();
    expect(await log.list()).toEqual([]);
    expect(await createActivityLog(name).retention()).toBe(0);
    await expect(log.setRetention(7 as never)).rejects.toThrow(RangeError);
  });

  it('honours Off chosen in another tab on the next write', async () => {
    const name = crypto.randomUUID();
    const first = createActivityLog(name);
    const second = createActivityLog(name);
    first.action('entry.add');
    await first.flush();
    await second.setRetention(0);
    first.action('entry.delete');
    await first.flush();
    expect(await first.list()).toEqual([]);
  });

  it('records crashes as errors even when the thrown error looks like a refusal', async () => {
    const log = createActivityLog(crypto.randomUUID());
    log.failure('app.crash', new PlanInputError('Enter an amount.'));
    await log.flush();
    const [entry] = await log.list();
    expect(entry.level).toBe('error');
    expect(entry.error).toEqual({ name: 'PlanInputError' });
  });
});
