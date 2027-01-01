import { z } from 'zod';
import { compareText, dateOrdinal, expandCalendarSchedule, monthWindow } from './calendar';
import { calculateMonthTotals, parseOccurrenceLink, type LedgerDataset, type LedgerExpectation, type LedgerTransaction } from './ledger';
import { cashInput, checkedCash, parseCash } from './money';

export const outlookKey = (month: string) => `outlook:${month}`;

const cashAmount = z.string().regex(/^(0|[1-9]\d*)\.\d{2}$/);
const outlookSettingsSchema = z.strictObject({
  incomeConfirmed: z.boolean(),
  billsConfirmed: z.boolean(),
  allowance: z.strictObject({ mode: z.enum(['remaining', 'target']), amount: cashAmount }).optional(),
});

/**
 * Per-month Outlook inputs. `remaining` is what the user still expects to spend outside scheduled bills;
 * `target` is a monthly variable target from which eligible posted spending is subtracted.
 */
export type OutlookSettings = z.infer<typeof outlookSettingsSchema>;
export type OutlookAllowanceMode = NonNullable<OutlookSettings['allowance']>['mode'];
export const emptyOutlookSettings: OutlookSettings = { incomeConfirmed: false, billsConfirmed: false };

export function readOutlookSettings(dataset: LedgerDataset, month: string): OutlookSettings {
  const saved = dataset.preferences.find((preference) => preference.key === outlookKey(month));
  if (!saved) return emptyOutlookSettings;
  try {
    const parsed = outlookSettingsSchema.safeParse(JSON.parse(saved.value));
    return parsed.success ? parsed.data : emptyOutlookSettings;
  } catch { return emptyOutlookSettings; }
}

export function encodeOutlookSettings(settings: OutlookSettings): string {
  return JSON.stringify(outlookSettingsSchema.parse(settings));
}

/** Normalizes a nonnegative allowance; an explicit zero is a valid, confirmed answer. */
export function normalizeAllowance(input: string): string {
  let cents: number;
  try { cents = parseCash(input); }
  catch { throw new Error('Enter everyday spending as a USD amount with at most two decimal places. Use 0 for none.'); }
  return cashInput(cents);
}

export type OccurrenceState = 'expected' | 'overdue' | 'matched' | 'skipped';

export interface OutlookOccurrence {
  id: string;
  expectation: LedgerExpectation;
  nominalDate: string;
  effectiveDate: string;
  amountCents: number;
  state: OccurrenceState;
  transaction?: LedgerTransaction;
}

function linkedTransactions(dataset: LedgerDataset): Map<string, LedgerTransaction> {
  const links = new Map<string, LedgerTransaction>();
  for (const transaction of dataset.transactions) {
    if (transaction.occurrenceId !== undefined) links.set(transaction.occurrenceId, transaction);
  }
  return links;
}

/** Expected occurrences whose (weekend-adjusted) date falls in the month, with their current state. */
export function monthOccurrences(dataset: LedgerDataset, month: string, today: string): OutlookOccurrence[] {
  const window = monthWindow(month);
  const links = linkedTransactions(dataset);
  const occurrences: OutlookOccurrence[] = [];
  for (const expectation of dataset.expectations ?? []) {
    const expanded = expandCalendarSchedule({
      scheduleId: expectation.id,
      recurrence: expectation.recurrence,
      startDate: expectation.recurrence.anchorDate,
      ...(expectation.endDate ? { endDate: expectation.endDate } : {}),
      active: true,
    }, window);
    for (const occurrence of expanded) {
      const transaction = links.get(occurrence.id);
      const state: OccurrenceState = transaction ? 'matched'
        : expectation.skippedDates.includes(occurrence.nominalDate) ? 'skipped'
          : occurrence.effectiveDate < today ? 'overdue' : 'expected';
      occurrences.push({
        id: occurrence.id,
        expectation,
        nominalDate: occurrence.nominalDate,
        effectiveDate: occurrence.effectiveDate,
        amountCents: parseCash(expectation.amount),
        state,
        ...(transaction ? { transaction } : {}),
      });
    }
  }
  return occurrences.sort((first, second) => compareText(first.effectiveDate, second.effectiveDate) ||
    compareText(first.expectation.name, second.expectation.name) || compareText(first.id, second.id));
}

export type OutlookInput = 'income' | 'bills' | 'allowance';

export interface MonthOutlook {
  month: string;
  incomeCents: number;
  netExpenseCents: number;
  recordedNetCents: number;
  occurrences: OutlookOccurrence[];
  outstandingIncomeCents: number;
  outstandingExpenseCents: number;
  /** Posted spending that counts against a monthly variable target: expenses not linked to an expected bill, less their refunds. */
  variableSpendingCents: number;
  /** The amount subtracted for remaining variable spending, or undefined when no allowance is entered. */
  allowanceCents?: number;
  settings: OutlookSettings;
  projectedNetCents: number;
  missing: OutlookInput[];
  complete: boolean;
  hasInputs: boolean;
  overdueCount: number;
}

/**
 * Projected month = recorded net + outstanding expected income − outstanding expected expenses − remaining variable allowance.
 * Matched and skipped occurrences are never counted; a matched actual counts once, in its own posted month.
 * Planning reserves and transfers are deliberately outside this calculation.
 */
export function monthOutlook(dataset: LedgerDataset, month: string, today: string): MonthOutlook {
  const totals = calculateMonthTotals(dataset, month);
  const occurrences = monthOccurrences(dataset, month, today);
  let outstandingIncome = 0n;
  let outstandingExpenses = 0n;
  for (const occurrence of occurrences) {
    if (occurrence.state !== 'expected' && occurrence.state !== 'overdue') continue;
    if (occurrence.expectation.type === 'income') outstandingIncome += BigInt(occurrence.amountCents);
    else outstandingExpenses += BigInt(occurrence.amountCents);
  }

  const expectationTypes = new Map((dataset.expectations ?? []).map((expectation) => [expectation.id, expectation.type]));
  const isLinkedBill = (transaction: LedgerTransaction | undefined) => {
    const link = transaction?.occurrenceId === undefined ? undefined : parseOccurrenceLink(transaction.occurrenceId);
    return link !== undefined && expectationTypes.get(link.expectationId) === 'expense';
  };
  const byId = new Map(dataset.transactions.map((transaction) => [transaction.id, transaction]));
  let variable = 0n;
  for (const transaction of dataset.transactions) {
    if (!transaction.localDate.startsWith(`${month}-`)) continue;
    if (transaction.type === 'expense' && !isLinkedBill(transaction)) variable += BigInt(parseCash(transaction.amount));
    if (transaction.type === 'refund' && !isLinkedBill(transaction.originalExpenseId ? byId.get(transaction.originalExpenseId) : undefined)) {
      variable -= BigInt(parseCash(transaction.amount));
    }
  }

  const settings = readOutlookSettings(dataset, month);
  let allowance: bigint | undefined;
  if (settings.allowance) {
    const entered = BigInt(parseCash(settings.allowance.amount));
    allowance = settings.allowance.mode === 'remaining' ? entered : entered > variable ? entered - variable : 0n;
  }
  const missing: OutlookInput[] = [];
  if (!settings.incomeConfirmed) missing.push('income');
  if (!settings.billsConfirmed) missing.push('bills');
  if (allowance === undefined) missing.push('allowance');

  return {
    month,
    incomeCents: totals.incomeCents,
    netExpenseCents: totals.netExpenseCents,
    recordedNetCents: totals.recordedNetCents,
    occurrences,
    outstandingIncomeCents: checkedCash(outstandingIncome),
    outstandingExpenseCents: checkedCash(outstandingExpenses),
    variableSpendingCents: checkedCash(variable),
    ...(allowance === undefined ? {} : { allowanceCents: checkedCash(allowance) }),
    settings,
    projectedNetCents: checkedCash(BigInt(totals.recordedNetCents) + outstandingIncome - outstandingExpenses - (allowance ?? 0n)),
    missing,
    complete: missing.length === 0,
    hasInputs: occurrences.length > 0 || settings.allowance !== undefined || settings.incomeConfirmed || settings.billsConfirmed,
    overdueCount: occurrences.filter((occurrence) => occurrence.state === 'overdue').length,
  };
}

export interface YearProjection { month: string; recordedNetCents: number; projectedNetCents: number; complete: boolean; hasInputs: boolean }

export function yearProjection(dataset: LedgerDataset, year: string, today: string): YearProjection[] {
  if (!/^\d{4}$/.test(year)) throw new Error('Choose a valid year.');
  return Array.from({ length: 12 }, (_, index) => {
    const outlook = monthOutlook(dataset, `${year}-${String(index + 1).padStart(2, '0')}`, today);
    return {
      month: outlook.month,
      recordedNetCents: outlook.recordedNetCents,
      projectedNetCents: outlook.projectedNetCents,
      complete: outlook.complete,
      hasInputs: outlook.hasInputs,
    };
  });
}

/** Unlinked entries of the same type within 45 days of the nominal date, nearest first; every candidate is offered. */
export function matchCandidates(dataset: LedgerDataset, occurrence: Pick<OutlookOccurrence, 'expectation' | 'nominalDate'>): LedgerTransaction[] {
  const nominal = dateOrdinal(occurrence.nominalDate);
  return dataset.transactions
    .filter((transaction) => transaction.type === occurrence.expectation.type && transaction.occurrenceId === undefined &&
      Math.abs(dateOrdinal(transaction.localDate) - nominal) <= 45)
    .sort((first, second) => Math.abs(dateOrdinal(first.localDate) - nominal) - Math.abs(dateOrdinal(second.localDate) - nominal) ||
      compareText(first.localDate, second.localDate) || compareText(first.id, second.id));
}
