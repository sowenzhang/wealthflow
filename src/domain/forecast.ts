import { compareText, expandCalendarSchedule, forecastEnd, monthWindow, occurrenceId, shiftMonth, validateWindow, type CalendarOccurrence, type DateWindow } from './calendar';
import { incomeTimeline, type IncomeOccurrence } from './income';
import { assumedPrice, Precise, purchaseFill, roundedCents, type GrowthMode } from './investments';
import { checkedCash, PlanInputError } from './money';
import { planSchema, type AssetReference, type Plan, type PurchaseSchedule, type TransferSchedule } from './plan';

export type CashPosting = { accountId: string; deltaCents: number };
export type ForecastEvent = {
  id: string; date: string; nominalDate: string; scheduleId: string;
  kind: 'income' | 'reserve' | 'transfer' | 'purchase';
  incomeSource?: 'planned' | 'actual'; newAllocationCents: number;
  label: string; requestedCents: number; executedCents: number; unfundedCents: number;
  residualCents: number; postings: CashPosting[]; units?: string; assumedPriceCents?: number;
};
export type ForecastWarning = {
  kind: 'negative-cash' | 'below-buffer' | 'unfunded-transfer' | 'unfunded-purchase';
  date: string; accountId: string; eventId?: string; shortfallCents: number;
};
export type AccountProjection = {
  accountId: string; startingCashCents: number; endingCashCents: number;
  startingHoldingsCents: number; endingHoldingsCents: number; endingWealthCents: number;
  newContributionsCents: number; gainLossCents: number;
};
export type HoldingProjection = {
  accountId: string; assetId: string; startingUnits: string; purchasedUnits: string; endingUnits: string;
  startingValueCents: number; purchaseSpendCents: number; endingValueCents: number; gainLossCents: number;
  purchaseResidualCents: number; endingPriceCents: number;
};
type PendingEvent = CalendarOccurrence & (
  { kind: 'income'; priority: 0; income: IncomeOccurrence } |
  { kind: 'reserve'; priority: 1; accountId: string; amountCents: number } |
  { kind: 'transfer'; priority: 2 | 3; transfer: TransferSchedule } |
  { kind: 'purchase'; priority: 4; purchase: PurchaseSchedule }
);
type HoldingState = {
  accountId: string; asset: AssetReference; startingUnits: string;
  units: InstanceType<typeof Precise>; bought: InstanceType<typeof Precise>;
  spent: bigint; residual: bigint;
};

function automationDates(
  schedule: TransferSchedule | PurchaseSchedule,
  income: IncomeOccurrence[],
  window: DateWindow,
): CalendarOccurrence[] {
  if (!schedule.active) return [];
  if (schedule.recurrence.type !== 'per-paycheck') {
    return expandCalendarSchedule({ ...schedule, recurrence: schedule.recurrence }, window);
  }
  const linked = schedule.recurrence.incomeScheduleId;
  return income.filter((entry) => entry.scheduleId === linked &&
    entry.nominalDate >= schedule.startDate && (!schedule.endDate || entry.nominalDate <= schedule.endDate))
    .map((entry) => ({
      id: occurrenceId(schedule.scheduleId, entry.nominalDate), scheduleId: schedule.scheduleId,
      nominalDate: entry.nominalDate, effectiveDate: entry.effectiveDate,
    }));
}

export function forecastPlan(input: Plan, endDate: string, mode: GrowthMode) {
  const plan = planSchema.parse(input);
  const window = { startDate: plan.asOfDate, endDate };
  validateWindow(window);
  if (plan.accounts.some((account) => account.snapshotDate !== plan.asOfDate)) {
    throw new PlanInputError(`Align every account balance date with ${plan.asOfDate}, the plan start date, before forecasting. Balances are not changed automatically.`);
  }
  const accounts = new Map(plan.accounts.map((account) => [account.accountId, account]));
  const assets = new Map(plan.assetReferences.map((asset) => [asset.assetId, asset]));
  const cash = new Map(plan.accounts.map((account) => [account.accountId, BigInt(account.startingCashCents)]));
  const spendable = plan.accounts.filter((account) => account.kind === 'spendable');
  const minimum = new Map(spendable.map((account) => [account.accountId, { cents: account.startingCashCents, date: plan.asOfDate }]));
  const contributed = new Map(plan.accounts.map((account) => [account.accountId, 0n]));
  const holdings = new Map<string, HoldingState>();
  const holdingKey = (accountId: string, assetId: string) => JSON.stringify([accountId, assetId]);
  function requireAsset(assetId: string) {
    const asset = assets.get(assetId);
    if (!asset) throw new PlanInputError('A referenced asset no longer exists.');
    return asset;
  }
  function requireCash(accountId: string): bigint {
    const value = cash.get(accountId);
    if (value === undefined) throw new PlanInputError('A referenced account no longer exists.');
    return value;
  }
  function holding(accountId: string, assetId: string): HoldingState {
    const key = holdingKey(accountId, assetId);
    const saved = holdings.get(key);
    if (saved) return saved;
    const next: HoldingState = {
      accountId, asset: requireAsset(assetId), startingUnits: '0',
      units: new Precise(0), bought: new Precise(0), spent: 0n, residual: 0n,
    };
    holdings.set(key, next);
    return next;
  }
  plan.accounts.forEach((account) => account.startingHoldings.forEach((position) => {
    const state = holding(account.accountId, position.assetId);
    state.startingUnits = position.units;
    state.units = new Precise(position.units);
  }));
  const income = incomeTimeline(plan, window);
  const pending: PendingEvent[] = income.map((entry) => ({ ...entry, kind: 'income', priority: 0, income: entry }));
  for (const transfer of plan.transferSchedules) {
    for (const date of automationDates(transfer, income, window)) {
      pending.push({ ...date, kind: 'transfer', priority: accounts.get(transfer.sourceAccountId)?.kind === 'spendable' ? 2 : 3, transfer });
    }
  }
  for (const purchase of plan.purchaseSchedules) {
    for (const date of automationDates(purchase, income, window)) pending.push({ ...date, kind: 'purchase', priority: 4, purchase });
  }
  if (plan.settings.monthlyEssentialReserveCents !== undefined && plan.settings.reserveDay !== undefined) {
    const reserveAccount = plan.settings.reserveAccountId ?? (spendable.length === 1 ? spendable[0].accountId : undefined);
    if (!reserveAccount) throw new PlanInputError('Choose which spendable account funds the essential reserve.');
    const reserve = {
      scheduleId: 'essential-reserve', active: true, startDate: plan.asOfDate,
      recurrence: { type: 'monthly' as const, anchorDate: plan.asOfDate, day: plan.settings.reserveDay, weekendPolicy: 'none' as const },
    };
    for (const date of expandCalendarSchedule(reserve, window)) {
      pending.push({ ...date, kind: 'reserve', priority: 1, accountId: reserveAccount, amountCents: plan.settings.monthlyEssentialReserveCents });
    }
  }
  pending.sort((first, second) => compareText(first.effectiveDate, second.effectiveDate) ||
    first.priority - second.priority || compareText(first.scheduleId, second.scheduleId) || compareText(first.nominalDate, second.nominalDate));
  const events: ForecastEvent[] = [];
  const warnings: ForecastWarning[] = [];
  let incomeCents = 0n;
  let allocations = 0n;
  let reserveCents = 0n;
  const warnBalances = (date: string, eventId?: string) => {
    for (const account of spendable) {
      const balance = checkedCash(requireCash(account.accountId));
      const previous = minimum.get(account.accountId);
      if (!previous) throw new PlanInputError('Missing spendable balance state.');
      if (balance < previous.cents) minimum.set(account.accountId, { cents: balance, date });
      if (balance < 0) warnings.push({ kind: 'negative-cash', date, accountId: account.accountId, eventId, shortfallCents: -balance });
      const buffer = plan.settings.minimumSpendableBufferCents;
      if (buffer !== undefined && balance < buffer) {
        warnings.push({ kind: 'below-buffer', date, accountId: account.accountId, eventId, shortfallCents: checkedCash(BigInt(buffer) - BigInt(balance)) });
      }
    }
  };
  warnBalances(plan.asOfDate);
  for (const entry of pending) {
    const result: ForecastEvent = {
      id: JSON.stringify([entry.kind, entry.scheduleId, entry.nominalDate]), date: entry.effectiveDate,
      nominalDate: entry.nominalDate, scheduleId: entry.scheduleId, kind: entry.kind,
      label: '', requestedCents: 0, executedCents: 0, unfundedCents: 0, residualCents: 0, postings: [],
      newAllocationCents: 0,
    };
    if (entry.kind === 'income') {
      result.label = entry.income.label;
      result.incomeSource = entry.income.source;
      result.requestedCents = result.executedCents = entry.income.amountCents;
      result.postings = [{ accountId: entry.income.accountId, deltaCents: entry.income.amountCents }];
      incomeCents += BigInt(entry.income.amountCents);
    } else if (entry.kind === 'reserve') {
      result.label = 'Essential reserve (planning allowance)';
      result.requestedCents = result.executedCents = entry.amountCents;
      result.postings = [{ accountId: entry.accountId, deltaCents: -entry.amountCents }];
      reserveCents += BigInt(entry.amountCents);
    } else if (entry.kind === 'transfer') {
      const transfer = entry.transfer;
      result.label = transfer.label ?? 'Transfer';
      result.requestedCents = transfer.amountCents;
      if (entry.priority === 3 && requireCash(transfer.sourceAccountId) < BigInt(transfer.amountCents)) {
        result.unfundedCents = transfer.amountCents;
        const available = requireCash(transfer.sourceAccountId);
        warnings.push({ kind: 'unfunded-transfer', date: result.date, accountId: transfer.sourceAccountId, eventId: result.id,
          shortfallCents: checkedCash(BigInt(transfer.amountCents) - (available > 0n ? available : 0n)) });
      } else {
        result.executedCents = transfer.amountCents;
        result.postings = [
          { accountId: transfer.sourceAccountId, deltaCents: -transfer.amountCents },
          { accountId: transfer.destinationAccountId, deltaCents: transfer.amountCents },
        ];
        if (entry.priority === 2) {
          result.newAllocationCents = transfer.amountCents;
          allocations += BigInt(transfer.amountCents);
          contributed.set(transfer.destinationAccountId, (contributed.get(transfer.destinationAccountId) ?? 0n) + BigInt(transfer.amountCents));
        }
      }
    } else {
      const purchase = entry.purchase;
      const asset = requireAsset(purchase.assetId);
      const price = assumedPrice(asset, entry.effectiveDate, mode);
      const fill = purchaseFill(purchase.amountCents, checkedCash(requireCash(purchase.fundingAccountId)), price,
        purchase.fractionalShares ? asset.sharePrecision : 0);
      result.label = purchase.label ?? `Buy ${asset.identifier}`;
      result.requestedCents = purchase.amountCents;
      result.executedCents = fill.executedCents;
      result.unfundedCents = fill.unfundedCents;
      result.residualCents = fill.residualCents;
      result.units = fill.units;
      result.assumedPriceCents = price;
      result.postings = [{ accountId: purchase.fundingAccountId, deltaCents: -fill.executedCents }];
      const state = holding(purchase.destinationAccountId, purchase.assetId);
      state.units = state.units.plus(fill.units);
      state.bought = state.bought.plus(fill.units);
      state.spent += BigInt(fill.executedCents);
      state.residual += BigInt(fill.residualCents);
      if (accounts.get(purchase.fundingAccountId)?.kind === 'spendable') {
        result.newAllocationCents = fill.executedCents;
        allocations += BigInt(fill.executedCents);
        contributed.set(purchase.destinationAccountId, (contributed.get(purchase.destinationAccountId) ?? 0n) + BigInt(fill.executedCents));
      }
      if (fill.unfundedCents) warnings.push({
        kind: 'unfunded-purchase', date: result.date, accountId: purchase.fundingAccountId,
        eventId: result.id, shortfallCents: fill.unfundedCents,
      });
    }
    for (const posting of result.postings) {
      const balance = requireCash(posting.accountId) + BigInt(posting.deltaCents);
      checkedCash(balance);
      cash.set(posting.accountId, balance);
    }
    events.push(result);
    warnBalances(result.date, result.id);
  }
  const positions: HoldingProjection[] = [...holdings.values()].map((state) => {
    const startingValue = roundedCents(new Precise(state.startingUnits).times(assumedPrice(state.asset, plan.asOfDate, mode)));
    const endingPrice = assumedPrice(state.asset, endDate, mode);
    const endingValue = roundedCents(state.units.times(endingPrice));
    return {
      accountId: state.accountId, assetId: state.asset.assetId, startingUnits: state.startingUnits,
      purchasedUnits: state.bought.toFixed(12), endingUnits: state.units.toFixed(12),
      startingValueCents: startingValue, purchaseSpendCents: checkedCash(state.spent),
      endingValueCents: endingValue, gainLossCents: checkedCash(BigInt(endingValue) - BigInt(startingValue) - state.spent),
      purchaseResidualCents: checkedCash(state.residual), endingPriceCents: endingPrice,
    };
  }).sort((first, second) => compareText(first.accountId, second.accountId) || compareText(first.assetId, second.assetId));
  const projectedAccounts: AccountProjection[] = plan.accounts.map((account) => {
    const held = positions.filter((position) => position.accountId === account.accountId);
    const startingHoldings = held.reduce((sum, position) => sum + BigInt(position.startingValueCents), 0n);
    const endingHoldings = held.reduce((sum, position) => sum + BigInt(position.endingValueCents), 0n);
    return {
      accountId: account.accountId, startingCashCents: account.startingCashCents,
      endingCashCents: checkedCash(requireCash(account.accountId)),
      startingHoldingsCents: checkedCash(startingHoldings), endingHoldingsCents: checkedCash(endingHoldings),
      endingWealthCents: checkedCash(requireCash(account.accountId) + endingHoldings),
      newContributionsCents: checkedCash(contributed.get(account.accountId) ?? 0n),
      gainLossCents: checkedCash(held.reduce((sum, position) => sum + BigInt(position.gainLossCents), 0n)),
    };
  });
  const rate = incomeCents > 0n ? new Precise(allocations.toString()).times(100).div(incomeCents.toString()) : undefined;
  const target = plan.settings.desiredSavingsRatePercent;
  const targetStatus = target === undefined ? 'no-target' : !rate ? 'no-income' :
    rate.equals(target) ? 'on-target' : rate.greaterThan(target) ? 'above-target' : 'below-target';
  const minimumSpendable = [...minimum].map(([accountId, value]) => ({ accountId, ...value }));
  const min = minimumSpendable.length ? Math.min(...minimumSpendable.map((entry) => entry.cents)) : undefined;
  const destinations = projectedAccounts.filter((account) => accounts.get(account.accountId)?.kind !== 'spendable');
  return {
    window, mode, events, warnings, accounts: projectedAccounts, holdings: positions,
    incomeCents: checkedCash(incomeCents), newAllocationsCents: checkedCash(allocations),
    reserveCents: checkedCash(reserveCents), savingRatePercent: rate?.toNumber() ?? null,
    targetStatus, unallocatedCents: checkedCash(incomeCents - allocations),
    afterReserveCents: plan.settings.monthlyEssentialReserveCents === undefined ? undefined : checkedCash(incomeCents - allocations - reserveCents),
    minimumSpendable, cashflow: min === undefined ? 'not-evaluable' : min < 0 ? 'negative' : 'nonnegative',
    bufferStatus: plan.settings.minimumSpendableBufferCents === undefined ? 'not-provided' : min === undefined ? 'not-evaluable' :
      min < plan.settings.minimumSpendableBufferCents ? 'below-buffer' : 'above-buffer',
    destinationWealthCents: checkedCash(destinations.reduce((sum, account) => sum + BigInt(account.endingWealthCents), 0n)),
    destinationStartingCents: checkedCash(destinations.reduce((sum, account) => sum + BigInt(account.startingCashCents) + BigInt(account.startingHoldingsCents), 0n)),
    destinationGainLossCents: checkedCash(destinations.reduce((sum, account) => sum + BigInt(account.gainLossCents), 0n)),
  };
}

export type Forecast = ReturnType<typeof forecastPlan>;
export function planForecast(plan: Plan): Forecast {
  return forecastPlan(plan, forecastEnd(plan.asOfDate, plan.settings.projectionMonths),
    plan.settings.useHypotheticalReturns ? 'hypothetical' : 'contributions-only');
}

export function monthlyForecastMetrics(forecast: Forecast) {
  const rows = new Map<string, { month: string; income: bigint; allocated: bigint; reserve: bigint }>();
  const finalMonth = forecast.window.endDate.slice(0, 7);
  for (let month = forecast.window.startDate.slice(0, 7);;) {
    rows.set(month, { month, income: 0n, allocated: 0n, reserve: 0n });
    if (month === finalMonth) break;
    month = shiftMonth(month, 1);
  }
  for (const event of forecast.events) {
    const row = rows.get(event.date.slice(0, 7));
    if (!row) throw new PlanInputError('An event falls outside the forecast period.');
    if (event.kind === 'income') row.income += BigInt(event.executedCents);
    if (event.kind === 'reserve') row.reserve += BigInt(event.executedCents);
    row.allocated += BigInt(event.newAllocationCents);
  }
  return [...rows.values()].map((row) => {
    const full = monthWindow(row.month);
    return {
      month: row.month, incomeCents: checkedCash(row.income), allocatedCents: checkedCash(row.allocated),
      reserveCents: checkedCash(row.reserve), unallocatedCents: checkedCash(row.income - row.allocated),
      afterReserveCents: forecast.afterReserveCents === undefined ? undefined : checkedCash(row.income - row.allocated - row.reserve),
      savingRatePercent: row.income > 0n ? new Precise(row.allocated.toString()).times(100).div(row.income.toString()).toNumber() : null,
      partial: full.startDate < forecast.window.startDate || full.endDate > forecast.window.endDate,
    };
  });
}
