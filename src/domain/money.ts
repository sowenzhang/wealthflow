export class PlanInputError extends Error {}

export function parseCash(text: string): number {
  const match = /^(\d+)(?:\.(\d{0,2}))?$/.exec(text.trim());
  if (!match) throw new PlanInputError('Enter a nonnegative USD amount with at most two decimal places, without commas or currency symbols.');
  const value = BigInt(match[1]) * 100n + BigInt((match[2] ?? '').padEnd(2, '0'));
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new PlanInputError('This amount exceeds the supported cash limit.');
  return Number(value);
}

export function cashInput(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new PlanInputError('Cash must be nonnegative whole cents.');
  const value = BigInt(cents);
  return `${value / 100n}.${String(value % 100n).padStart(2, '0')}`;
}

export function formatCash(cents: number): string {
  if (!Number.isSafeInteger(cents)) throw new PlanInputError('Cash must be safe whole cents.');
  const value = BigInt(cents);
  const negative = value < 0n;
  const magnitude = negative ? -value : value;
  const whole = value / 100n;
  const fraction = String(magnitude % 100n).padStart(2, '0');
  return new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' })
    .formatToParts(negative && whole === 0n ? -0 : whole)
    .map((part) => part.type === 'fraction' ? fraction : part.value).join('');
}

export function checkedCash(cents: bigint): number {
  if (cents > BigInt(Number.MAX_SAFE_INTEGER) || cents < -BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new PlanInputError('A projected cash amount exceeds the supported limit. Reduce amounts or the forecast period.');
  }
  return Number(cents);
}

export function sumCash(amounts: number[]): number {
  let sum = 0n;
  for (const amount of amounts) {
    cashInput(amount);
    sum += BigInt(amount);
  }
  if (sum > BigInt(Number.MAX_SAFE_INTEGER)) throw new PlanInputError('Income total exceeds the supported cash limit. Choose a shorter period or smaller amounts.');
  return Number(sum);
}
