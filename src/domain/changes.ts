import { planSchema, type Account, type AssetReference, type IncomeSchedule, type PaycheckActual, type Plan, type PurchaseSchedule, type TransferSchedule } from './plan';
import { PlanInputError } from './money';

export function validatePlan(plan: Plan): Plan {
  const result = planSchema.safeParse(plan);
  if (!result.success) throw new PlanInputError(result.error.issues[0].message);
  return result.data;
}

export function upsertAccount(plan: Plan, account: Account): Plan {
  return validatePlan({
    ...plan,
    accounts: plan.accounts.some((entry) => entry.accountId === account.accountId)
      ? plan.accounts.map((entry) => entry.accountId === account.accountId ? account : entry)
      : [...plan.accounts, account],
  });
}

export function accountIsReferenced(plan: Plan, accountId: string): boolean {
  return plan.incomeSchedules.some((entry) => entry.targetAccountId === accountId) ||
    plan.transferSchedules.some((entry) => entry.sourceAccountId === accountId || entry.destinationAccountId === accountId) ||
    plan.purchaseSchedules.some((entry) => entry.fundingAccountId === accountId || entry.destinationAccountId === accountId) ||
    (plan.settings.monthlyEssentialReserveCents !== undefined && (
      plan.settings.reserveAccountId === accountId ||
      (!plan.settings.reserveAccountId && plan.accounts.filter((account) => account.kind === 'spendable').length === 1 &&
        plan.accounts.some((account) => account.accountId === accountId && account.kind === 'spendable'))
    ));
}

export function deleteAccount(plan: Plan, accountId: string): Plan {
  if (!plan.accounts.some((entry) => entry.accountId === accountId)) throw new PlanInputError('This account no longer exists.');
  if (accountIsReferenced(plan, accountId)) throw new PlanInputError('This account is used by a schedule or essential reserve, including paused schedules. Move or remove those references before deleting it.');
  return validatePlan({ ...plan, accounts: plan.accounts.filter((entry) => entry.accountId !== accountId) });
}

export function upsertIncome(plan: Plan, income: IncomeSchedule): Plan {
  const previous = plan.incomeSchedules.find((entry) => entry.scheduleId === income.scheduleId);
  if (previous && previous.targetAccountId !== income.targetAccountId &&
      plan.paycheckActuals.some((entry) => entry.scheduleId === income.scheduleId)) {
    throw new PlanInputError('This schedule has recorded paychecks. Revert its actuals before changing the receiving account.');
  }
  return validatePlan({
    ...plan,
    incomeSchedules: previous
      ? plan.incomeSchedules.map((entry) => entry.scheduleId === income.scheduleId ? income : entry)
      : [...plan.incomeSchedules, income],
  });
}

export function toggleIncome(plan: Plan, scheduleId: string): Plan {
  const schedule = plan.incomeSchedules.find((entry) => entry.scheduleId === scheduleId);
  if (!schedule) throw new PlanInputError('This income schedule no longer exists.');
  return upsertIncome(plan, { ...schedule, active: !schedule.active });
}

export function recordPaycheck(plan: Plan, actual: PaycheckActual): Plan {
  const matches = (entry: PaycheckActual) =>
    entry.scheduleId === actual.scheduleId && entry.nominalOccurrenceDate === actual.nominalOccurrenceDate;
  return validatePlan({ ...plan, paycheckActuals: [...plan.paycheckActuals.filter((entry) => !matches(entry)), actual] });
}

export function revertPaycheck(plan: Plan, scheduleId: string, nominalDate: string): Plan {
  if (!plan.paycheckActuals.some((entry) => entry.scheduleId === scheduleId && entry.nominalOccurrenceDate === nominalDate)) {
    throw new PlanInputError('This paycheck has no actual override to remove.');
  }
  return validatePlan({
    ...plan,
    paycheckActuals: plan.paycheckActuals.filter((entry) => entry.scheduleId !== scheduleId || entry.nominalOccurrenceDate !== nominalDate),
  });
}

export function upsertTransfer(plan: Plan, schedule: TransferSchedule): Plan {
  return validatePlan({ ...plan, transferSchedules: plan.transferSchedules.some((entry) => entry.scheduleId === schedule.scheduleId)
    ? plan.transferSchedules.map((entry) => entry.scheduleId === schedule.scheduleId ? schedule : entry)
    : [...plan.transferSchedules, schedule] });
}

export function upsertPurchase(plan: Plan, schedule: PurchaseSchedule): Plan {
  return validatePlan({ ...plan, purchaseSchedules: plan.purchaseSchedules.some((entry) => entry.scheduleId === schedule.scheduleId)
    ? plan.purchaseSchedules.map((entry) => entry.scheduleId === schedule.scheduleId ? schedule : entry)
    : [...plan.purchaseSchedules, schedule] });
}

export function upsertAsset(plan: Plan, asset: AssetReference): Plan {
  return validatePlan({ ...plan, assetReferences: plan.assetReferences.some((entry) => entry.assetId === asset.assetId)
    ? plan.assetReferences.map((entry) => entry.assetId === asset.assetId ? asset : entry)
    : [...plan.assetReferences, asset] });
}

export function toggleAutomation(plan: Plan, group: 'transferSchedules' | 'purchaseSchedules', scheduleId: string): Plan {
  const found = plan[group].some((entry) => entry.scheduleId === scheduleId);
  if (!found) throw new PlanInputError('This schedule no longer exists.');
  return validatePlan({ ...plan, [group]: plan[group].map((entry) =>
    entry.scheduleId === scheduleId ? { ...entry, active: !entry.active } : entry) });
}
