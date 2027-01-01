import { openDB, type DBSchema } from 'idb';
import { defaultCategories, type LedgerCategory, type LedgerExpectation, type LedgerPreference, type LedgerTag, type LedgerTransaction } from '../domain/ledger';
import { type Plan } from '../domain/plan';

export const DATABASE_VERSION = 3;

interface WealthflowDatabase extends DBSchema {
  plans: { key: string; value: Plan };
  transactions: {
    key: string;
    value: LedgerTransaction;
    indexes: {
      'by-local-date': string;
      'by-category': string;
      'by-tags': string;
    };
  };
  categories: { key: string; value: LedgerCategory };
  tags: { key: string; value: LedgerTag };
  preferences: { key: string; value: LedgerPreference };
  expectations: { key: string; value: LedgerExpectation };
  metadata: { key: string; value: { key: string; value: number | boolean } };
}

export class StorageError extends Error {}

export function connectDatabase(databaseName = 'wealthflow') {
  return new Promise<Awaited<ReturnType<typeof openDB<WealthflowDatabase>>>>((resolve, reject) => {
    let blocked = false;
    const opening = openDB<WealthflowDatabase>(databaseName, DATABASE_VERSION, {
      upgrade(database, oldVersion, _newVersion, transaction) {
        if (oldVersion === 0 && !database.objectStoreNames.contains('plans')) {
          database.createObjectStore('plans');
        }
        if (oldVersion < 2) {
          const transactions = database.createObjectStore('transactions', { keyPath: 'id' });
          transactions.createIndex('by-local-date', 'localDate');
          transactions.createIndex('by-category', 'categoryId');
          transactions.createIndex('by-tags', 'tagIds', { multiEntry: true });
          const categories = database.createObjectStore('categories', { keyPath: 'id' });
          database.createObjectStore('tags', { keyPath: 'id' });
          database.createObjectStore('preferences', { keyPath: 'key' });
          database.createObjectStore('metadata', { keyPath: 'key' });
          for (const category of defaultCategories) categories.put(category);
          transaction.objectStore('metadata').put({ key: 'generation', value: 1 });
          if (oldVersion === 1) transaction.objectStore('metadata').put({ key: 'legacyPlanLanding', value: true });
        }
        if (oldVersion < 3) database.createObjectStore('expectations', { keyPath: 'id' });
      },
      blocked() {
        blocked = true;
        reject(new StorageError('Database upgrade is blocked by another open Wealthflow tab. Save work and close the other tabs, then reload. Saved data was not replaced.'));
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
}

export type { WealthflowDatabase };
