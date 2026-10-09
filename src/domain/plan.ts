import { z } from 'zod';
import { calendarDateSchema, isNominalOccurrence } from './calendar';

export const SCHEMA_VERSION = 1;
export const CALCULATION_VERSION = 'forecast-1';

export { calendarDateSchema } from './calendar';

const id = z.string().trim().min(1).max(100);
const label = z.string().trim().min(1).max(120);
const cents = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const positiveCents = cents.refine((value) => value > 0, 'Amount must be positive.');
const quantity = z.string().regex(/^(0|[1-9]\d{0,17})(\.\d{1,12})?$/,
  'Enter nonnegative units with up to 12 decimal places, without commas.');
const monthlyDay = z.union([z.number().int().min(1).max(31), z.literal('last-day')]);
const calendarRecurrence = {
  anchorDate: calendarDateSchema,
  weekendPolicy: z.enum(['none', 'previous-weekday', 'next-weekday']),
};

export const recurrenceSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('once'), ...calendarRecurrence }),
  z.strictObject({ type: z.literal('weekly'), ...calendarRecurrence }),
  z.strictObject({ type: z.literal('biweekly'), ...calendarRecurrence }),
  z.strictObject({ type: z.literal('monthly'), ...calendarRecurrence, day: monthlyDay }),
  z.strictObject({
    type: z.literal('semimonthly'),
    ...calendarRecurrence,
    days: z.tuple([monthlyDay, monthlyDay]).refine(([first, second]) =>
      first !== second && !((first === 'last-day' ? 31 : first) >= 28 &&
        (second === 'last-day' ? 31 : second) >= 28),
    'Choose two distinct days that cannot coincide in February (for example 15 and last-day).'),
  }),
  z.strictObject({ type: z.literal('per-paycheck'), incomeScheduleId: id }),
]);

const schedule = {
  scheduleId: id,
  amountCents: positiveCents,
  recurrence: recurrenceSchema,
  startDate: calendarDateSchema,
  endDate: calendarDateSchema.optional(),
  active: z.boolean(),
  label: label.optional(),
};
const holdingSchema = z.strictObject({
  assetId: id,
  units: quantity,
});
const accountSchema = z.strictObject({
  accountId: id,
  name: label,
  kind: z.enum(['spendable', 'savings', 'brokerage', '529', 'other-savings']),
  startingCashCents: cents,
  snapshotDate: calendarDateSchema,
  startingHoldings: z.array(holdingSchema).max(1000),
});
const incomeSchema = z.strictObject({ ...schedule, targetAccountId: id });
const transferSchema = z.strictObject({
  ...schedule,
  sourceAccountId: id,
  destinationAccountId: id,
});
const purchaseSchema = z.strictObject({
  ...schedule,
  fundingAccountId: id,
  destinationAccountId: id,
  assetId: id,
  fractionalShares: z.boolean(),
});

export const planSchema = z.strictObject({
  schemaVersion: z.literal(SCHEMA_VERSION),
  planId: id,
  currencyCode: z.literal('USD'),
  asOfDate: calendarDateSchema,
  displayName: label,
  accounts: z.array(accountSchema).max(100),
  incomeSchedules: z.array(incomeSchema).max(1000),
  transferSchedules: z.array(transferSchema).max(1000),
  purchaseSchedules: z.array(purchaseSchema).max(1000),
  paycheckActuals: z.array(z.strictObject({
    scheduleId: id,
    nominalOccurrenceDate: calendarDateSchema,
    amountCents: cents,
    actualDepositDate: calendarDateSchema.optional(),
  })).max(10000),
  assetReferences: z.array(z.strictObject({
    assetId: id,
    identifier: label,
    name: label,
    referencePriceCents: positiveCents,
    referenceDate: calendarDateSchema,
    annualPriceReturnPercent: z.number().finite().gt(-100).max(1000),
    sharePrecision: z.number().int().min(0).max(12),
  })).max(1000),
  settings: z.strictObject({
    projectionMonths: z.union([z.literal(3), z.literal(6), z.literal(12), z.literal(36), z.literal(60)]),
    desiredSavingsRatePercent: z.number().finite().min(0).max(100).optional(),
    minimumSpendableBufferCents: cents.optional(),
    monthlyEssentialReserveCents: cents.optional(),
    reserveDay: monthlyDay.optional(),
    reserveAccountId: id.optional(),
    useHypotheticalReturns: z.boolean().optional(),
  }),
}).superRefine((plan, ctx) => {
  const fail = (path: (string | number)[], message: string) =>
    ctx.addIssue({ code: 'custom', path, message });
  const ids = new Set<string>();
  const register = (value: string, path: (string | number)[]) => {
    if (ids.has(value)) fail(path, 'Identifiers must be unique.');
    ids.add(value);
  };
  register(plan.planId, ['planId']);
  plan.accounts.forEach((account, index) => register(account.accountId, ['accounts', index, 'accountId']));
  plan.assetReferences.forEach((asset, index) => register(asset.assetId, ['assetReferences', index, 'assetId']));
  const accounts = new Map(plan.accounts.map((account) => [account.accountId, account]));
  const assets = new Set(plan.assetReferences.map((asset) => asset.assetId));
  const incomes = new Set(plan.incomeSchedules.map((income) => income.scheduleId));
  const requireAccount = (value: string, path: (string | number)[]) => {
    if (!accounts.has(value)) fail(path, 'Referenced account does not exist.');
  };
  const groups = ['incomeSchedules', 'transferSchedules', 'purchaseSchedules'] as const;
  groups.forEach((group) => plan[group].forEach((entry, index) => {
    const path = [group, index];
    register(entry.scheduleId, [...path, 'scheduleId']);
    if (entry.endDate && entry.endDate < entry.startDate) fail(path, 'End date precedes start date.');
    if (entry.recurrence.type === 'per-paycheck') {
      if (group === 'incomeSchedules' || !incomes.has(entry.recurrence.incomeScheduleId)) {
        fail([...path, 'recurrence'], 'Link must reference an income schedule.');
      }
    }
  }));
  plan.incomeSchedules.forEach((entry, index) => {
    requireAccount(entry.targetAccountId, ['incomeSchedules', index, 'targetAccountId']);
    if (accounts.get(entry.targetAccountId)?.kind !== 'spendable') {
      fail(['incomeSchedules', index], 'Income must enter a spendable account.');
    }
  });
  plan.transferSchedules.forEach((entry, index) => {
    requireAccount(entry.sourceAccountId, ['transferSchedules', index, 'sourceAccountId']);
    requireAccount(entry.destinationAccountId, ['transferSchedules', index, 'destinationAccountId']);
    if (entry.sourceAccountId === entry.destinationAccountId) {
      fail(['transferSchedules', index], 'Transfer accounts must differ.');
    }
    if (accounts.get(entry.destinationAccountId)?.kind === 'spendable') {
      fail(['transferSchedules', index], 'Withdrawals to spendable accounts are not supported.');
    }
  });
  plan.purchaseSchedules.forEach((entry, index) => {
    requireAccount(entry.fundingAccountId, ['purchaseSchedules', index, 'fundingAccountId']);
    requireAccount(entry.destinationAccountId, ['purchaseSchedules', index, 'destinationAccountId']);
    if (!assets.has(entry.assetId)) fail(['purchaseSchedules', index, 'assetId'], 'Asset does not exist.');
    if (accounts.get(entry.destinationAccountId)?.kind === 'spendable') {
      fail(['purchaseSchedules', index], 'Holdings must settle in a saving or investment destination.');
    }
    if (entry.fundingAccountId !== entry.destinationAccountId &&
        accounts.get(entry.fundingAccountId)?.kind !== 'spendable') {
      fail(['purchaseSchedules', index], 'Only direct spendable-funded buys may use a different destination.');
    }
  });
  plan.accounts.forEach((account, index) => {
    const held = new Set<string>();
    account.startingHoldings.forEach((holding, holdingIndex) => {
      if (!assets.has(holding.assetId) || held.has(holding.assetId) || account.kind === 'spendable') {
        fail(['accounts', index, 'startingHoldings', holdingIndex], 'Holding must reference a unique asset in a saving destination.');
      }
      held.add(holding.assetId);
    });
  });
  const actuals = new Set<string>();
  plan.paycheckActuals.forEach((actual, index) => {
    const key = JSON.stringify([actual.scheduleId, actual.nominalOccurrenceDate]);
    if (!incomes.has(actual.scheduleId) || actuals.has(key)) {
      fail(['paycheckActuals', index], 'Actual paycheck must reference income and be unique per nominal date.');
    }
    const income = plan.incomeSchedules.find((entry) => entry.scheduleId === actual.scheduleId);
    if (income && income.recurrence.type !== 'per-paycheck' &&
      [income.startDate, income.endDate ?? income.startDate, income.recurrence.anchorDate, actual.nominalOccurrenceDate]
        .every((date) => calendarDateSchema.safeParse(date).success) && !isNominalOccurrence({
      ...income, recurrence: income.recurrence,
    }, actual.nominalOccurrenceDate)) {
      fail(['paycheckActuals', index], 'Actual paycheck must match a nominal income occurrence. Revert the actual before changing its dates.');
    }
    actuals.add(key);
  });
  if ((plan.settings.monthlyEssentialReserveCents === undefined) !== (plan.settings.reserveDay === undefined)) {
    fail(['settings'], 'Essential reserve amount and timing must be provided together.');
  }
  if (plan.settings.reserveAccountId && (plan.settings.monthlyEssentialReserveCents === undefined ||
      accounts.get(plan.settings.reserveAccountId)?.kind !== 'spendable')) {
    fail(['settings', 'reserveAccountId'], 'Essential reserve must use an existing spendable account and have an amount.');
  }
});

export type Plan = z.infer<typeof planSchema>;
export type Recurrence = z.infer<typeof recurrenceSchema>;
export type Account = Plan['accounts'][number];
export type IncomeSchedule = Plan['incomeSchedules'][number];
export type PaycheckActual = Plan['paycheckActuals'][number];
export type TransferSchedule = Plan['transferSchedules'][number];
export type PurchaseSchedule = Plan['purchaseSchedules'][number];
export type AssetReference = Plan['assetReferences'][number];

export function createEmptyPlan(asOfDate: string, planId: string): Plan {
  return planSchema.parse({
    schemaVersion: SCHEMA_VERSION,
    planId,
    currencyCode: 'USD',
    asOfDate,
    displayName: 'My savings plan',
    accounts: [],
    incomeSchedules: [],
    transferSchedules: [],
    purchaseSchedules: [],
    paycheckActuals: [],
    assetReferences: [],
    settings: { projectionMonths: 12 },
  });
}
