import type { Plan, Recurrence } from '../domain/plan';
import { PlanInputError } from '../domain/money';
import { StorageError } from '../storage/repository';

export type SavePlan = (next: Plan, message: string) => Promise<void>;
export const projectionHorizons = [3, 6, 12, 36, 60] as const;
export function horizonLabel(months: Plan['settings']['projectionMonths']) {
  return months < 12 ? `${months} months` : `${months / 12} year${months > 12 ? 's' : ''}`;
}
export type Timing = { recurrence: Recurrence; startDate: string; endDate?: string };
export function defaultTiming(date: string): Timing {
  return { startDate: date, recurrence: { type: 'monthly', anchorDate: date, day: 1, weekendPolicy: 'none' } };
}

export function saveError(cause: unknown): string {
  return cause instanceof PlanInputError || cause instanceof StorageError
    ? cause.message
    : 'Could not save changes. Your last saved plan is unchanged. Check browser storage and try again.';
}

export function formatDate(date: string): string {
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${date}T12:00:00Z`));
}

export function dayChoice(value: string): number | 'last-day' {
  if (value === 'last-day') return value;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1 || number > 31) throw new PlanInputError('Choose a day from 1 to 31 or the last day.');
  return number;
}

export function parsePercentage(text: string): number {
  if (!/^-?\d+(\.\d+)?$/.test(text.trim())) throw new PlanInputError('Enter a percentage as a number without a percent sign.');
  const value = Number(text);
  if (!Number.isFinite(value)) throw new PlanInputError('Enter a finite percentage.');
  return value;
}

export function describeRecurrence(recurrence: Recurrence): string {
  const day = (value: number | 'last-day') => value === 'last-day' ? 'last day' : `day ${value}`;
  switch (recurrence.type) {
    case 'once': return `Once on ${formatDate(recurrence.anchorDate)}`;
    case 'weekly': return `Weekly from ${formatDate(recurrence.anchorDate)}`;
    case 'biweekly': return `Every 14 days from ${formatDate(recurrence.anchorDate)}`;
    case 'monthly': return `Monthly on ${day(recurrence.day)}`;
    case 'semimonthly': return `Twice monthly: ${recurrence.days.map(day).join(' and ')}`;
    case 'per-paycheck': return 'Every linked paycheck';
  }
}
