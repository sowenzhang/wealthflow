import { planSchema, type Plan } from '../domain/plan';
import { connectDatabase, StorageError } from './database';

export { DATABASE_VERSION, StorageError } from './database';

export interface PlanRepository {
  load(): Promise<Plan | undefined>;
  save(plan: Plan): Promise<void>;
  replace(plan: Plan): Promise<void>;
}

export function createPlanRepository(databaseName = 'wealthflow'): PlanRepository {
  let expected: string | undefined;
  let loaded = false;

  async function write(plan: Plan, replace: boolean) {
    const validated = planSchema.parse(plan);
    const fingerprint = JSON.stringify(validated);
    const database = await connectDatabase(databaseName);
    try {
      const transaction = database.transaction('plans', 'readwrite');
      const operation = async () => {
        const existing = await transaction.store.get('baseline');
        if (!replace) {
          const result = existing === undefined ? undefined : planSchema.safeParse(existing);
          if (result && !result.success) {
            throw new StorageError('Saved data is incompatible or damaged. Restore a valid backup or reset explicitly; it was not replaced.');
          }
          const current = result?.success ? JSON.stringify(result.data) : undefined;
          if ((!loaded && existing !== undefined) || (loaded && current !== expected)) {
            throw new StorageError('Another tab changed the saved plan. Reload before saving; your last saved data has not been overwritten.');
          }
        }
        await transaction.store.put(validated, 'baseline');
      };
      await Promise.all([operation(), transaction.done]);
      expected = fingerprint;
      loaded = true;
    } finally { database.close(); }
  }

  return {
    async load() {
      const database = await connectDatabase(databaseName);
      try {
        const value = await database.get('plans', 'baseline');
        if (value === undefined) {
          expected = undefined;
          loaded = true;
          return undefined;
        }
        const result = planSchema.safeParse(value);
        if (!result.success) {
          throw new StorageError('Saved data is incompatible or damaged. It has not been replaced. Restore a valid Wealthflow backup.');
        }
        expected = JSON.stringify(result.data);
        loaded = true;
        return result.data;
      } finally {
        database.close();
      }
    },
    save: (plan) => write(plan, false),
    replace: (plan) => write(plan, true),
  };
}
