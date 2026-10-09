import { describe, expect, it } from 'vitest';
import { createScenario, changeScenario, scenarioForApply, scenarioHasChanges, scenarioIsCurrent } from '../src/domain/scenarios';
import { forecastPlan } from '../src/domain/forecast';
import { destinationSeries, projectionSeries } from '../src/domain/projections';
import { createEmptyPlan, type Plan } from '../src/domain/plan';
import { serializeBackup } from '../src/storage/backup';

function fixture(): Plan {
  const plan = createEmptyPlan('2027-07-01', 'synthetic-scenario');
  plan.accounts = [
    { accountId: 'checking', name: 'Synthetic checking', kind: 'spendable', startingCashCents: 1000000, snapshotDate: plan.asOfDate, startingHoldings: [] },
    { accountId: 'brokerage', name: 'Synthetic brokerage', kind: 'brokerage', startingCashCents: 100000, snapshotDate: plan.asOfDate, startingHoldings: [{ assetId: 'fund', units: '2' }] },
    { accountId: 'hysa', name: 'Synthetic HYSA', kind: 'savings', startingCashCents: 0, snapshotDate: plan.asOfDate, startingHoldings: [] },
  ];
  plan.assetReferences = [{
    assetId: 'fund', identifier: 'SYNTHETIC', name: 'Synthetic fund', referencePriceCents: 2000,
    referenceDate: plan.asOfDate, annualPriceReturnPercent: 0, sharePrecision: 12,
  }];
  plan.transferSchedules = [{
    scheduleId: 'save', sourceAccountId: 'checking', destinationAccountId: 'hysa', amountCents: 10000,
    startDate: plan.asOfDate, active: true, recurrence: { type: 'monthly', anchorDate: plan.asOfDate, day: 15, weekendPolicy: 'none' },
  }];
  plan.purchaseSchedules = [{
    scheduleId: 'buy', fundingAccountId: 'brokerage', destinationAccountId: 'brokerage', assetId: 'fund', amountCents: 5000,
    fractionalShares: true, startDate: plan.asOfDate, active: true,
    recurrence: { type: 'weekly', anchorDate: '2027-07-02', weekendPolicy: 'none' },
  }];
  return plan;
}

describe('isolated scenarios (J)', () => {
  it('changes weekly $50 to $100 without modifying any baseline inputs or backup', () => {
    const baseline = fixture();
    const before = structuredClone(baseline);
    const backup = serializeBackup(baseline, '2027-07-01T00:00:00.000Z');
    const original = createScenario(baseline);
    const changed = changeScenario(original, { purchases: [{ scheduleId: 'buy', amountCents: 10000 }] });
    expect(changed.plan.purchaseSchedules[0].amountCents).toBe(10000);
    expect(original.plan.purchaseSchedules[0].amountCents).toBe(5000);
    expect(baseline).toEqual(before);
    expect(changed.baseline).toEqual(before);
    expect(serializeBackup(baseline, '2027-07-01T00:00:00.000Z')).toBe(backup);
    expect(scenarioHasChanges(original)).toBe(false);
    expect(scenarioHasChanges(changed)).toBe(true);
    const applied = scenarioForApply(changed, baseline);
    expect(applied.purchaseSchedules[0].amountCents).toBe(10000);
    applied.accounts[0].name = 'Synthetic independent copy';
    expect(changed.plan.accounts[0].name).toBe('Synthetic checking');
  });

  it('allows calendar and hypothetical-return overrides while preserving references and actuals', () => {
    const baseline = fixture();
    const scenario = changeScenario(createScenario(baseline), {
      transfers: [{ scheduleId: 'save', amountCents: 20000, recurrence: { type: 'biweekly', anchorDate: '2027-07-07', weekendPolicy: 'none' } }],
      returns: [{ assetId: 'fund', annualPriceReturnPercent: 5 }], useHypotheticalReturns: true,
    });
    expect(scenario.plan.transferSchedules[0].recurrence.type).toBe('biweekly');
    expect(scenario.plan.assetReferences[0].annualPriceReturnPercent).toBe(5);
    expect(scenario.plan.paycheckActuals).toEqual(baseline.paycheckActuals);
    expect(baseline.assetReferences[0].annualPriceReturnPercent).toBe(0);
    expect(baseline.settings.useHypotheticalReturns).toBeUndefined();
  });

  it('refuses stale, unchanged, unknown and invalid scenarios without losing prior work', () => {
    const baseline = fixture();
    const initial = createScenario(baseline);
    const changed = changeScenario(initial, { purchases: [{ scheduleId: 'buy', amountCents: 10000 }] });
    const newBaseline = { ...baseline, displayName: 'Synthetic updated plan' };
    expect(scenarioIsCurrent(changed, newBaseline)).toBe(false);
    expect(() => scenarioForApply(changed, newBaseline)).toThrow('saved plan changed');
    expect(() => scenarioForApply(initial, baseline)).toThrow('Change the scenario');
    expect(() => changeScenario(changed, { purchases: [{ scheduleId: 'missing', amountCents: 100 }] })).toThrow('no longer exists');
    expect(() => changeScenario(changed, { purchases: [{ scheduleId: 'buy', amountCents: -1 }] })).toThrow();
    expect(changed.plan.purchaseSchedules[0].amountCents).toBe(10000);
  });
});

describe('cumulative projection samples (M)', () => {
  it('matches final ledger balances and keeps purchases out of contribution basis', () => {
    const plan = fixture();
    const forecast = forecastPlan(plan, '2027-09-30', 'contributions-only');
    const points = projectionSeries(plan, forecast);
    expect(points.map((point) => [point.date, point.phase])).toEqual([
      ['2027-07-01', 'opening'], ['2027-07-31', 'closing'], ['2027-08-31', 'closing'], ['2027-09-30', 'closing'],
    ]);
    const total = destinationSeries(plan, points);
    expect(total[0]).toMatchObject({ totalCents: 104000, contributionBasisCents: 104000, gainLossCents: 0 });
    expect(total.at(-1)).toMatchObject({ totalCents: 134000, contributionBasisCents: 134000, gainLossCents: 0 });
    expect(total.at(-1)?.totalCents).toBe(forecast.destinationWealthCents);
    expect(destinationSeries(plan, points, 'hysa').map((point) => point.totalCents)).toEqual([0, 10000, 20000, 30000]);
  });

  it('prices monthly holdings even without transactions, separating hypothetical gain from principal', () => {
    const plan = fixture();
    plan.purchaseSchedules = [];
    plan.transferSchedules = [];
    plan.assetReferences[0].annualPriceReturnPercent = 12;
    const forecast = forecastPlan(plan, '2028-06-30', 'hypothetical');
    const values = destinationSeries(plan, projectionSeries(plan, forecast));
    expect(values).toHaveLength(13);
    expect(values[0].gainLossCents).toBe(0);
    expect(values[1].gainLossCents).toBeGreaterThan(0);
    expect(values.at(-1)?.contributionBasisCents).toBe(104000);
    expect(values.at(-1)?.totalCents).toBe(forecast.destinationWealthCents);
    expect(values.at(-1)?.gainLossCents).toBe(forecast.destinationGainLossCents);
  });

  it('handles negative growth and internal transfers without fabricating contributions', () => {
    const plan = fixture();
    plan.purchaseSchedules = [];
    plan.assetReferences[0].annualPriceReturnPercent = -20;
    plan.transferSchedules = [{ ...plan.transferSchedules[0], sourceAccountId: 'brokerage', amountCents: 10000 }];
    const forecast = forecastPlan(plan, '2027-09-30', 'hypothetical');
    const values = destinationSeries(plan, projectionSeries(plan, forecast));
    expect(forecast.newAllocationsCents).toBe(0);
    expect(values.every((point) => point.contributionBasisCents === 104000)).toBe(true);
    expect(values.at(-1)?.gainLossCents).toBeLessThan(0);
  });

  it('labels opening and same-day closing separately and ends at a partial-month date', () => {
    const plan = fixture();
    plan.transferSchedules[0].recurrence = { type: 'once', anchorDate: plan.asOfDate, weekendPolicy: 'none' };
    expect(projectionSeries(plan, forecastPlan(plan, plan.asOfDate, 'contributions-only')).map((point) => point.phase))
      .toEqual(['opening', 'closing']);
    const points = projectionSeries(plan, forecastPlan(plan, '2027-08-15', 'contributions-only'));
    expect(points.at(-1)?.date).toBe('2027-08-15');
    expect(() => destinationSeries(plan, points, 'checking')).toThrow('savings destination');
  });
});
