import { describe, expect, it } from 'vitest';
import { calendarDateSchema, createEmptyPlan, planSchema } from '../src/domain/plan';
import { syntheticPlan } from './fixtures';

describe('plan foundation', () => {
  it('creates a deterministic empty plan from explicit inputs with no assumed savings target', () => {
    const first = createEmptyPlan('2028-02-01', 'fixture');
    expect(first).toEqual(createEmptyPlan('2028-02-01', 'fixture'));
    expect(first.settings).toEqual({ projectionMonths: 12 });
    expect(first.accounts).toEqual([]);
  });

  it.each(['2028-02-29', '2000-02-29', '2027-02-28', '0001-01-01', '9999-12-31'])('accepts date-only %s', (date) => {
    expect(calendarDateSchema.safeParse(date).success).toBe(true);
  });

  it.each(['2027-02-29', '1900-02-29', '2028-04-31', '2028-13-01', '2028-00-01', '0000-01-01', '2028-02-01T00:00:00Z'])('rejects invalid date %s', (date) => {
    expect(calendarDateSchema.safeParse(date).success).toBe(false);
  });

  it('accepts all baseline entities without rounding units or changing cents', () => {
    const fixture = syntheticPlan();
    expect(planSchema.parse(fixture)).toEqual(fixture);
  });

  it.each([-1, 1.2, Number.MAX_SAFE_INTEGER + 1, Infinity])('rejects invalid cash %s', (amount) => {
    const fixture = syntheticPlan();
    fixture.accounts[0].startingCashCents = amount;
    expect(planSchema.safeParse(fixture).success).toBe(false);
  });

  it('rejects duplicate IDs, actuals, broken links, and reversed schedule dates', () => {
    const fixture = syntheticPlan();
    fixture.transferSchedules[0].sourceAccountId = 'missing';
    fixture.purchaseSchedules[0].scheduleId = 'salary';
    fixture.incomeSchedules[0].endDate = '2028-01-01';
    fixture.paycheckActuals.push({ ...fixture.paycheckActuals[0] });
    const result = planSchema.safeParse(fixture);
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues).toHaveLength(6);
  });

  it('requires reserve timing with its amount and rejects unknown schema fields', () => {
    const fixture = syntheticPlan();
    delete fixture.settings.reserveDay;
    expect(planSchema.safeParse(fixture).success).toBe(false);
    expect(planSchema.safeParse({ ...createEmptyPlan('2028-01-01', 'fixture'), unexpected: true }).success).toBe(false);
  });
});
