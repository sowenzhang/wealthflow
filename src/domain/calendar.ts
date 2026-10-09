import { z } from 'zod';
import type { Recurrence } from './plan';

export type CalendarRecurrence = Exclude<Recurrence, { type: 'per-paycheck' }>;
export type DateWindow = { startDate: string; endDate: string };
export type CalendarOccurrence = { id: string; scheduleId: string; nominalDate: string; effectiveDate: string };
export type CalendarSchedule = {
  scheduleId: string;
  recurrence: CalendarRecurrence;
  startDate: string;
  endDate?: string;
  active: boolean;
};

export function daysInMonth(year: number, month: number): number {
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

export const calendarDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const [year, month, day] = value.split('-').map(Number);
  return year >= 1 && year <= 9999 && month >= 1 && month <= 12 &&
    day >= 1 && day <= daysInMonth(year, month);
}, 'Use a real calendar date.');

const DAY_MS = 86_400_000;

function ordinalUnchecked(value: string): number {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getTime() / DAY_MS;
}

const MIN_DAY = ordinalUnchecked('0001-01-01');
const MAX_DAY = ordinalUnchecked('9999-12-31');

export function dateOrdinal(value: string): number {
  return ordinalUnchecked(calendarDateSchema.parse(value));
}

function ordinalDate(day: number): string {
  if (!Number.isInteger(day) || day < MIN_DAY || day > MAX_DAY) {
    throw new Error('Calendar date is outside the supported years 0001-9999.');
  }
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

export function addDays(value: string, count: number): string {
  return ordinalDate(dateOrdinal(value) + count);
}

export function monthWindow(month: string): DateWindow {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('Choose a valid calendar month.');
  const first = calendarDateSchema.parse(`${month}-01`);
  const [year, number] = first.split('-').map(Number);
  return { startDate: first, endDate: `${month}-${daysInMonth(year, number)}` };
}

export function shiftMonth(month: string, offset: number): string {
  monthWindow(month);
  if (!Number.isInteger(offset)) throw new Error('Month offset must be an integer.');
  const [year, number] = month.split('-').map(Number);
  const index = (year - 1) * 12 + number - 1 + offset;
  if (index < 0 || index >= 9999 * 12) throw new Error('Month is outside the supported calendar.');
  return `${String(Math.floor(index / 12) + 1).padStart(4, '0')}-${String(index % 12 + 1).padStart(2, '0')}`;
}

export function forecastEnd(startDate: string, months: number): string {
  calendarDateSchema.parse(startDate);
  const month = shiftMonth(startDate.slice(0, 7), months);
  const day = Math.min(Number(startDate.slice(8)), Number(monthWindow(month).endDate.slice(8)));
  return addDays(`${month}-${String(day).padStart(2, '0')}`, -1);
}

export function compareText(first: string, second: string): number {
  return first < second ? -1 : first > second ? 1 : 0;
}

export function occurrenceId(scheduleId: string, nominalDate: string): string {
  return JSON.stringify([scheduleId, nominalDate]);
}

export function weekendDate(nominalDate: string, policy: CalendarRecurrence['weekendPolicy']): string {
  const day = dateOrdinal(nominalDate);
  const weekday = ((day + 4) % 7 + 7) % 7;
  if (policy === 'none' || (weekday !== 0 && weekday !== 6)) return nominalDate;
  return ordinalDate(day + (policy === 'previous-weekday' ? (weekday === 6 ? -1 : -2) : (weekday === 6 ? 2 : 1)));
}

export function isNominalOccurrence(schedule: Omit<CalendarSchedule, 'scheduleId' | 'active'>, nominalDate: string): boolean {
  calendarDateSchema.parse(nominalDate);
  const { recurrence, startDate, endDate } = schedule;
  if (nominalDate < startDate || nominalDate < recurrence.anchorDate || (endDate && nominalDate > endDate)) return false;
  if (recurrence.type === 'once') return nominalDate === recurrence.anchorDate;
  if (recurrence.type === 'weekly' || recurrence.type === 'biweekly') {
    return (dateOrdinal(nominalDate) - dateOrdinal(recurrence.anchorDate)) % (recurrence.type === 'weekly' ? 7 : 14) === 0;
  }
  const [year, month, day] = nominalDate.split('-').map(Number);
  const last = daysInMonth(year, month);
  const matches = (choice: number | 'last-day') => day === (choice === 'last-day' ? last : Math.min(choice, last));
  return recurrence.type === 'monthly' ? matches(recurrence.day) : recurrence.days.some(matches);
}

export function validateWindow(window: DateWindow): void {
  const length = dateOrdinal(window.endDate) - dateOrdinal(window.startDate);
  if (length < 0 || length > 366 * 5) throw new Error('Choose an inclusive date range of no more than five years.');
}

export function sortOccurrences<T extends CalendarOccurrence>(occurrences: T[]): T[] {
  return occurrences.sort((first, second) =>
    compareText(first.effectiveDate, second.effectiveDate) ||
    compareText(first.scheduleId, second.scheduleId) ||
    compareText(first.nominalDate, second.nominalDate));
}

export function expandCalendarSchedule(schedule: CalendarSchedule, window: DateWindow): CalendarOccurrence[] {
  validateWindow(window);
  if (!schedule.active) return [];
  const { recurrence } = schedule;
  const lower = Math.max(MIN_DAY, dateOrdinal(window.startDate) - 2, dateOrdinal(schedule.startDate), dateOrdinal(recurrence.anchorDate));
  const upper = Math.min(MAX_DAY, dateOrdinal(window.endDate) + 2, schedule.endDate ? dateOrdinal(schedule.endDate) : MAX_DAY);
  if (upper < lower) return [];
  const candidates: string[] = [];
  if (recurrence.type === 'once') {
    const day = dateOrdinal(recurrence.anchorDate);
    if (day >= lower && day <= upper) candidates.push(recurrence.anchorDate);
  } else if (recurrence.type === 'weekly' || recurrence.type === 'biweekly') {
    const interval = recurrence.type === 'weekly' ? 7 : 14;
    const anchor = dateOrdinal(recurrence.anchorDate);
    const first = anchor + Math.ceil((lower - anchor) / interval) * interval;
    for (let day = first; day <= upper; day += interval) candidates.push(ordinalDate(day));
  } else {
    const firstMonth = ordinalDate(lower).slice(0, 7);
    const lastMonth = ordinalDate(upper).slice(0, 7);
    for (let month = firstMonth; month <= lastMonth;) {
      const [year, number] = month.split('-').map(Number);
      const last = daysInMonth(year, number);
      const choices = recurrence.type === 'monthly' ? [recurrence.day] : recurrence.days;
      for (const choice of choices) {
        const nominalDate = `${month}-${String(choice === 'last-day' ? last : Math.min(choice, last)).padStart(2, '0')}`;
        const day = ordinalUnchecked(nominalDate);
        if (day >= lower && day <= upper) candidates.push(nominalDate);
      }
      if (month === lastMonth) break;
      month = shiftMonth(month, 1);
    }
  }
  const seen = new Set<string>();
  const result: CalendarOccurrence[] = [];
  for (const nominalDate of candidates) {
    if (seen.has(nominalDate)) throw new Error('Semi-monthly dates must remain distinct in every month.');
    seen.add(nominalDate);
    const effectiveDate = weekendDate(nominalDate, recurrence.weekendPolicy);
    if (effectiveDate >= window.startDate && effectiveDate <= window.endDate) {
      result.push({ id: occurrenceId(schedule.scheduleId, nominalDate), scheduleId: schedule.scheduleId, nominalDate, effectiveDate });
    }
  }
  return sortOccurrences(result);
}
