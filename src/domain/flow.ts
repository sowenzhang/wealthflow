import { compareText, monthWindow } from './calendar';
import type { Forecast } from './forecast';
import type { LedgerCategory, LedgerDataset, LedgerTransaction } from './ledger';
import { filterTransactions, type MonthStatus } from './ledgerReview';
import { checkedCash, parseCash, PlanInputError } from './money';
import { planSchema, type Plan } from './plan';

export type FlowLinkKind =
  | 'income' | 'net-refund' | 'unfunded' | 'unconfirmed'
  | 'category' | 'other' | 'remainder'
  | 'reserve' | 'allocation' | 'unallocated';

export interface FlowLink {
  id: string;
  side: 'source' | 'use';
  kind: FlowLinkKind;
  label: string;
  cents: number;
  /** Ledger category behind this link, used to open the matching ledger rows. */
  categoryId?: string;
  /** Recorded rows that sum exactly to this link. */
  transactionIds: string[];
  /** Forecast events that sum exactly to this link. */
  eventIds: string[];
  /** Links folded into an "Other categories" bucket. */
  members?: FlowLink[];
}

export interface FlowTotals {
  sources: FlowLink[];
  uses: FlowLink[];
  /** Both sides always sum to this amount. */
  totalCents: number;
}

export interface RecordedFlow extends FlowTotals {
  month: string;
  status: Exclude<MonthStatus, 'future'>;
  incomeCents: number;
  netExpenseCents: number;
  recordedNetCents: number;
  transferCount: number;
  transactionCount: number;
}

const sum = (links: readonly FlowLink[]) => checkedCash(links.reduce((total, link) => total + BigInt(link.cents), 0n));
const bySize = (first: FlowLink, second: FlowLink) => second.cents - first.cents || compareText(first.label, second.label);

function requireMonth(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new PlanInputError('Choose a valid month.');
}

/**
 * Where recorded money went in one local month. Income and net refunds fund the pool; category net
 * outflows and any positive remainder leave it. A deficit appears on the source side as an unfunded
 * difference (or "Income unconfirmed" when income has not been recorded or confirmed as zero).
 * Transfers are excluded. Nothing here infers a withdrawal, borrowing or actual saving.
 */
export function recordedFlow(dataset: LedgerDataset, month: string): RecordedFlow {
  requireMonth(month);
  const rows = filterTransactions(dataset.transactions, { period: month });
  const categories = new Map(dataset.categories.map((category) => [category.id, category]));
  const name = (id: string) => categories.get(id)?.name ?? 'Uncategorized';
  const income = new Map<string, { cents: bigint; ids: string[] }>();
  const expense = new Map<string, { cents: bigint; ids: string[] }>();
  const seen = new Set<string>();
  let transferCount = 0;
  for (const transaction of rows) {
    if (seen.has(transaction.id)) continue;
    seen.add(transaction.id);
    if (transaction.type === 'transfer' || !transaction.categoryId) { transferCount += 1; continue; }
    const cents = BigInt(parseCash(transaction.amount));
    const bucket = transaction.type === 'income' ? income : expense;
    const current = bucket.get(transaction.categoryId) ?? { cents: 0n, ids: [] };
    current.cents += transaction.type === 'refund' ? -cents : cents;
    current.ids.push(transaction.id);
    bucket.set(transaction.categoryId, current);
  }
  const sources: FlowLink[] = [];
  const uses: FlowLink[] = [];
  let incomeCents = 0n;
  let netExpenseCents = 0n;
  for (const [categoryId, entry] of income) {
    incomeCents += entry.cents;
    if (entry.cents !== 0n) sources.push({ id: `income:${categoryId}`, side: 'source', kind: 'income', label: name(categoryId),
      cents: checkedCash(entry.cents), categoryId, transactionIds: entry.ids, eventIds: [] });
  }
  for (const [categoryId, entry] of expense) {
    netExpenseCents += entry.cents;
    if (entry.cents > 0n) uses.push({ id: `category:${categoryId}`, side: 'use', kind: 'category', label: name(categoryId),
      cents: checkedCash(entry.cents), categoryId, transactionIds: entry.ids, eventIds: [] });
    else if (entry.cents < 0n) sources.push({ id: `refund:${categoryId}`, side: 'source', kind: 'net-refund',
      label: `Net refunds — ${name(categoryId)}`, cents: checkedCash(-entry.cents), categoryId, transactionIds: entry.ids, eventIds: [] });
  }
  sources.sort((first, second) => (first.kind === second.kind ? 0 : first.kind === 'income' ? -1 : 1) || bySize(first, second));
  uses.sort(bySize);
  const hasIncome = rows.some((transaction) => transaction.type === 'income');
  const zeroConfirmed = dataset.preferences.some((preference) =>
    preference.key === `income-confirmed-zero:${month}` && preference.value === 'true');
  const status: RecordedFlow['status'] = seen.size === 0 ? 'no-records'
    : !hasIncome && !zeroConfirmed ? 'income-unconfirmed' : 'recorded-so-far';
  const difference = BigInt(sum(sources)) - BigInt(sum(uses));
  if (difference > 0n) {
    uses.push({ id: 'remainder', side: 'use', kind: 'remainder', label: 'Remainder', cents: checkedCash(difference), transactionIds: [], eventIds: [] });
  } else if (difference < 0n) {
    const unconfirmed = status === 'income-unconfirmed';
    sources.push({ id: unconfirmed ? 'unconfirmed' : 'unfunded', side: 'source', kind: unconfirmed ? 'unconfirmed' : 'unfunded',
      label: unconfirmed ? 'Income unconfirmed' : 'Unfunded difference', cents: checkedCash(-difference), transactionIds: [], eventIds: [] });
  }
  const recordedNet = incomeCents - netExpenseCents;
  return {
    month, status, sources, uses, totalCents: sum(sources),
    incomeCents: checkedCash(incomeCents), netExpenseCents: checkedCash(netExpenseCents),
    recordedNetCents: checkedCash(recordedNet), transferCount, transactionCount: seen.size,
  };
}

/**
 * Folds the smallest category outflows into one expandable "Other categories" link so the diagram stays
 * legible. The remainder is never folded, so unspent money stays distinct from spending.
 */
export function groupSmallUses<T extends FlowTotals>(flow: T, keep = 6): T {
  const categories = flow.uses.filter((link) => link.kind === 'category');
  if (categories.length <= keep + 1) return flow;
  const kept = categories.slice(0, keep);
  const folded = categories.slice(keep);
  const other: FlowLink = {
    id: 'other-categories', side: 'use', kind: 'other', label: `Other categories (${folded.length})`, cents: sum(folded),
    transactionIds: folded.flatMap((link) => link.transactionIds), eventIds: [], members: folded,
  };
  return { ...flow, uses: [...kept, other, ...flow.uses.filter((link) => link.kind !== 'category')] };
}

export interface DestinationDetail {
  accountId: string;
  name: string;
  /** New saving: spendable money crossing into this destination. */
  allocationCents: number;
  /** Purchases paid from this account's own cash: detail only, never new saving. */
  purchasedFromCashCents: number;
  /** Cash moved in from or out to other owned savings accounts: conserved, never new saving. */
  movedInCents: number;
  movedOutCents: number;
  /** Net change in this account's cash from the month's postings. */
  netCashChangeCents: number;
}

export interface UnmetCommitment {
  eventId: string;
  date: string;
  label: string;
  requestedCents: number;
  executedCents: number;
  unfundedCents: number;
  /** The part the source account could not cover; an all-or-nothing transfer can leave more unexecuted. */
  shortfallCents: number;
}

export interface NegativeCash { accountId: string; name: string; date: string; shortfallCents: number }

export interface PlannedFlow extends FlowTotals {
  month: string;
  partial: boolean;
  incomeCents: number;
  reserveCents: number;
  allocationCents: number;
  unallocatedCents: number;
  reserveEntered: boolean;
  destinations: DestinationDetail[];
  unmet: UnmetCommitment[];
  /** Spendable accounts the forecast takes below zero this month, with the deepest shortfall. */
  negativeCash: NegativeCash[];
}

/**
 * Planned money flow for one month, read from the forecast's executed events. Income funds the pool;
 * the essential reserve, new allocations (spendable money crossing into a destination) and the
 * unallocated remainder leave it. Transfers between owned savings accounts and purchases paid from a
 * destination's own cash are details of that destination, so nothing is counted twice.
 */
export function plannedFlow(input: Plan, forecast: Forecast, month: string): PlannedFlow {
  requireMonth(month);
  const plan = planSchema.parse(input);
  const window = monthWindow(month);
  if (window.endDate < forecast.window.startDate || window.startDate > forecast.window.endDate) {
    throw new PlanInputError('Choose a month inside the forecast period.');
  }
  const accounts = new Map(plan.accounts.map((account) => [account.accountId, account]));
  const transfers = new Map(plan.transferSchedules.map((transfer) => [transfer.scheduleId, transfer]));
  const purchases = new Map(plan.purchaseSchedules.map((purchase) => [purchase.scheduleId, purchase]));
  const accountName = (id: string) => accounts.get(id)?.name ?? 'Removed account';
  const events = forecast.events.filter((event) => event.date >= window.startDate && event.date <= window.endDate);
  const incomeLinks = new Map<string, FlowLink>();
  const allocationLinks = new Map<string, FlowLink>();
  const details = new Map<string, { allocation: bigint; purchased: bigint; movedIn: bigint; movedOut: bigint; cash: bigint }>();
  const detail = (id: string) => {
    const current = details.get(id) ?? { allocation: 0n, purchased: 0n, movedIn: 0n, movedOut: 0n, cash: 0n };
    details.set(id, current);
    return current;
  };
  const add = (map: Map<string, FlowLink>, key: string, create: () => FlowLink, cents: number, eventId: string) => {
    const link = map.get(key) ?? create();
    link.cents = checkedCash(BigInt(link.cents) + BigInt(cents));
    link.eventIds.push(eventId);
    map.set(key, link);
  };
  let incomeCents = 0n;
  let reserveCents = 0n;
  let allocationCents = 0n;
  const reserveIds: string[] = [];
  const unmet: UnmetCommitment[] = [];
  for (const event of events) {
    for (const posting of event.postings) {
      if (accounts.get(posting.accountId)?.kind !== 'spendable') detail(posting.accountId).cash += BigInt(posting.deltaCents);
    }
    if (event.unfundedCents > 0) {
      const warning = forecast.warnings.find((item) => item.eventId === event.id && (item.kind === 'unfunded-transfer' || item.kind === 'unfunded-purchase'));
      unmet.push({ eventId: event.id, date: event.date, label: event.label, requestedCents: event.requestedCents,
        executedCents: event.executedCents, unfundedCents: event.unfundedCents, shortfallCents: warning?.shortfallCents ?? event.unfundedCents });
    }
    if (event.kind === 'income') {
      incomeCents += BigInt(event.executedCents);
      add(incomeLinks, event.scheduleId, () => ({ id: `income:${event.scheduleId}`, side: 'source', kind: 'income', label: event.label,
        cents: 0, transactionIds: [], eventIds: [] }), event.executedCents, event.id);
    } else if (event.kind === 'reserve') {
      reserveCents += BigInt(event.executedCents);
      reserveIds.push(event.id);
    } else if (event.kind === 'transfer') {
      const transfer = transfers.get(event.scheduleId);
      if (!transfer) throw new PlanInputError('A forecast transfer does not match the plan. Recalculate from the same plan.');
      if (event.newAllocationCents > 0) {
        allocationCents += BigInt(event.newAllocationCents);
        detail(transfer.destinationAccountId).allocation += BigInt(event.newAllocationCents);
      } else if (event.executedCents > 0) {
        detail(transfer.sourceAccountId).movedOut += BigInt(event.executedCents);
        detail(transfer.destinationAccountId).movedIn += BigInt(event.executedCents);
      }
    } else {
      const purchase = purchases.get(event.scheduleId);
      if (!purchase) throw new PlanInputError('A forecast purchase does not match the plan. Recalculate from the same plan.');
      if (event.newAllocationCents > 0) {
        allocationCents += BigInt(event.newAllocationCents);
        detail(purchase.destinationAccountId).allocation += BigInt(event.newAllocationCents);
      } else if (event.executedCents > 0) {
        detail(purchase.fundingAccountId).purchased += BigInt(event.executedCents);
      }
    }
    if (event.newAllocationCents > 0) {
      const destination = event.kind === 'transfer' ? transfers.get(event.scheduleId)!.destinationAccountId : purchases.get(event.scheduleId)!.destinationAccountId;
      add(allocationLinks, destination, () => ({ id: `allocation:${destination}`, side: 'use', kind: 'allocation',
        label: `New saving — ${accountName(destination)}`, cents: 0, transactionIds: [], eventIds: [] }), event.newAllocationCents, event.id);
    }
  }
  const reserveEntered = plan.settings.monthlyEssentialReserveCents !== undefined;
  const sources = [...incomeLinks.values()].filter((link) => link.cents !== 0).sort(bySize);
  const uses = [...allocationLinks.values()].filter((link) => link.cents !== 0).sort(bySize);
  if (reserveCents > 0n) uses.unshift({ id: 'reserve', side: 'use', kind: 'reserve', label: 'Essential reserve',
    cents: checkedCash(reserveCents), transactionIds: [], eventIds: reserveIds });
  const difference = incomeCents - reserveCents - allocationCents;
  if (difference > 0n) {
    uses.push({ id: 'unallocated', side: 'use', kind: 'unallocated', label: reserveEntered ? 'Unallocated after reserve' : 'Unallocated',
      cents: checkedCash(difference), transactionIds: [], eventIds: [] });
  } else if (difference < 0n) {
    sources.push({ id: 'unfunded', side: 'source', kind: 'unfunded', label: 'Unfunded difference',
      cents: checkedCash(-difference), transactionIds: [], eventIds: [] });
  }
  const negative = new Map<string, NegativeCash>();
  // A spendable balance carried below zero into this month is short from its first day, even if no event this month warns again.
  if (window.startDate > forecast.window.startDate) {
    const opening = new Map(plan.accounts.filter((account) => account.kind === 'spendable').map((account) => [account.accountId, BigInt(account.startingCashCents)]));
    for (const event of forecast.events) {
      if (event.date >= window.startDate) continue;
      for (const posting of event.postings) {
        const balance = opening.get(posting.accountId);
        if (balance !== undefined) opening.set(posting.accountId, balance + BigInt(posting.deltaCents));
      }
    }
    for (const [accountId, cents] of opening) {
      if (cents < 0n) negative.set(accountId, { accountId, name: accountName(accountId), date: window.startDate, shortfallCents: checkedCash(-cents) });
    }
  }
  for (const warning of forecast.warnings) {
    if (warning.kind !== 'negative-cash' || warning.date < window.startDate || warning.date > window.endDate) continue;
    const previous = negative.get(warning.accountId);
    if (!previous || warning.shortfallCents > previous.shortfallCents) {
      negative.set(warning.accountId, { accountId: warning.accountId, name: accountName(warning.accountId), date: warning.date, shortfallCents: warning.shortfallCents });
    }
  }
  const destinations = [...details].map(([accountId, value]) => ({
    accountId, name: accountName(accountId), allocationCents: checkedCash(value.allocation),
    purchasedFromCashCents: checkedCash(value.purchased), movedInCents: checkedCash(value.movedIn),
    movedOutCents: checkedCash(value.movedOut), netCashChangeCents: checkedCash(value.cash),
  })).sort((first, second) => second.allocationCents - first.allocationCents || compareText(first.name, second.name));
  return {
    month, partial: window.startDate < forecast.window.startDate || window.endDate > forecast.window.endDate,
    sources, uses, totalCents: sum(sources), incomeCents: checkedCash(incomeCents), reserveCents: checkedCash(reserveCents),
    allocationCents: checkedCash(allocationCents), unallocatedCents: checkedCash(difference), reserveEntered, destinations, unmet,
    negativeCash: [...negative.values()].sort((first, second) => compareText(first.name, second.name)),
  };
}

export function forecastMonths(forecast: Forecast): string[] {
  const months: string[] = [];
  const last = forecast.window.endDate.slice(0, 7);
  let [year, month] = forecast.window.startDate.slice(0, 7).split('-').map(Number);
  for (let index = 0; index < 1000; index += 1) {
    const value = `${year}-${String(month).padStart(2, '0')}`;
    months.push(value);
    if (value === last) return months;
    month += 1;
    if (month > 12) { month = 1; year += 1; }
  }
  throw new PlanInputError('The forecast period is too long to list.');
}

/** `netExpenseCents` is undefined when the month's amounts are too large to add up safely. */
export interface ReserveMonthOption { month: string; netExpenseCents?: number; transactionCount: number }

/**
 * Months the user may pick for a reserve estimate: earlier than the current month and with records.
 * Completeness is never inferred; the user chooses which months are complete.
 */
export function reserveMonthOptions(dataset: LedgerDataset, today: string, limit = 24): ReserveMonthOption[] {
  const current = today.slice(0, 7);
  const months = new Map<string, LedgerTransaction[]>();
  for (const transaction of dataset.transactions) {
    const month = transaction.localDate.slice(0, 7);
    if (month >= current) continue;
    const bucket = months.get(month);
    if (bucket) bucket.push(transaction);
    else months.set(month, [transaction]);
  }
  return [...months].sort(([first], [second]) => compareText(second, first)).slice(0, limit).map(([month, rows]) => {
    let net = 0n;
    for (const row of rows) {
      if (row.type === 'expense') net += BigInt(parseCash(row.amount));
      if (row.type === 'refund') net -= BigInt(parseCash(row.amount));
    }
    try { return { month, netExpenseCents: checkedCash(net), transactionCount: rows.length }; }
    catch { return { month, transactionCount: rows.length }; }
  });
}

export interface ReserveCategoryTotal { category: LedgerCategory; cents: number }

export interface ReserveEstimate {
  months: string[];
  firstMonth: string;
  lastMonth: string;
  divisor: number;
  includedCents: number;
  monthlyCents: number;
  included: ReserveCategoryTotal[];
  excluded: ReserveCategoryTotal[];
  excludedCents: number;
  transferCount: number;
}

/**
 * Average monthly net expense of the categories the user marks essential, over the months they pick.
 * Net expense is expenses less refunds. The divisor is the number of selected months, including months
 * with no essential spending. The average is rounded half up to whole cents and shown with its inputs.
 */
export function reserveEstimate(dataset: LedgerDataset, months: readonly string[], categoryIds: readonly string[]): ReserveEstimate {
  const selectedMonths = [...new Set(months)].sort(compareText);
  if (selectedMonths.length === 0) throw new PlanInputError('Choose at least one complete month.');
  selectedMonths.forEach(requireMonth);
  const selected = new Set(categoryIds);
  if (selected.size === 0) throw new PlanInputError('Choose at least one essential category.');
  const categories = new Map(dataset.categories.map((category) => [category.id, category]));
  for (const id of selected) {
    if (categories.get(id)?.kind !== 'expense') throw new PlanInputError('Essential categories must be existing expense categories.');
  }
  const totals = new Map<string, bigint>();
  let transferCount = 0;
  const monthSet = new Set(selectedMonths);
  for (const transaction of dataset.transactions) {
    if (!monthSet.has(transaction.localDate.slice(0, 7))) continue;
    if (transaction.type === 'transfer') { transferCount += 1; continue; }
    if (transaction.type === 'income' || !transaction.categoryId) continue;
    const cents = BigInt(parseCash(transaction.amount));
    totals.set(transaction.categoryId, (totals.get(transaction.categoryId) ?? 0n) + (transaction.type === 'refund' ? -cents : cents));
  }
  const rows = (include: boolean) => [...totals]
    .filter(([id, cents]) => selected.has(id) === include && (include || cents !== 0n))
    .map(([id, cents]) => ({ category: categories.get(id) ?? { id, name: 'Uncategorized', kind: 'expense' as const, archived: true, displayOrder: 0 }, cents: checkedCash(cents) }))
    .sort((first, second) => second.cents - first.cents || compareText(first.category.name, second.category.name));
  const included = rows(true);
  const excluded = rows(false);
  const includedCents = included.reduce((total, row) => total + BigInt(row.cents), 0n);
  if (includedCents <= 0n) throw new PlanInputError('The selected categories have no net spending in the selected months.');
  const divisor = BigInt(selectedMonths.length);
  const monthly = (includedCents * 2n + divisor) / (divisor * 2n);
  return {
    months: selectedMonths, firstMonth: selectedMonths[0], lastMonth: selectedMonths[selectedMonths.length - 1],
    divisor: selectedMonths.length, includedCents: checkedCash(includedCents), monthlyCents: checkedCash(monthly),
    included, excluded, excludedCents: checkedCash(excluded.reduce((total, row) => total + BigInt(row.cents), 0n)), transferCount,
  };
}

export type ReserveSettings = Pick<Plan['settings'], 'monthlyEssentialReserveCents' | 'reserveDay' | 'reserveAccountId'>;

export function reserveSettings(plan: Plan): ReserveSettings {
  return {
    monthlyEssentialReserveCents: plan.settings.monthlyEssentialReserveCents,
    reserveDay: plan.settings.reserveDay,
    reserveAccountId: plan.settings.reserveAccountId,
  };
}

export function sameReserveSettings(first: ReserveSettings, second: ReserveSettings) {
  return first.monthlyEssentialReserveCents === second.monthlyEssentialReserveCents &&
    first.reserveDay === second.reserveDay && first.reserveAccountId === second.reserveAccountId;
}

/** The spendable account that would fund a reserve: the chosen one, or the only spendable account. */
export function reserveFundingAccount(plan: Plan, settings: ReserveSettings): string | undefined {
  if (settings.monthlyEssentialReserveCents === undefined) return undefined;
  if (settings.reserveAccountId) return settings.reserveAccountId;
  const spendable = plan.accounts.filter((account) => account.kind === 'spendable');
  return spendable.length === 1 ? spendable[0].accountId : undefined;
}

/** A reviewed reserve change, bound to the plan and the effective funding account it was reviewed against. */
export interface ReserveChange {
  planId: string;
  before: ReserveSettings;
  after: ReserveSettings;
  beforeFundingAccountId?: string;
  afterFundingAccountId?: string;
}

export function reserveChange(plan: Plan, after: ReserveSettings): ReserveChange {
  const before = reserveSettings(plan);
  return { planId: plan.planId, before, after,
    beforeFundingAccountId: reserveFundingAccount(plan, before), afterFundingAccountId: reserveFundingAccount(plan, after) };
}

/**
 * Applies a reviewed change to the latest saved plan (or reverses it for undo). Refuses when the saved
 * plan is a different plan, its reserve changed, or the effective funding account is no longer the one
 * reviewed, so a stale review never overwrites newer settings.
 */
export function applyReserveChange(current: Plan, change: ReserveChange, direction: 'apply' | 'undo'): Plan {
  const [expected, expectedFunding, next, nextFunding] = direction === 'apply'
    ? [change.before, change.beforeFundingAccountId, change.after, change.afterFundingAccountId]
    : [change.after, change.afterFundingAccountId, change.before, change.beforeFundingAccountId];
  if (current.planId !== change.planId) throw new PlanInputError('Planning now holds a different plan. Nothing was changed.');
  if (!sameReserveSettings(reserveSettings(current), expected) || reserveFundingAccount(current, expected) !== expectedFunding) {
    throw new PlanInputError('Planning’s reserve changed since this was reviewed. Nothing was changed; review it again.');
  }
  const updated = withReserveSettings(current, next);
  if (reserveFundingAccount(updated, next) !== nextFunding) {
    throw new PlanInputError('Planning’s spendable accounts changed since this was reviewed. Nothing was changed; review it again.');
  }
  return updated;
}

/** Returns a validated copy of the plan with only its essential-reserve settings replaced. */
export function withReserveSettings(plan: Plan, next: ReserveSettings): Plan {
  const settings = { ...plan.settings };
  delete settings.monthlyEssentialReserveCents;
  delete settings.reserveDay;
  delete settings.reserveAccountId;
  if (next.monthlyEssentialReserveCents !== undefined) settings.monthlyEssentialReserveCents = next.monthlyEssentialReserveCents;
  if (next.reserveDay !== undefined) settings.reserveDay = next.reserveDay;
  if (next.reserveAccountId !== undefined) settings.reserveAccountId = next.reserveAccountId;
  const result = planSchema.safeParse({ ...plan, settings });
  if (!result.success) throw new PlanInputError(result.error.issues[0].message);
  return result.data;
}

/**
 * The reserve settings a snapshot would write: the new monthly amount, keeping an existing day and
 * account. A plan without a reserve needs a day, and an account when it has several spendable accounts.
 */
export function proposedReserve(plan: Plan, monthlyCents: number, day?: Plan['settings']['reserveDay'], accountId?: string): ReserveSettings {
  const spendable = plan.accounts.filter((account) => account.kind === 'spendable');
  if (spendable.length === 0) throw new PlanInputError('Add a spendable account in Planning before setting an essential reserve.');
  const current = reserveSettings(plan);
  const reserveDay = current.reserveDay ?? day;
  if (reserveDay === undefined) throw new PlanInputError('Choose the day of the month the reserve is set aside.');
  const reserveAccountId = current.reserveAccountId ?? (spendable.length === 1 ? undefined : accountId);
  if (spendable.length > 1 && !reserveAccountId) throw new PlanInputError('Choose which spendable account funds the essential reserve.');
  if (reserveAccountId && !spendable.some((account) => account.accountId === reserveAccountId)) {
    throw new PlanInputError('Choose an existing spendable account.');
  }
  return { monthlyEssentialReserveCents: monthlyCents, reserveDay, reserveAccountId };
}
