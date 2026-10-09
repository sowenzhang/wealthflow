import { openDB, type DBSchema } from 'idb';
import { planSchema, type Plan } from '../domain/plan';

export interface PlanRepository {
  load(): Promise<Plan | undefined>;
  save(plan: Plan): Promise<void>;
  replace(plan: Plan): Promise<void>;
}

export const DATABASE_VERSION = 1;
export class StorageError extends Error {}

interface WealthflowDatabase extends DBSchema {
  plans: { key: string; value: Plan };
}

export function createPlanRepository(databaseName = 'wealthflow'): PlanRepository {
  let expected: string | undefined;
  let loaded = false;
  const connect = () => new Promise<Awaited<ReturnType<typeof openDB<WealthflowDatabase>>>>((resolve, reject) => {
    let blocked = false;
    const opening = openDB<WealthflowDatabase>(databaseName, DATABASE_VERSION, {
      upgrade(database, oldVersion) {
        if (oldVersion === 0) database.createObjectStore('plans');
      },
      blocked() {
        blocked = true;
        reject(new StorageError('Local storage is blocked by another open tab. Close other Wealthflow tabs and reload. Saved data was not replaced.'));
      },
      blocking(_currentVersion, _blockedVersion, event) {
        if (event.target instanceof IDBDatabase) event.target.close();
      },
    });
    opening.then((database) => {
      if (blocked) database.close();
      else resolve(database);
    }, (cause: unknown) => {
      reject(cause instanceof DOMException && cause.name === 'VersionError'
        ? new StorageError('This browser database was created by a newer app. Use that version or restore a backup there; it has not been erased.')
        : cause);
    });
  });

  async function write(plan: Plan, replace: boolean) {
    const validated = planSchema.parse(plan);
    const fingerprint = JSON.stringify(validated);
    const database = await connect();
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
      const database = await connect();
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
