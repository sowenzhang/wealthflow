import { describe, expect, it } from 'vitest';
import { expandCalendarSchedule, monthWindow, occurrenceId, shiftMonth } from '../src/domain/calendar';
import { incomeSummary, incomeTimeline, linkedPaycheckDates, nextPaycheck } from '../src/domain/income';
import { deleteAccount, recordPaycheck, revertPaycheck, toggleIncome, upsertIncome } from '../src/domain/changes';
import { cashInput, formatCash, parseCash, sumCash } from '../src/domain/money';
import { planSchema, type Plan } from '../src/domain/plan';
import { parseBackup, serializeBackup } from '../src/storage/backup';
import { syntheticPlan } from './fixtures';

function incomePlan(asOfDate = '2027-07-01'): Plan {
  const plan = syntheticPlan();
  plan.asOfDate = asOfDate;
  plan.paycheckActuals = [];
  plan.accounts.forEach((account) => { account.snapshotDate = asOfDate; });
  plan.incomeSchedules[0] = {
    scheduleId: 'salary', targetAccountId: 'checking', label: 'Synthetic salary', amountCents: 300000,
    recurrence: { type: 'semimonthly', anchorDate: asOfDate, days: [15, 'last-day'], weekendPolicy: 'none' },
    startDate: asOfDate, active: true,
  };
  plan.transferSchedules[0].startDate = asOfDate;
  plan.transferSchedules[0].amountCents = 50000;
  return plan;
}

describe('income calendar and actual overrides', () => {
  it('A: replaces the planned paycheck, not future amounts, and retains two linked transfer dates', () => {
    const plan = incomePlan();
    const window = monthWindow('2027-07');
    expect(incomeSummary(incomeTimeline(plan, window)).totalCents).toBe(600000);
    const changed = recordPaycheck(plan, { scheduleId: 'salary', nominalOccurrenceDate: '2027-07-15', amountCents: 320000 });
    const timeline = incomeTimeline(changed, window);
    expect(timeline).toHaveLength(2);
    expect(incomeSummary(timeline)).toEqual({ totalCents: 620000, actualCents: 320000, plannedCents: 300000 });
    expect(changed.incomeSchedules[0].amountCents).toBe(300000);
    expect(incomeTimeline(changed, monthWindow('2027-08')).map((entry) => entry.amountCents)).toEqual([300000, 300000]);
    expect(linkedPaycheckDates(changed.transferSchedules[0], timeline, window)).toHaveLength(2);
    expect(plan.paycheckActuals).toEqual([]);
  });

  it.each([['2028-02', '2028-02-29'], ['2027-02', '2027-02-28'], ['2100-02', '2100-02-28']])('D: handles last day in %s', (month, lastDate) => {
    const plan = incomePlan(`${month}-01`);
    expect(incomeTimeline(plan, monthWindow(month)).map((entry) => entry.nominalDate)).toEqual([`${month}-15`, lastDate]);
  });

  it('D: monthly 31 clamps without drifting the next month to the 28th', () => {
    const plan = incomePlan('2027-01-01');
    plan.incomeSchedules[0].recurrence = { type: 'monthly', anchorDate: plan.asOfDate, day: 31, weekendPolicy: 'none' };
    expect(incomeTimeline(plan, { startDate: '2027-01-01', endDate: '2027-04-30' }).map((entry) => entry.nominalDate))
      .toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
  });

  it('E: Friday-effective weekend-shifted income and transfer retain nominal Saturday IDs', () => {
    const plan = incomePlan('2027-05-01');
    plan.incomeSchedules[0].recurrence = { type: 'monthly', anchorDate: plan.asOfDate, day: 15, weekendPolicy: 'previous-weekday' };
    const window = monthWindow('2027-05');
    const income = incomeTimeline(plan, window);
    expect(income[0]).toMatchObject({ nominalDate: '2027-05-15', effectiveDate: '2027-05-14', id: occurrenceId('salary', '2027-05-15') });
    expect(linkedPaycheckDates(plan.transferSchedules[0], income, window)[0]).toMatchObject({
      nominalDate: '2027-05-15', effectiveDate: '2027-05-14', id: occurrenceId('allocation', '2027-05-15'),
    });
    const changed = recordPaycheck(plan, { scheduleId: 'salary', nominalOccurrenceDate: '2027-05-15', amountCents: 320000 });
    expect(incomeTimeline(changed, window)).toHaveLength(1);
    expect(incomeTimeline(changed, window)[0].amountCents).toBe(320000);
  });

  it('biweekly is every 14 days, including three-paycheck months and a DST change', () => {
    const plan = incomePlan('2027-03-01');
    plan.incomeSchedules[0].recurrence = { type: 'biweekly', anchorDate: '2027-03-01', weekendPolicy: 'none' };
    expect(incomeTimeline(plan, { startDate: '2027-03-01', endDate: '2027-04-30' }).map((entry) => entry.nominalDate))
      .toEqual(['2027-03-01', '2027-03-15', '2027-03-29', '2027-04-12', '2027-04-26']);
  });

  it('weekly starts at the first anchored occurrence on/after start and respects end inclusively', () => {
    const dates = expandCalendarSchedule({
      scheduleId: 'fixture', active: true, startDate: '2027-01-03', endDate: '2027-01-15',
      recurrence: { type: 'weekly', anchorDate: '2027-01-01', weekendPolicy: 'none' },
    }, monthWindow('2027-01'));
    expect(dates.map((entry) => entry.nominalDate)).toEqual(['2027-01-08', '2027-01-15']);
  });

  it('filters by effective inclusive date, even when nominal date crosses month/start/end boundaries', () => {
    const plan = incomePlan('2027-05-01');
    plan.incomeSchedules[0].endDate = '2027-05-30';
    plan.incomeSchedules[0].recurrence = { type: 'monthly', anchorDate: plan.asOfDate, day: 30, weekendPolicy: 'next-weekday' };
    expect(incomeTimeline(plan, { startDate: '2027-05-31', endDate: '2027-05-31' })[0]).toMatchObject({
      nominalDate: '2027-05-30', effectiveDate: '2027-05-31',
    });
    const next = incomePlan('2027-05-01');
    next.incomeSchedules[0].recurrence = { type: 'monthly', anchorDate: next.asOfDate, day: 1, weekendPolicy: 'previous-weekday' };
    expect(incomeTimeline(next, { startDate: '2027-04-30', endDate: '2027-04-30' })[0].nominalDate).toBe('2027-05-01');
  });

  it('keeps separate nominal events when weekend shifts collide, sorted by schedule ID', () => {
    const plan = incomePlan('2027-05-01');
    plan.incomeSchedules[0].recurrence = { type: 'semimonthly', anchorDate: plan.asOfDate, days: [14, 15], weekendPolicy: 'previous-weekday' };
    plan.incomeSchedules.push({ ...plan.incomeSchedules[0], scheduleId: 'aaa' });
    const dates = incomeTimeline(plan, monthWindow('2027-05'));
    expect(dates).toHaveLength(4);
    expect(new Set(dates.map((entry) => entry.id)).size).toBe(4);
    expect(dates.map((entry) => entry.scheduleId)).toEqual(['aaa', 'aaa', 'salary', 'salary']);
    expect(dates.every((entry) => entry.effectiveDate === '2027-05-14')).toBe(true);
  });

  it('includes a moved actual in the new window and excludes its planned duplicate in the old window', () => {
    const plan = recordPaycheck(incomePlan(), {
      scheduleId: 'salary', nominalOccurrenceDate: '2027-07-15', amountCents: 320000, actualDepositDate: '2027-08-02',
    });
    expect(incomeSummary(incomeTimeline(plan, monthWindow('2027-07'))).totalCents).toBe(300000);
    expect(incomeTimeline(plan, { startDate: '2027-08-02', endDate: '2027-08-02' })[0]).toMatchObject({
      nominalDate: '2027-07-15', effectiveDate: '2027-08-02', amountCents: 320000, source: 'actual',
    });
  });

  it('updates an existing override, accepts zero actual, reverts it, and retains recorded income when paused', () => {
    const plan = recordPaycheck(incomePlan(), { scheduleId: 'salary', nominalOccurrenceDate: '2027-07-15', amountCents: 0 });
    const edited = recordPaycheck(plan, { ...plan.paycheckActuals[0], amountCents: 310000 });
    expect(edited.paycheckActuals).toHaveLength(1);
    const paused = toggleIncome(edited, 'salary');
    expect(incomeTimeline(paused, monthWindow('2027-07'))).toHaveLength(1);
    expect(incomeTimeline(paused, monthWindow('2027-07'))[0].source).toBe('actual');
    expect(incomeTimeline(revertPaycheck(paused, 'salary', '2027-07-15'), monthWindow('2027-07'))).toEqual([]);
    expect(incomeSummary(incomeTimeline(revertPaycheck(edited, 'salary', '2027-07-15'), monthWindow('2027-07'))).totalCents).toBe(600000);
  });

  it('blocks orphaning actuals or retargeting recorded income and deleting referenced accounts', () => {
    const plan = recordPaycheck(incomePlan(), { scheduleId: 'salary', nominalOccurrenceDate: '2027-07-15', amountCents: 320000 });
    expect(() => upsertIncome(plan, { ...plan.incomeSchedules[0], startDate: '2027-07-16' })).toThrow('Revert');
    expect(() => upsertIncome(plan, { ...plan.incomeSchedules[0], targetAccountId: 'brokerage' })).toThrow('receiving account');
    expect(() => deleteAccount(plan, 'checking')).toThrow('used by a schedule');
  });

  it('rejects ambiguous semi-monthly pairs and arbitrary nominal overrides, including malformed dates, without throwing out of safeParse', () => {
    const plan = incomePlan();
    plan.incomeSchedules[0].recurrence = { type: 'semimonthly', anchorDate: plan.asOfDate, days: [28, 'last-day'], weekendPolicy: 'none' };
    expect(planSchema.safeParse(plan).success).toBe(false);
    expect(() => recordPaycheck(incomePlan(), { scheduleId: 'salary', nominalOccurrenceDate: '2027-07-16', amountCents: 100 })).toThrow('nominal');
    const malformed = { ...incomePlan(), paycheckActuals: [{ scheduleId: 'salary', nominalOccurrenceDate: '2027-02-30', amountCents: 100 }] };
    expect(planSchema.safeParse(malformed).success).toBe(false);
  });

  it('one-time schedules, empty income and next unrecorded paycheck have deterministic results', () => {
    const plan = incomePlan();
    plan.incomeSchedules[0].recurrence = { type: 'once', anchorDate: '2027-07-15', weekendPolicy: 'none' };
    expect(incomeTimeline(plan, monthWindow('2027-07'))).toHaveLength(1);
    expect(nextPaycheck(plan, '2027-07-01')?.nominalDate).toBe('2027-07-15');
    const recorded = recordPaycheck(plan, { scheduleId: 'salary', nominalOccurrenceDate: '2027-07-15', amountCents: 320000 });
    expect(nextPaycheck(recorded, '2027-07-01')).toBeUndefined();
    plan.incomeSchedules = [];
    plan.transferSchedules = [];
    expect(incomeSummary(incomeTimeline(plan, monthWindow('2027-07'))).totalCents).toBe(0);
    expect(monthWindow('2028-02').endDate).toBe('2028-02-29');
    expect(shiftMonth('2027-12', 1)).toBe('2028-01');
  });

  it('recreates identical timeline outputs from income-1 and compatible scaffold-1 backups', () => {
    const plan = recordPaycheck(incomePlan(), { scheduleId: 'salary', nominalOccurrenceDate: '2027-07-15', amountCents: 320000 });
    const text = serializeBackup(plan, '2027-07-01T00:00:00.000Z');
    const legacy = text.replace('"forecast-1"', '"scaffold-1"');
    const incomeVersion = text.replace('"forecast-1"', '"income-1"');
    for (const restored of [parseBackup(text), parseBackup(legacy), parseBackup(incomeVersion)]) {
      expect(incomeTimeline(restored, monthWindow('2027-07'))).toEqual(incomeTimeline(plan, monthWindow('2027-07')));
    }
  });
});

describe('exact cash entry, totals and display', () => {
  it('never uses floating point to convert user amounts into postings', () => {
    expect(parseCash(' 0.29 ')).toBe(29);
    expect(parseCash('3000.2')).toBe(300020);
    expect(parseCash('90071992547409.91')).toBe(Number.MAX_SAFE_INTEGER);
    expect(cashInput(Number.MAX_SAFE_INTEGER)).toBe('90071992547409.91');
    expect(formatCash(Number.MAX_SAFE_INTEGER)).toContain('.91');
    expect(sumCash([10, 20, 1])).toBe(31);
  });

  it.each(['-1', '1.001', '1,000', '$50', '', 'NaN', '1e3', '90071992547409.92'])('rejects invalid cash %s', (value) => {
    expect(() => parseCash(value)).toThrow();
  });

  it('fails explicitly instead of losing a cent on total overflow', () => {
    expect(() => sumCash([Number.MAX_SAFE_INTEGER, 1])).toThrow('limit');
  });
});
