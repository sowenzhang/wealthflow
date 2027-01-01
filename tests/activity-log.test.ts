import { describe, expect, it } from 'vitest';
import { PlanInputError } from '../src/domain/money';
import {
  amountSign, createActivityLog, describeFailure, formatLogFile, oldestKeptDay, redact, type ActivityEntry,
} from '../src/storage/activityLog';

describe('activity log privacy', () => {
  it('keeps only the sign of amounts, hides typed names and quoted text, and keeps the reason readable', () => {
    const text = redact('Could not save "Synthetic lunch" in Synthetic groceries: $18.50 and -$2.00 exceed −$1,234.56; 3 parts, 12.5 left',
      ['Synthetic groceries', 'x']);
    expect(text).toBe('Could not save “…” in [name]: [positive number] and [negative number] exceed [negative number]; 3 parts, [positive number] left');
    expect(text).not.toMatch(/18|1,234|Synthetic/);
  });

  it('reports the sign of a typed amount without the amount', () => {
    expect(amountSign('18.50')).toBe('positive');
    expect(amountSign('(4.00)')).toBe('negative');
    expect(amountSign('−$3')).toBe('negative');
    expect(amountSign(0)).toBe('zero');
    expect(amountSign('12+')).toBe('not a number');
    expect(amountSign('')).toBe('not a number');
  });

  it('treats refusals as warnings and unexpected failures as errors with a redacted stack', () => {
    expect(describeFailure(new PlanInputError('Enter an amount above $0.00.'))).toEqual({
      level: 'warning', error: { name: 'PlanInputError', message: 'Enter an amount above [positive number].' },
    });
    const crash = new TypeError('Cannot read Synthetic fund');
    crash.stack = 'TypeError: Cannot read Synthetic fund\n    at save (app.js:10:4)';
    const failure = describeFailure(crash, ['Synthetic fund']);
    expect(failure.level).toBe('error');
    expect(failure.error).toEqual({ name: 'TypeError', message: 'Cannot read [name]', stack: 'TypeError: Cannot read [name]\n    at save (app.js:10:4)' });
    expect(describeFailure({ amount: 5 })).toEqual({ level: 'error', error: { name: 'object', message: 'A non-error value was thrown.' } });
  });

  it('hides names in any letter case and dates, and never throws while describing a failure', () => {
    expect(redact('SYNTHETIC FUND starts 2027-03-01 in 2027-03', ['Synthetic fund'])).toBe('[name] starts [date] in [month]');
    const hostile = new Error('x');
    Object.defineProperty(hostile, 'message', { get() { throw new Error('boom'); } });
    expect(() => describeFailure(hostile)).not.toThrow();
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
      log.action('entry.add', { day });
    }
    await log.flush();
    expect((await log.list()).map((entry) => entry.detail?.day)).toEqual([4, 3, 2]);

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
    await expect(log.setRetention(5 as never)).rejects.toThrow(RangeError);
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

  it('records crashes as errors with a stack even when the thrown error looks like a refusal', async () => {
    const log = createActivityLog(crypto.randomUUID());
    log.failure('app.crash', new PlanInputError('Enter an amount.'));
    await log.flush();
    const [entry] = await log.list();
    expect(entry.level).toBe('error');
    expect(entry.error?.stack).toBeTruthy();
  });
});
