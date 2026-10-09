import { compareText, monthWindow, shiftMonth } from './calendar';
import type { Forecast } from './forecast';
import { assumedPrice, Precise, roundedCents } from './investments';
import { checkedCash, PlanInputError } from './money';
import { planSchema, type Plan } from './plan';

export type ProjectionBalance = {
  accountId: string; cashCents: number; holdingsCents: number; totalCents: number;
  contributionBasisCents: number; gainLossCents: number;
};
export type ProjectionPoint = { date: string; phase: 'opening' | 'closing'; accounts: ProjectionBalance[] };

export function projectionSeries(input: Plan, forecast: Forecast): ProjectionPoint[] {
  const plan = planSchema.parse(input);
  if (plan.asOfDate !== forecast.window.startDate) throw new PlanInputError('Projection dates do not match the saved plan.');
  const assets = new Map(plan.assetReferences.map((asset) => [asset.assetId, asset]));
  const purchases = new Map(plan.purchaseSchedules.map((purchase) => [purchase.scheduleId, purchase]));
  const cash = new Map(plan.accounts.map((account) => [account.accountId, BigInt(account.startingCashCents)]));
  const basis = new Map<string, bigint>();
  const positions = new Map<string, { accountId: string; assetId: string; units: InstanceType<typeof Precise> }>();
  const positionKey = (accountId: string, assetId: string) => JSON.stringify([accountId, assetId]);
  function price(assetId: string, date: string) {
    const asset = assets.get(assetId);
    if (!asset) throw new PlanInputError('A projection asset no longer exists.');
    return assumedPrice(asset, date, forecast.mode);
  }
  function balance(map: Map<string, bigint>, id: string) {
    const amount = map.get(id);
    if (amount === undefined) throw new PlanInputError('A projection account no longer exists.');
    return amount;
  }
  for (const account of plan.accounts) {
    let initial = BigInt(account.startingCashCents);
    for (const holding of account.startingHoldings) {
      const units = new Precise(holding.units);
      positions.set(positionKey(account.accountId, holding.assetId), { accountId: account.accountId, assetId: holding.assetId, units });
      initial += BigInt(roundedCents(units.times(price(holding.assetId, plan.asOfDate))));
    }
    basis.set(account.accountId, initial);
  }
  function snapshot(date: string, phase: ProjectionPoint['phase']): ProjectionPoint {
    const values = new Map(plan.accounts.map((account) => [account.accountId, 0n]));
    for (const position of positions.values()) {
      const value = BigInt(roundedCents(position.units.times(price(position.assetId, date))));
      values.set(position.accountId, balance(values, position.accountId) + value);
    }
    return { date, phase, accounts: plan.accounts.map((account) => {
      const cashCents = balance(cash, account.accountId);
      const holdingsCents = balance(values, account.accountId);
      const total = cashCents + holdingsCents;
      return {
        accountId: account.accountId, cashCents: checkedCash(cashCents), holdingsCents: checkedCash(holdingsCents),
        totalCents: checkedCash(total), contributionBasisCents: checkedCash(balance(basis, account.accountId)),
        gainLossCents: checkedCash(total - balance(basis, account.accountId)),
      };
    }) };
  }
  const result = [snapshot(plan.asOfDate, 'opening')];
  let eventIndex = 0;
  let month = plan.asOfDate.slice(0, 7);
  while (true) {
    const monthEnd = monthWindow(month).endDate;
    const date = monthEnd < forecast.window.endDate ? monthEnd : forecast.window.endDate;
    while (eventIndex < forecast.events.length && forecast.events[eventIndex].date <= date) {
      const event = forecast.events[eventIndex++];
      for (const posting of event.postings) {
        const nextCash = balance(cash, posting.accountId) + BigInt(posting.deltaCents);
        checkedCash(nextCash);
        cash.set(posting.accountId, nextCash);
        basis.set(posting.accountId, balance(basis, posting.accountId) + BigInt(posting.deltaCents));
      }
      if (event.kind === 'purchase') {
        const purchase = purchases.get(event.scheduleId);
        if (!purchase || event.units === undefined) throw new PlanInputError('A projection purchase does not match the plan.');
        const key = positionKey(purchase.destinationAccountId, purchase.assetId);
        const position = positions.get(key) ?? {
          accountId: purchase.destinationAccountId, assetId: purchase.assetId, units: new Precise(0),
        };
        position.units = position.units.plus(event.units);
        positions.set(key, position);
        basis.set(purchase.destinationAccountId, balance(basis, purchase.destinationAccountId) + BigInt(event.executedCents));
      }
    }
    result.push(snapshot(date, 'closing'));
    if (date === forecast.window.endDate) break;
    month = shiftMonth(month, 1);
  }
  const final = result[result.length - 1];
  for (const expected of forecast.accounts) {
    const found = final.accounts.find((account) => account.accountId === expected.accountId);
    if (!found || found.cashCents !== expected.endingCashCents || found.holdingsCents !== expected.endingHoldingsCents) {
      throw new PlanInputError('Projection samples do not match the forecast. Recalculate from the same plan.');
    }
  }
  return result;
}

export function destinationSeries(plan: Plan, points: ProjectionPoint[], accountId?: string) {
  const ids = new Set(plan.accounts.filter((account) => account.kind !== 'spendable' &&
    (accountId === undefined || account.accountId === accountId)).map((account) => account.accountId));
  if (accountId !== undefined && !ids.has(accountId)) throw new PlanInputError('Choose an existing savings destination.');
  return points.map((point) => {
    const accounts = point.accounts.filter((account) => ids.has(account.accountId));
    const total = accounts.reduce((sum, account) => sum + BigInt(account.totalCents), 0n);
    const basis = accounts.reduce((sum, account) => sum + BigInt(account.contributionBasisCents), 0n);
    return {
      date: point.date, phase: point.phase, totalCents: checkedCash(total),
      contributionBasisCents: checkedCash(basis), gainLossCents: checkedCash(total - basis),
    };
  }).sort((first, second) => compareText(first.date, second.date) ||
    (first.phase === second.phase ? 0 : first.phase === 'opening' ? -1 : 1));
}
