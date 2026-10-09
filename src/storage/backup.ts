import { z } from 'zod';
import { CALCULATION_VERSION, planSchema, type Plan } from '../domain/plan';
import type { PlanRepository } from './repository';

export const MAX_BACKUP_BYTES = 5 * 1024 * 1024;

const backupSchema = z.strictObject({
  format: z.literal('wealthflow-backup'),
  backupVersion: z.literal(1),
  calculationVersion: z.enum(['scaffold-1', 'income-1', CALCULATION_VERSION]),
  exportedAt: z.iso.datetime(),
  plan: planSchema,
});

export function serializeBackup(plan: Plan, exportedAt: string): string {
  const text = JSON.stringify(backupSchema.parse({
    format: 'wealthflow-backup',
    backupVersion: 1,
    calculationVersion: CALCULATION_VERSION,
    exportedAt,
    plan,
  }), null, 2);
  if (new TextEncoder().encode(text).length > MAX_BACKUP_BYTES) {
    throw new Error('This plan exceeds the 5 MB backup limit. No file was exported.');
  }
  return text;
}

export function parseBackup(text: string): Plan {
  if (new TextEncoder().encode(text).length > MAX_BACKUP_BYTES) {
    throw new Error('Choose a Wealthflow JSON backup smaller than 5 MB.');
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON. Your current plan has not changed.');
  }
  const result = backupSchema.safeParse(value);
  if (!result.success) {
    throw new Error('This is not a supported Wealthflow backup, or its data is invalid. Your current plan has not changed.');
  }
  return result.data.plan;
}

export async function restoreBackup(text: string, repository: PlanRepository): Promise<Plan> {
  const plan = parseBackup(text);
  await repository.replace(plan);
  return plan;
}
