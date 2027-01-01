import {
  categorySchema, validateLedgerDataset, preferenceSchema, tagSchema, transactionSchema,
  type LedgerCategory, type LedgerDataset, type LedgerPreference, type LedgerTag, type LedgerTransaction, type NewLedgerTransaction,
} from '../domain/ledger';
import { ACTIVE_TRIP_KEY } from '../domain/ledgerReview';
import { connectDatabase, StorageError } from './database';

export interface TransactionRemoval { id: string; revision: number }
export type TransactionAddition = NewLedgerTransaction & { revision?: number };

export interface LedgerRepository {
  load(): Promise<LedgerDataset>;
  createTransaction(transaction: NewLedgerTransaction): Promise<LedgerTransaction>;
  updateTransaction(transaction: LedgerTransaction): Promise<LedgerTransaction>;
  deleteTransaction(id: string, revision: number): Promise<LedgerTransaction>;
  restoreTransaction(transaction: LedgerTransaction): Promise<LedgerTransaction>;
  /** Atomically removes rows at their expected revisions and adds replacements, e.g. for splits and their undo. */
  replaceTransactions(removals: TransactionRemoval[], additions: TransactionAddition[]): Promise<{ removed: LedgerTransaction[]; added: LedgerTransaction[] }>;
  createTag(tag: LedgerTag): Promise<LedgerTag>;
  saveTag(tag: LedgerTag): Promise<LedgerTag>;
  /** Permanently deletes a tag and removes it from every entry in one write; amounts and totals are unchanged. */
  deleteTag(tagId: string): Promise<{ untaggedEntries: number }>;
  saveCategory(category: LedgerCategory): Promise<LedgerCategory>;
  savePreference(preference: LedgerPreference): Promise<void>;
  takeLegacyPlanLanding(): Promise<boolean>;
  replaceDataset(dataset: LedgerDataset): Promise<void>;
}

const sameName = (first: string, second: string) => first.trim().toLocaleLowerCase() === second.trim().toLocaleLowerCase();

export function createLedgerRepository(databaseName = 'wealthflow', now: () => Date = () => new Date()): LedgerRepository {
  let observedGeneration: number | undefined;

  async function hasLinkedRefunds(store: { getAll(): Promise<LedgerTransaction[]> }, expenseId: string) {
    return (await store.getAll()).some((entry) => entry.originalExpenseId === expenseId);
  }

  async function checkGeneration(marker: { value: unknown } | undefined, action: string) {
    if (!marker || typeof marker.value !== 'number') throw new StorageError('Ledger generation marker is missing. Saved records were not changed.');
    if (observedGeneration === undefined) observedGeneration = marker.value;
    if (observedGeneration !== marker.value) {
      throw new StorageError(`The ledger was restored in another tab. Reload it before ${action}; your draft is still available.`);
    }
  }

  async function saveTag(tag: LedgerTag, mode: 'create' | 'update') {
    const validated = tagSchema.parse(tag);
    const database = await connectDatabase(databaseName);
    try {
      const transaction = database.transaction(['tags', 'metadata'], 'readwrite');
      const store = transaction.objectStore('tags');
      await checkGeneration(await transaction.objectStore('metadata').get('generation'), 'saving');
      const all = await store.getAll();
      const existing = all.find((entry) => entry.id === validated.id);
      if (mode === 'create' && existing) throw new StorageError('This tag already exists. Reload the ledger before saving.');
      if (mode === 'update' && !existing) throw new StorageError('This tag no longer exists. Reload the ledger.');
      // Only a new or changed name must be unique, so older duplicates can still be archived or restored.
      if ((!existing || !sameName(existing.name, validated.name)) &&
          all.some((entry) => entry.id !== validated.id && sameName(entry.name, validated.name))) {
        throw new StorageError(`A tag named ${validated.name} already exists.`);
      }
      await store.put(validated);
      await transaction.done;
      return validated;
    } finally { database.close(); }
  }

  async function load() {
    const database = await connectDatabase(databaseName);
    try {
      const transaction = database.transaction(['categories', 'tags', 'transactions', 'preferences', 'metadata'], 'readonly');
      const [categories, tags, transactions, preferences, marker] = await Promise.all([
        transaction.objectStore('categories').getAll(),
        transaction.objectStore('tags').getAll(),
        transaction.objectStore('transactions').getAll(),
        transaction.objectStore('preferences').getAll(),
        transaction.objectStore('metadata').get('generation'),
        transaction.done,
      ]);
      if (!marker || typeof marker.value !== 'number') throw new StorageError('Ledger generation marker is missing. Saved records were not changed; export or restore a valid backup.');
      observedGeneration = marker.value;
      categories.sort((first, second) => first.kind === second.kind
        ? first.displayOrder - second.displayOrder
        : first.kind === 'income' ? -1 : 1);
      return validateLedgerDataset({ categories, tags, transactions, preferences });
    } finally { database.close(); }
  }

  async function writeTransaction(input: unknown, mode: 'create' | 'update' | 'restore'): Promise<LedgerTransaction> {
    const database = await connectDatabase(databaseName);
    try {
      const stores = ['transactions', 'categories', 'tags', 'metadata'] as const;
      const transaction = database.transaction(stores, 'readwrite');
      const transactionStore = transaction.objectStore('transactions');
      const categoryStore = transaction.objectStore('categories');
      const tagStore = transaction.objectStore('tags');
      const metadataStore = transaction.objectStore('metadata');
      const current = await metadataStore.get('generation');
      if (!current || typeof current.value !== 'number') throw new StorageError('Ledger generation marker is missing. Saved records were not changed.');
      if (observedGeneration === undefined) observedGeneration = current.value;
      if (observedGeneration !== current.value) {
        throw new StorageError('The ledger was restored in another tab. Reload it before saving; your draft is still available.');
      }

      const parsed = transactionSchema.parse(input);
      const existing = await transactionStore.get(parsed.id);
      if (mode === 'create' && existing) throw new StorageError('This transaction already exists. Reload the ledger before saving.');
      if (mode === 'restore' && existing) throw new StorageError('This transaction already exists. Undo is no longer available.');
      if (mode === 'update' && (!existing || existing.revision !== parsed.revision)) {
        throw new StorageError('This transaction changed in another tab. Reload before saving; your draft is still available.');
      }

      if (parsed.type !== 'transfer') {
        const category = await categoryStore.get(parsed.categoryId!);
        if (!category) throw new StorageError('Choose an existing category before saving this entry.');
        const expectedKind = parsed.type === 'income' ? 'income' : 'expense';
        if (category.kind !== expectedKind) throw new StorageError('Choose a category matching this entry type.');
        if (category.archived && !(mode === 'restore' || (mode === 'update' && existing?.categoryId === category.id))) {
          throw new StorageError('Restore this archived category before assigning it to a new entry.');
        }
      }
      for (const tagId of parsed.tagIds) {
        if (!await tagStore.get(tagId)) throw new StorageError('A selected tag no longer exists. Reload the ledger and try again.');
      }
      if (parsed.originalExpenseId !== undefined &&
          (await transactionStore.get(parsed.originalExpenseId))?.type !== 'expense') {
        throw new StorageError('The linked expense no longer exists. Reload the ledger and try again.');
      }

      if (mode === 'update' && existing?.type === 'expense' && parsed.type !== 'expense' &&
          await hasLinkedRefunds(transactionStore, parsed.id)) {
        throw new StorageError('Refunds are linked to this expense. Keep it as an expense, or change those refunds first.');
      }

      const saved = mode === 'update'
        ? transactionSchema.parse({ ...parsed, revision: existing!.revision + 1, createdAt: existing!.createdAt, updatedAt: now().toISOString() })
        : transactionSchema.parse({ ...parsed, revision: mode === 'restore' ? parsed.revision + 1 : 1 });
      if (mode === 'create') await transactionStore.add(saved);
      else await transactionStore.put(saved);
      await transaction.done;
      return saved;
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'QuotaExceededError') {
        throw new StorageError('Local storage is full. The entry was not saved; keep the draft and export a backup before retrying.');
      }
      throw cause;
    } finally { database.close(); }
  }

  return {
    load,
    createTransaction: (transaction) => writeTransaction({ ...transaction, revision: 1 }, 'create'),
    updateTransaction: (transaction) => writeTransaction(transaction, 'update'),
    async deleteTransaction(id, revision) {
      const database = await connectDatabase(databaseName);
      try {
        const transaction = database.transaction(['transactions', 'metadata'], 'readwrite');
        const store = transaction.objectStore('transactions');
        const current = await transaction.objectStore('metadata').get('generation');
        if (!current || typeof current.value !== 'number') throw new StorageError('Ledger generation marker is missing. Saved records were not changed.');
        if (observedGeneration === undefined) observedGeneration = current.value;
        if (observedGeneration !== current.value) {
          throw new StorageError('The ledger was restored in another tab. Reload it before changing entries.');
        }
        const existing = await store.get(id);
        if (!existing || existing.revision !== revision) {
          throw new StorageError('This transaction changed in another tab. Reload before deleting it.');
        }
        if (existing.type === 'expense' && await hasLinkedRefunds(store, id)) {
          throw new StorageError('Refunds are linked to this expense. Delete or change those refunds before deleting it.');
        }
        await store.delete(id);
        await transaction.done;
        return existing;
      } finally { database.close(); }
    },
    restoreTransaction: (transaction) => writeTransaction(transaction, 'restore'),
    async replaceTransactions(removals, additions) {
      const database = await connectDatabase(databaseName);
      try {
        const transaction = database.transaction(['transactions', 'categories', 'tags', 'metadata'], 'readwrite');
        const store = transaction.objectStore('transactions');
        await checkGeneration(await transaction.objectStore('metadata').get('generation'), 'changing entries');
        const removed: LedgerTransaction[] = [];
        for (const removal of removals) {
          const existing = await store.get(removal.id);
          if (!existing || existing.revision !== removal.revision) {
            throw new StorageError('An entry changed in another tab. Reload before trying again; nothing was changed.');
          }
          removed.push(existing);
        }
        const removedIds = new Set(removed.map((entry) => entry.id));
        const addedIds = new Set(additions.map((entry) => entry.id));
        const remaining = (await store.getAll()).filter((entry) => !removedIds.has(entry.id));
        for (const entry of remaining) {
          if (entry.originalExpenseId && removedIds.has(entry.originalExpenseId) && !addedIds.has(entry.originalExpenseId)) {
            throw new StorageError('Refunds are linked to this expense. Change those refunds first; nothing was changed.');
          }
        }
        // Rows being replaced may keep an archived category they already used.
        const inheritedCategories = new Set(removed.map((entry) => entry.categoryId).filter(Boolean));
        const added: LedgerTransaction[] = [];
        for (const addition of additions) {
          const saved = transactionSchema.parse({ ...addition, revision: (addition.revision ?? 0) + 1 });
          if (!removedIds.has(saved.id) && await store.get(saved.id)) throw new StorageError('This entry already exists. Reload the ledger.');
          if (saved.type !== 'transfer') {
            const category = await transaction.objectStore('categories').get(saved.categoryId!);
            if (!category || category.kind !== (saved.type === 'income' ? 'income' : 'expense')) {
              throw new StorageError('Choose an existing category matching this entry type.');
            }
            if (category.archived && !inheritedCategories.has(category.id)) {
              throw new StorageError('Restore this archived category before assigning it to a new entry.');
            }
          }
          for (const tagId of saved.tagIds) {
            if (!await transaction.objectStore('tags').get(tagId)) throw new StorageError('A selected tag no longer exists. Reload the ledger and try again.');
          }
          if (saved.originalExpenseId !== undefined) {
            const target = additions.find((entry) => entry.id === saved.originalExpenseId) ??
              remaining.find((entry) => entry.id === saved.originalExpenseId);
            if (target?.type !== 'expense') throw new StorageError('The linked expense no longer exists. Reload the ledger and try again.');
          }
          added.push(saved);
        }
        for (const entry of removed) await store.delete(entry.id);
        for (const entry of added) await store.put(entry);
        await transaction.done;
        return { removed, added };
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === 'QuotaExceededError') {
          throw new StorageError('Local storage is full. Nothing was changed; export a backup before retrying.');
        }
        throw cause;
      } finally { database.close(); }
    },
    createTag: (tag) => saveTag(tag, 'create'),
    saveTag: (tag) => saveTag(tag, 'update'),
    async deleteTag(tagId) {
      const database = await connectDatabase(databaseName);
      try {
        const transaction = database.transaction(['tags', 'transactions', 'preferences', 'metadata'], 'readwrite');
        await checkGeneration(await transaction.objectStore('metadata').get('generation'), 'deleting tags');
        const tags = transaction.objectStore('tags');
        if (!await tags.get(tagId)) throw new StorageError('This tag no longer exists. Reload the ledger.');
        const entries = transaction.objectStore('transactions');
        const tagged = (await entries.getAll()).filter((entry) => entry.tagIds.includes(tagId));
        const updatedAt = now().toISOString();
        for (const entry of tagged) {
          await entries.put(transactionSchema.parse({
            ...entry, tagIds: entry.tagIds.filter((id) => id !== tagId), revision: entry.revision + 1, updatedAt,
          }));
        }
        const preferences = transaction.objectStore('preferences');
        const trip = await preferences.get(ACTIVE_TRIP_KEY);
        if (trip?.value.split('|')[0] === tagId) await preferences.delete(ACTIVE_TRIP_KEY);
        await tags.delete(tagId);
        await transaction.done;
        return { untaggedEntries: tagged.length };
      } finally { database.close(); }
    },
    async saveCategory(category) {
      const validated = categorySchema.parse(category);
      const database = await connectDatabase(databaseName);
      try {
        const transaction = database.transaction(['categories', 'metadata'], 'readwrite');
        const store = transaction.objectStore('categories');
        await checkGeneration(await transaction.objectStore('metadata').get('generation'), 'changing categories');
        const all = await store.getAll();
        const existing = all.find((entry) => entry.id === validated.id);
        if (existing && existing.kind !== validated.kind) throw new StorageError('A category cannot switch between income and expense.');
        if ((!existing || !sameName(existing.name, validated.name)) &&
            all.some((entry) => entry.id !== validated.id && entry.kind === validated.kind && sameName(entry.name, validated.name))) {
          throw new StorageError(`Another ${validated.kind} category is already named ${validated.name}.`);
        }
        if (validated.archived && !all.some((entry) => entry.id !== validated.id && entry.kind === validated.kind && !entry.archived)) {
          throw new StorageError(`Keep at least one active ${validated.kind} category.`);
        }
        await store.put(validated);
        await transaction.done;
        return validated;
      } finally { database.close(); }
    },
    async savePreference(preference) {
      const validated = preferenceSchema.parse(preference);
      const database = await connectDatabase(databaseName);
      try {
        const transaction = database.transaction(['preferences', 'metadata'], 'readwrite');
        const marker = await transaction.objectStore('metadata').get('generation');
        if (!marker || typeof marker.value !== 'number') throw new StorageError('Ledger generation marker is missing. Saved records were not changed.');
        if (observedGeneration === undefined) observedGeneration = marker.value;
        if (observedGeneration !== marker.value) {
          throw new StorageError('The ledger was restored in another tab. Reload it before changing settings.');
        }
        await transaction.objectStore('preferences').put(validated);
        await transaction.done;
      } finally { database.close(); }
    },
    async takeLegacyPlanLanding() {
      const database = await connectDatabase(databaseName);
      try {
        const transaction = database.transaction('metadata', 'readwrite');
        const store = transaction.objectStore('metadata');
        const landing = await store.get('legacyPlanLanding');
        if (landing?.value !== true) {
          await transaction.done;
          return false;
        }
        await store.put({ key: 'legacyPlanLanding', value: false });
        await transaction.done;
        return true;
      } finally { database.close(); }
    },
    async replaceDataset(dataset) {
      const validated = validateLedgerDataset(dataset);
      const database = await connectDatabase(databaseName);
      try {
        const stores = ['categories', 'tags', 'transactions', 'preferences', 'metadata'] as const;
        const transaction = database.transaction(stores, 'readwrite');
        const metadata = transaction.objectStore('metadata');
        const marker = await metadata.get('generation');
        if (!marker || typeof marker.value !== 'number') throw new StorageError('Ledger generation marker is missing. Saved records were not changed.');
        if (observedGeneration !== undefined && observedGeneration !== marker.value) {
          throw new StorageError('The ledger changed in another tab. Reload it before restoring a backup.');
        }
        await Promise.all([
          transaction.objectStore('categories').clear(),
          transaction.objectStore('tags').clear(),
          transaction.objectStore('transactions').clear(),
          transaction.objectStore('preferences').clear(),
        ]);
        for (const category of validated.categories) await transaction.objectStore('categories').put(category);
        for (const tag of validated.tags) await transaction.objectStore('tags').put(tag);
        for (const entry of validated.transactions) await transaction.objectStore('transactions').put(entry);
        for (const preference of validated.preferences) await transaction.objectStore('preferences').put(preference);
        await metadata.put({ key: 'generation', value: marker.value + 1 });
        await transaction.done;
        observedGeneration = marker.value + 1;
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === 'QuotaExceededError') {
          throw new StorageError('Local storage is full. The backup was not restored; existing ledger data is unchanged.');
        }
        throw cause;
      } finally { database.close(); }
    },
  };
}
