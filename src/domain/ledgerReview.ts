import { checkedCash, parseCash } from './money';
import type { LedgerCategory, LedgerDataset, LedgerTag, LedgerTransaction } from './ledger';

const MAX_CALCULATOR_TERMS = 20;

/**
 * Bounded calculator input: positive decimal amounts joined by "+". No other operators,
 * grouping or evaluation is supported, so typed text can never execute as code.
 */
export function parseAmountExpression(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) throw new Error('Enter an amount.');
  const terms = trimmed.split('+').map((term) => term.trim());
  if (terms.length > MAX_CALCULATOR_TERMS) throw new Error(`Add at most ${MAX_CALCULATOR_TERMS} amounts at once.`);
  let total = 0n;
  for (const term of terms) {
    if (!/^\d+(\.\d{1,2})?$/.test(term)) {
      throw new Error('Use positive amounts joined by +, with at most two decimal places, for example 12.50+8.75.');
    }
    total += BigInt(parseCash(term));
  }
  const cents = checkedCash(total);
  if (cents <= 0) throw new Error('Amount must be greater than zero.');
  const exact = BigInt(cents);
  return `${exact / 100n}.${String(exact % 100n).padStart(2, '0')}`;
}

export function isAmountExpression(input: string) {
  return input.includes('+');
}

export interface LedgerFilter {
  /** Local-date prefix: YYYY, YYYY-MM or YYYY-MM-DD. Omit for all dates. */
  period?: string;
  categoryId?: string;
  tagIds?: string[];
  tagMode?: 'any' | 'all';
  excludeTagIds?: string[];
}

export interface LedgerSummary {
  incomeCents: number;
  netExpenseCents: number;
  recordedNetCents: number;
  transactionCount: number;
}

function inPeriod(transaction: LedgerTransaction, period?: string) {
  if (!period) return true;
  return transaction.localDate === period || transaction.localDate.startsWith(`${period}-`);
}

/** Every transaction appears at most once, however many selected tags it carries. */
export function filterTransactions(transactions: readonly LedgerTransaction[], filter: LedgerFilter) {
  const included = filter.tagIds ?? [];
  const excluded = filter.excludeTagIds ?? [];
  return transactions.filter((transaction) => {
    if (!inPeriod(transaction, filter.period)) return false;
    if (filter.categoryId !== undefined && transaction.categoryId !== filter.categoryId) return false;
    if (excluded.some((id) => transaction.tagIds.includes(id))) return false;
    if (included.length === 0) return true;
    return filter.tagMode === 'all'
      ? included.every((id) => transaction.tagIds.includes(id))
      : included.some((id) => transaction.tagIds.includes(id));
  });
}

/** Income minus expenses after refunds; transfers are excluded. */
export function summarizeTransactions(transactions: readonly LedgerTransaction[]): LedgerSummary {
  let income = 0n;
  let expenses = 0n;
  const seen = new Set<string>();
  for (const transaction of transactions) {
    if (seen.has(transaction.id)) continue;
    seen.add(transaction.id);
    const cents = BigInt(parseCash(transaction.amount));
    if (transaction.type === 'income') income += cents;
    else if (transaction.type === 'expense') expenses += cents;
    else if (transaction.type === 'refund') expenses -= cents;
  }
  return {
    incomeCents: checkedCash(income),
    netExpenseCents: checkedCash(expenses),
    recordedNetCents: checkedCash(income - expenses),
    transactionCount: seen.size,
  };
}

export interface CategoryTotal {
  category: LedgerCategory;
  netExpenseCents: number;
  transactionCount: number;
}

/** Expense categories ranked by net expense (expenses less refunds), largest first. Refund-only categories rank last as negatives. */
export function rankExpenseCategories(transactions: readonly LedgerTransaction[], categories: readonly LedgerCategory[]): CategoryTotal[] {
  const totals = new Map<string, { cents: bigint; count: number }>();
  for (const transaction of transactions) {
    if ((transaction.type !== 'expense' && transaction.type !== 'refund') || !transaction.categoryId) continue;
    const current = totals.get(transaction.categoryId) ?? { cents: 0n, count: 0 };
    const cents = BigInt(parseCash(transaction.amount));
    current.cents += transaction.type === 'expense' ? cents : -cents;
    current.count += 1;
    totals.set(transaction.categoryId, current);
  }
  return categories
    .filter((category) => category.kind === 'expense' && totals.has(category.id))
    .map((category) => ({
      category,
      netExpenseCents: checkedCash(totals.get(category.id)!.cents),
      transactionCount: totals.get(category.id)!.count,
    }))
    .sort((first, second) => second.netExpenseCents - first.netExpenseCents ||
      first.category.displayOrder - second.category.displayOrder);
}

export function daysInMonth(month: string) {
  const [year, value] = month.split('-').map(Number);
  return new Date(Date.UTC(year, value, 0)).getUTCDate();
}

export interface DayTotal extends LedgerSummary { date: string }

export function dailyTotals(transactions: readonly LedgerTransaction[], month: string): DayTotal[] {
  return Array.from({ length: daysInMonth(month) }, (_, index) => {
    const date = `${month}-${String(index + 1).padStart(2, '0')}`;
    return { date, ...summarizeTransactions(transactions.filter((transaction) => transaction.localDate === date)) };
  });
}

export interface DayCategoryMatrix {
  categories: LedgerCategory[];
  rows: { date: string; cells: Map<string, number>; netExpenseCents: number }[];
}

/** Days with expense or refund activity as rows, active expense categories as columns. */
export function dayCategoryMatrix(transactions: readonly LedgerTransaction[], categories: readonly LedgerCategory[], month: string): DayCategoryMatrix {
  const monthRows = filterTransactions(transactions, { period: month });
  const active = rankExpenseCategories(monthRows, categories).map((total) => total.category);
  const rows = dailyTotals(monthRows, month)
    .map((day) => {
      const dayRows = monthRows.filter((transaction) => transaction.localDate === day.date);
      const cells = new Map(rankExpenseCategories(dayRows, categories)
        .map((total) => [total.category.id, total.netExpenseCents] as const));
      return { date: day.date, cells, netExpenseCents: day.netExpenseCents };
    })
    .filter((row) => row.cells.size > 0);
  return { categories: active, rows };
}

export type MonthStatus = 'no-records' | 'income-unconfirmed' | 'recorded-so-far' | 'future';

export interface YearMonth extends LedgerSummary { month: string; status: MonthStatus }

/**
 * Recorded totals for every month of a year. Completion is never inferred from the date:
 * a month with records is only ever "recorded so far", and later empty months are "future".
 */
export function yearSummary(dataset: LedgerDataset, year: string, today: string): YearMonth[] {
  if (!/^\d{4}$/.test(year)) throw new Error('Choose a valid year.');
  const currentMonth = today.slice(0, 7);
  return Array.from({ length: 12 }, (_, index) => {
    const month = `${year}-${String(index + 1).padStart(2, '0')}`;
    const summary = summarizeTransactions(filterTransactions(dataset.transactions, { period: month }));
    const zeroConfirmed = dataset.preferences.some((preference) =>
      preference.key === `income-confirmed-zero:${month}` && preference.value === 'true');
    const hasIncome = dataset.transactions.some((transaction) => transaction.type === 'income' && inPeriod(transaction, month));
    const status: MonthStatus = month > currentMonth && summary.transactionCount === 0 ? 'future'
      : summary.transactionCount === 0 ? 'no-records'
        : !hasIncome && !zeroConfirmed ? 'income-unconfirmed' : 'recorded-so-far';
    return { month, status, ...summary };
  });
}

export interface TripTotal { tag: LedgerTag; allDatesCents: number; periodCents: number }

/** Trip totals default to all dates; a period total is shown alongside it when a month is selected. */
export function tripTotals(dataset: LedgerDataset, period?: string): TripTotal[] {
  return dataset.tags
    .filter((tag) => tag.kind === 'trip')
    .map((tag) => {
      const tagged = filterTransactions(dataset.transactions, { tagIds: [tag.id] });
      return {
        tag,
        allDatesCents: summarizeTransactions(tagged).netExpenseCents,
        periodCents: summarizeTransactions(filterTransactions(tagged, { period })).netExpenseCents,
      };
    });
}

export interface SplitPartInput { amount: string; categoryId: string; tagIds: string[]; note?: string }

/** Validates that split parts reconcile exactly to the original amount. */
export function validateSplit(original: LedgerTransaction, parts: readonly SplitPartInput[]): string[] {
  if (original.type === 'transfer') throw new Error('Transfers cannot be split.');
  if (parts.length < 2) throw new Error('Split into at least two parts.');
  if (parts.length > 20) throw new Error('Split into at most 20 parts.');
  const amounts = parts.map((part) => parseAmountExpression(part.amount));
  const total = amounts.reduce((sum, amount) => sum + BigInt(parseCash(amount)), 0n);
  const originalCents = BigInt(parseCash(original.amount));
  if (total !== originalCents) {
    const difference = originalCents - total;
    const magnitude = difference < 0n ? -difference : difference;
    const text = `${magnitude / 100n}.${String(magnitude % 100n).padStart(2, '0')}`;
    throw new Error(difference > 0n
      ? `Parts are ${text} short of the original amount.`
      : `Parts exceed the original amount by ${text}.`);
  }
  return amounts;
}

export interface ActiveTrip { tagId: string; endDate?: string }

export const ACTIVE_TRIP_KEY = 'active-trip';

export function readActiveTrip(dataset: LedgerDataset): ActiveTrip | undefined {
  const value = dataset.preferences.find((preference) => preference.key === ACTIVE_TRIP_KEY)?.value;
  if (!value) return undefined;
  const [tagId, endDate] = value.split('|');
  const tag = dataset.tags.find((item) => item.id === tagId);
  if (!tag || tag.archived) return undefined;
  return { tagId, ...(endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate) ? { endDate } : {}) };
}

export function encodeActiveTrip(trip: ActiveTrip | undefined) {
  return trip ? `${trip.tagId}${trip.endDate ? `|${trip.endDate}` : ''}` : '';
}

/** Trip mode applies only to new entries dated on or before its end date; it never retags existing rows. */
export function tripAppliesTo(trip: ActiveTrip | undefined, localDate: string) {
  return Boolean(trip && (!trip.endDate || localDate <= trip.endDate));
}

/** Categories used most often in recent entries of the given kind, for quick selection near Amount. */
export function frequentCategories(dataset: LedgerDataset, kind: 'income' | 'expense', limit = 5): LedgerCategory[] {
  const counts = new Map<string, number>();
  const recent = [...dataset.transactions]
    .sort((first, second) => second.localDate.localeCompare(first.localDate) || second.createdAt.localeCompare(first.createdAt))
    .slice(0, 200);
  for (const transaction of recent) {
    if (!transaction.categoryId) continue;
    counts.set(transaction.categoryId, (counts.get(transaction.categoryId) ?? 0) + 1);
  }
  return dataset.categories
    .filter((category) => category.kind === kind && !category.archived && counts.has(category.id))
    .sort((first, second) => counts.get(second.id)! - counts.get(first.id)! || first.displayOrder - second.displayOrder)
    .slice(0, limit);
}

/** Starts a split draft with the full amount on the first part and an empty second part, both inheriting category, tags and note. */
export function initialSplitParts(original: LedgerTransaction): SplitPartInput[] {
  return [
    { amount: original.amount, categoryId: original.categoryId!, tagIds: original.tagIds, note: original.note ?? '' },
    { amount: '', categoryId: original.categoryId!, tagIds: original.tagIds, note: original.note ?? '' },
  ];
}
