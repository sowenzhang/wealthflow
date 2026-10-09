import { expandCalendarSchedule, occurrenceId, sortOccurrences, validateWindow, weekendDate, monthWindow, shiftMonth, type CalendarOccurrence, type DateWindow } from './calendar';
import { planSchema, type Plan } from './plan';
import { sumCash } from './money';

export type IncomeOccurrence = CalendarOccurrence & {
  accountId: string;
  label: string;
  plannedCents: number;
  amountCents: number;
  source: 'planned' | 'actual';
};

export function incomeTimeline(plan: Plan, window: DateWindow): IncomeOccurrence[] {
  const validated = planSchema.parse(plan);
  validateWindow(window);
  const result: IncomeOccurrence[] = [];
  const actuals = new Map(validated.paycheckActuals.map((actual) =>
    [occurrenceId(actual.scheduleId, actual.nominalOccurrenceDate), actual]));
  for (const schedule of validated.incomeSchedules) {
    if (schedule.recurrence.type === 'per-paycheck') throw new Error('Income cannot be linked to another paycheck.');
    const dates = expandCalendarSchedule({ ...schedule, recurrence: schedule.recurrence }, window);
    for (const occurrence of dates) {
      if (!actuals.has(occurrence.id)) {
        result.push({
          ...occurrence, accountId: schedule.targetAccountId, label: schedule.label ?? 'Income',
          plannedCents: schedule.amountCents, amountCents: schedule.amountCents, source: 'planned',
        });
      }
    }
    for (const actual of validated.paycheckActuals.filter((entry) => entry.scheduleId === schedule.scheduleId)) {
      const nominalDate = actual.nominalOccurrenceDate;
      const effectiveDate = actual.actualDepositDate ?? weekendDate(nominalDate, schedule.recurrence.weekendPolicy);
      if (effectiveDate >= window.startDate && effectiveDate <= window.endDate) {
        result.push({
          id: occurrenceId(schedule.scheduleId, nominalDate), scheduleId: schedule.scheduleId,
          nominalDate, effectiveDate, accountId: schedule.targetAccountId,
          label: schedule.label ?? 'Income', plannedCents: schedule.amountCents,
          amountCents: actual.amountCents, source: 'actual',
        });
      }
    }
  }
  return sortOccurrences(result);
}

export function incomeSummary(occurrences: IncomeOccurrence[]) {
  return {
    totalCents: sumCash(occurrences.map((entry) => entry.amountCents)),
    actualCents: sumCash(occurrences.filter((entry) => entry.source === 'actual').map((entry) => entry.amountCents)),
    plannedCents: sumCash(occurrences.filter((entry) => entry.source === 'planned').map((entry) => entry.amountCents)),
  };
}

export function nextPaycheck(plan: Plan, fromDate: string): IncomeOccurrence | undefined {
  const finalMonth = fromDate.startsWith('9999-') ? '9999-12' : shiftMonth(fromDate.slice(0, 7), 12);
  return incomeTimeline(plan, { startDate: fromDate, endDate: monthWindow(finalMonth).endDate })
    .find((entry) => entry.source === 'planned');
}

export function linkedPaycheckDates(
  schedule: Plan['transferSchedules'][number],
  income: IncomeOccurrence[],
  window: DateWindow,
): CalendarOccurrence[] {
  validateWindow(window);
  if (schedule.recurrence.type !== 'per-paycheck') throw new Error('A linked transfer must use a per-paycheck recurrence.');
  if (!schedule.active) return [];
  const linkedId = schedule.recurrence.incomeScheduleId;
  return income.filter((entry) =>
    entry.scheduleId === linkedId && entry.nominalDate >= schedule.startDate &&
    (!schedule.endDate || entry.nominalDate <= schedule.endDate) &&
    entry.effectiveDate >= window.startDate && entry.effectiveDate <= window.endDate)
    .map((entry) => ({
      id: occurrenceId(schedule.scheduleId, entry.nominalDate), scheduleId: schedule.scheduleId,
      nominalDate: entry.nominalDate, effectiveDate: entry.effectiveDate,
    }));
}
