import { validatePlan } from './changes';
import { PlanInputError } from './money';
import { planSchema, type Plan, type Recurrence } from './plan';

type ScheduleOverride = {
  scheduleId: string;
  amountCents?: number;
  recurrence?: Recurrence;
  startDate?: string;
  endDate?: string | null;
  active?: boolean;
};
export type ScenarioChanges = {
  transfers?: ScheduleOverride[];
  purchases?: ScheduleOverride[];
  returns?: { assetId: string; annualPriceReturnPercent: number }[];
  useHypotheticalReturns?: boolean;
};
export type Scenario = { baselineKey: string; baseline: Plan; plan: Plan };

function planKey(plan: Plan): string {
  return JSON.stringify(planSchema.parse(plan));
}

export function createScenario(baseline: Plan): Scenario {
  const original = planSchema.parse(baseline);
  return { baselineKey: planKey(original), baseline: original, plan: structuredClone(original) };
}

export function changeScenario(scenario: Scenario, changes: ScenarioChanges): Scenario {
  const plan = structuredClone(scenario.plan);
  for (const [group, overrides] of [
    ['transferSchedules', changes.transfers],
    ['purchaseSchedules', changes.purchases],
  ] as const) {
    const seen = new Set<string>();
    for (const override of overrides ?? []) {
      if (seen.has(override.scheduleId)) throw new PlanInputError('Change each scenario schedule only once per update.');
      seen.add(override.scheduleId);
      const found = plan[group].find((schedule) => schedule.scheduleId === override.scheduleId);
      if (!found) throw new PlanInputError('This scenario schedule no longer exists.');
      if (override.amountCents !== undefined) found.amountCents = override.amountCents;
      if (override.recurrence !== undefined) found.recurrence = structuredClone(override.recurrence);
      if (override.startDate !== undefined) found.startDate = override.startDate;
      if (override.endDate === null) delete found.endDate;
      else if (override.endDate !== undefined) found.endDate = override.endDate;
      if (override.active !== undefined) found.active = override.active;
    }
  }
  const seenAssets = new Set<string>();
  for (const override of changes.returns ?? []) {
    if (seenAssets.has(override.assetId)) throw new PlanInputError('Change each scenario asset only once per update.');
    seenAssets.add(override.assetId);
    const asset = plan.assetReferences.find((entry) => entry.assetId === override.assetId);
    if (!asset) throw new PlanInputError('This scenario asset no longer exists.');
    asset.annualPriceReturnPercent = override.annualPriceReturnPercent;
  }
  if (changes.useHypotheticalReturns !== undefined) plan.settings.useHypotheticalReturns = changes.useHypotheticalReturns;
  return { baselineKey: scenario.baselineKey, baseline: structuredClone(scenario.baseline), plan: validatePlan(plan) };
}

export function scenarioIsCurrent(scenario: Scenario, baseline: Plan): boolean {
  return scenario.baselineKey === planKey(baseline);
}

export function scenarioHasChanges(scenario: Scenario): boolean {
  return planKey(scenario.plan) !== scenario.baselineKey;
}

export function scenarioForApply(scenario: Scenario, currentBaseline: Plan): Plan {
  if (!scenarioIsCurrent(scenario, currentBaseline)) {
    throw new PlanInputError('The saved plan changed. Restart the scenario from the current saved plan before applying it.');
  }
  if (!scenarioHasChanges(scenario)) throw new PlanInputError('Change the scenario before applying it.');
  return planSchema.parse(scenario.plan);
}
