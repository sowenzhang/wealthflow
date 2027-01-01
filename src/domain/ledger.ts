import { z } from 'zod';
import { calendarDateSchema, type CalendarRecurrence } from './calendar';
import { checkedCash, parseCash } from './money';
import { recurrenceSchema } from './plan';

const identifier = z.string().trim().min(1).max(100);
const name = z.string().trim().min(1).max(80);
const utcTimestamp = z.iso.datetime().refine((value) => value.endsWith('Z'), 'Use a UTC timestamp.');
const amount = z.string().regex(/^(0|[1-9]\d*)\.\d{2}$/).refine((value) => {
  try { return parseCash(value) > 0; } catch { return false; }
}, 'Amount must be positive USD with two decimal places.');

const incomeNames = ['Salary', 'Rental income', 'Other income'] as const;
const expenseNames = [
  'Groceries', 'Dining', 'Housing', 'Home repairs', 'Utilities', 'Subscriptions', 'Transport',
  'Lodging', 'Shopping', 'Health', 'Education', 'Entertainment', 'Pets', 'Insurance', 'Gifts',
  'Rental property', 'Other',
] as const;

export const defaultCategories = [
  ...incomeNames.map((categoryName, index) => ({
    id: `default-income-${index + 1}`,
    name: categoryName,
    kind: 'income' as const,
    archived: false,
    displayOrder: index,
  })),
  ...expenseNames.map((categoryName, index) => ({
    id: `default-expense-${index + 1}`,
    name: categoryName,
    kind: 'expense' as const,
    archived: false,
    displayOrder: index,
  })),
];

export const categorySchema = z.strictObject({
  id: identifier,
  name,
  kind: z.enum(['income', 'expense']),
  archived: z.boolean(),
  displayOrder: z.number().int().min(0),
});

export const tagSchema = z.strictObject({
  id: identifier,
  name,
  kind: z.enum(['trip', 'project', 'vehicle', 'general']),
  archived: z.boolean(),
  startDate: calendarDateSchema.optional(),
  endDate: calendarDateSchema.optional(),
}).superRefine((tag, context) => {
  if (tag.startDate && tag.endDate && tag.endDate < tag.startDate) {
    context.addIssue({ code: 'custom', path: ['endDate'], message: 'Tag end date precedes its start date.' });
  }
});

const transactionFieldsSchema = z.strictObject({
  id: identifier,
  localDate: calendarDateSchema,
  type: z.enum(['income', 'expense', 'refund', 'transfer']),
  amount,
  categoryId: identifier.optional(),
  tagIds: z.array(identifier).max(100),
  revision: z.number().int().positive(),
  createdAt: utcTimestamp,
  updatedAt: utcTimestamp,
  note: z.string().trim().max(200).optional(),
  accountId: identifier.optional(),
  originalExpenseId: identifier.optional(),
  occurrenceId: identifier.optional(),
  splitGroupId: identifier.optional(),
});
const newTransactionSchema = transactionFieldsSchema.omit({ revision: true });

export const transactionSchema = transactionFieldsSchema.superRefine((transaction, context) => {
  if (transaction.type === 'transfer' && transaction.categoryId !== undefined) {
    context.addIssue({ code: 'custom', path: ['categoryId'], message: 'Transfers do not have a category.' });
  }
  if (transaction.type !== 'transfer' && transaction.categoryId === undefined) {
    context.addIssue({ code: 'custom', path: ['categoryId'], message: 'Choose a category for this entry.' });
  }
  if (transaction.type !== 'refund' && transaction.originalExpenseId !== undefined) {
    context.addIssue({ code: 'custom', path: ['originalExpenseId'], message: 'Only refunds can link to an expense.' });
  }
  if (new Set(transaction.tagIds).size !== transaction.tagIds.length) {
    context.addIssue({ code: 'custom', path: ['tagIds'], message: 'Choose each tag only once.' });
  }
});

export const preferenceSchema = z.strictObject({
  key: identifier,
  value: z.string().max(500),
});

const expectationRecurrenceSchema = recurrenceSchema
  .refine((recurrence) => recurrence.type !== 'per-paycheck', 'Choose a calendar schedule.')
  .transform((recurrence) => recurrence as CalendarRecurrence);

/** A rule that projects expected income or bills. It never records an actual entry by itself. */
export const expectationSchema = z.strictObject({
  id: identifier,
  name,
  type: z.enum(['income', 'expense']),
  amount,
  categoryId: identifier,
  recurrence: expectationRecurrenceSchema,
  endDate: calendarDateSchema.optional(),
  skippedDates: z.array(calendarDateSchema).max(1000),
  revision: z.number().int().positive(),
  createdAt: utcTimestamp,
  updatedAt: utcTimestamp,
}).superRefine((expectation, context) => {
  if (expectation.endDate && expectation.endDate < expectation.recurrence.anchorDate) {
    context.addIssue({ code: 'custom', path: ['endDate'], message: 'The end date precedes the first date.' });
  }
  if (new Set(expectation.skippedDates).size !== expectation.skippedDates.length) {
    context.addIssue({ code: 'custom', path: ['skippedDates'], message: 'Skip each date only once.' });
  }
});

export const ledgerDatasetSchema = z.strictObject({
  categories: z.array(categorySchema).max(1000),
  tags: z.array(tagSchema).max(1000),
  transactions: z.array(transactionSchema).max(100000),
  preferences: z.array(preferenceSchema).max(1000),
  expectations: z.array(expectationSchema).max(1000).optional(),
});

/** Parses a transaction's occurrence link into its expectation ID and nominal date, if it has that shape. */
export function parseOccurrenceLink(link: string): { expectationId: string; nominalDate: string } | undefined {
  try {
    const value: unknown = JSON.parse(link);
    if (Array.isArray(value) && value.length === 2 && typeof value[0] === 'string' && typeof value[1] === 'string' &&
        calendarDateSchema.safeParse(value[1]).success) {
      return { expectationId: value[0], nominalDate: value[1] };
    }
  } catch { /* Not an expectation link. */ }
  return undefined;
}

export type LedgerCategory = z.infer<typeof categorySchema>;
export type LedgerTag = z.infer<typeof tagSchema>;
export type LedgerTransaction = z.infer<typeof transactionSchema>;
export type LedgerPreference = z.infer<typeof preferenceSchema>;
export type LedgerExpectation = z.infer<typeof expectationSchema>;
export type LedgerDataset = z.infer<typeof ledgerDatasetSchema>;
export type NewLedgerTransaction = Omit<LedgerTransaction, 'revision'>;

export function normalizeLedgerAmount(input: string): string {
  let cents: number;
  try { cents = parseCash(input); }
  catch { throw new Error('Enter a positive USD amount with at most two decimal places.'); }
  if (cents <= 0) throw new Error('Amount must be greater than zero.');
  const exact = BigInt(cents);
  return `${exact / 100n}.${String(exact % 100n).padStart(2, '0')}`;
}

export function validateLedgerDataset(input: unknown): LedgerDataset {
  const dataset = ledgerDatasetSchema.parse(input);
  const categories = new Map<string, LedgerCategory>();
  const tags = new Set<string>();
  const transactions = new Map<string, LedgerTransaction>();
  const preferences = new Set<string>();

  for (const category of dataset.categories) {
    if (categories.has(category.id)) throw new Error('Category identifiers must be unique.');
    categories.set(category.id, category);
  }
  for (const tag of dataset.tags) {
    if (tags.has(tag.id)) throw new Error('Tag identifiers must be unique.');
    tags.add(tag.id);
  }
  for (const transaction of dataset.transactions) {
    if (transactions.has(transaction.id)) throw new Error('Transaction identifiers must be unique.');
    transactions.set(transaction.id, transaction);
    for (const tagId of transaction.tagIds) {
      if (!tags.has(tagId)) throw new Error('Transaction references a missing tag.');
    }
    if (transaction.type !== 'transfer') {
      const category = categories.get(transaction.categoryId!);
      if (!category) throw new Error('Transaction references a missing category.');
      const expectedKind = transaction.type === 'income' ? 'income' : 'expense';
      if (category.kind !== expectedKind) throw new Error('Transaction category has the wrong kind.');
    }
  }
  for (const transaction of transactions.values()) {
    if (transaction.originalExpenseId !== undefined &&
        transactions.get(transaction.originalExpenseId)?.type !== 'expense') {
      throw new Error('Refund references a missing expense.');
    }
  }
  for (const preference of dataset.preferences) {
    if (preferences.has(preference.key)) throw new Error('Preference keys must be unique.');
    preferences.add(preference.key);
  }
  const expectations = new Map<string, LedgerExpectation>();
  for (const expectation of dataset.expectations ?? []) {
    if (expectations.has(expectation.id)) throw new Error('Expected item identifiers must be unique.');
    expectations.set(expectation.id, expectation);
    const category = categories.get(expectation.categoryId);
    if (!category) throw new Error('Expected item references a missing category.');
    if (category.kind !== expectation.type) throw new Error('Expected item category has the wrong kind.');
  }
  const links = new Set<string>();
  for (const transaction of transactions.values()) {
    if (transaction.occurrenceId === undefined) continue;
    if (links.has(transaction.occurrenceId)) throw new Error('An expected occurrence is linked to more than one entry.');
    links.add(transaction.occurrenceId);
    const link = parseOccurrenceLink(transaction.occurrenceId);
    const expectation = link && expectations.get(link.expectationId);
    if (expectation && expectation.type !== transaction.type) throw new Error('A linked entry has a different type from its expected item.');
  }
  return dataset;
}

export function validateNewTransaction(input: unknown, dataset: LedgerDataset): NewLedgerTransaction {
  const transaction = newTransactionSchema.parse(input);
  if (transaction.type !== 'transfer') {
    const category = dataset.categories.find((entry) => entry.id === transaction.categoryId);
    if (category?.archived) throw new Error('Restore this archived category before assigning it to a new entry.');
  }
  const next = validateLedgerDataset({
    ...dataset,
    transactions: [...dataset.transactions.filter((entry) => entry.id !== transaction.id), { ...transaction, revision: 1 }],
  });
  if (!next.transactions.some((entry) => entry.id === transaction.id)) throw new Error('Transaction could not be validated.');
  return transaction;
}

export function calculateMonthTotals(dataset: LedgerDataset, month: string): {
  incomeCents: number;
  netExpenseCents: number;
  recordedNetCents: number;
  transactionCount: number;
} {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Choose a valid calendar month.');
  let income = 0n;
  let expenses = 0n;
  const transactions = dataset.transactions.filter((entry) => entry.localDate.startsWith(`${month}-`));
  for (const transaction of transactions) {
    const cents = BigInt(parseCash(transaction.amount));
    if (transaction.type === 'income') income += cents;
    else if (transaction.type === 'expense') expenses += cents;
    else if (transaction.type === 'refund') expenses -= cents;
  }
  const incomeCents = checkedCash(income);
  const netExpenseCents = checkedCash(expenses);
  return {
    incomeCents,
    netExpenseCents,
    recordedNetCents: checkedCash(income - expenses),
    transactionCount: transactions.length,
  };
}
