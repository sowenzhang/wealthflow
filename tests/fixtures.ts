import { createEmptyPlan, type Plan } from '../src/domain/plan';

export function syntheticPlan(): Plan {
  const plan = createEmptyPlan('2028-02-01', 'synthetic-plan');
  return {
    ...plan,
    displayName: 'Synthetic savings plan',
    accounts: [
      { accountId: 'checking', name: 'Spendable fixture', kind: 'spendable', startingCashCents: 100000, snapshotDate: plan.asOfDate, startingHoldings: [] },
      { accountId: 'brokerage', name: 'Brokerage fixture', kind: 'brokerage', startingCashCents: 20000, snapshotDate: plan.asOfDate, startingHoldings: [{ assetId: 'fund', units: '1.123456789012' }] },
    ],
    incomeSchedules: [{
      scheduleId: 'salary', targetAccountId: 'checking', amountCents: 300000,
      recurrence: { type: 'semimonthly', anchorDate: plan.asOfDate, days: [15, 'last-day'], weekendPolicy: 'previous-weekday' },
      startDate: plan.asOfDate, active: true,
    }],
    transferSchedules: [{
      scheduleId: 'allocation', sourceAccountId: 'checking', destinationAccountId: 'brokerage', amountCents: 20000,
      recurrence: { type: 'per-paycheck', incomeScheduleId: 'salary' },
      startDate: plan.asOfDate, active: true,
    }],
    purchaseSchedules: [{
      scheduleId: 'weekly-buy', fundingAccountId: 'brokerage', destinationAccountId: 'brokerage',
      assetId: 'fund', amountCents: 5000, fractionalShares: true,
      recurrence: { type: 'weekly', anchorDate: '2028-02-04', weekendPolicy: 'none' },
      startDate: plan.asOfDate, active: true,
    }],
    paycheckActuals: [{ scheduleId: 'salary', nominalOccurrenceDate: '2028-02-15', amountCents: 320000 }],
    assetReferences: [{
      assetId: 'fund', identifier: 'SYNTHETIC', name: 'Synthetic fund',
      referencePriceCents: 2000, referenceDate: plan.asOfDate, annualPriceReturnPercent: 0, sharePrecision: 12,
    }],
    settings: {
      projectionMonths: 12, desiredSavingsRatePercent: 25,
      minimumSpendableBufferCents: 100000, monthlyEssentialReserveCents: 300000, reserveDay: 1,
    },
  };
}
