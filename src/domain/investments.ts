import Decimal from 'decimal.js';
import { dateOrdinal } from './calendar';
import { checkedCash, PlanInputError } from './money';
import type { AssetReference } from './plan';

export const Precise = Decimal.clone({ precision: 50, rounding: Decimal.ROUND_HALF_UP });
export type GrowthMode = 'contributions-only' | 'hypothetical';

export function roundedCents(value: Decimal): number {
  if (!value.isFinite()) throw new PlanInputError('A scenario value is not finite. Check the price and return assumptions.');
  return checkedCash(BigInt(value.toFixed(0, Decimal.ROUND_HALF_UP)));
}

export function assumedPrice(asset: AssetReference, date: string, mode: GrowthMode): number {
  const elapsed = dateOrdinal(date) - dateOrdinal(asset.referenceDate);
  const price = mode === 'contributions-only' || asset.annualPriceReturnPercent === 0
    ? new Precise(asset.referencePriceCents)
    : new Precise(1).plus(new Precise(asset.annualPriceReturnPercent).div(100))
      .pow(new Precise(elapsed).div('365.25')).times(asset.referencePriceCents);
  const cents = roundedCents(price);
  if (cents <= 0) throw new PlanInputError(`An assumed unit price rounds below one cent on ${date}. Change the price or return assumption.`);
  return cents;
}

export function purchaseFill(requestedCents: number, cashCents: number, priceCents: number, precision: number) {
  const availableCents = Math.min(requestedCents, Math.max(0, cashCents));
  const units = new Precise(availableCents).div(priceCents).toDecimalPlaces(precision, Decimal.ROUND_DOWN);
  const executedCents = roundedCents(units.times(priceCents));
  if (executedCents > availableCents) throw new PlanInputError('Purchase spending exceeds available cash.');
  return {
    units: units.toFixed(precision),
    executedCents,
    unfundedCents: requestedCents - availableCents,
    residualCents: availableCents - executedCents,
  };
}
