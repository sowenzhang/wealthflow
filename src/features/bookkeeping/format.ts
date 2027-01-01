import type { LedgerDataset, LedgerTransaction } from '../../domain/ledger';
import { formatCash } from '../../domain/money';

export function formatMonth(month: string, style: 'long' | 'short' = 'long') {
  const [year, value] = month.split('-').map(Number);
  return new Intl.DateTimeFormat(undefined, { month: style, year: 'numeric' }).format(new Date(year, value - 1, 1));
}

export function formatDay(date: string) {
  const [year, month, day] = date.split('-').map(Number);
  return new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric' }).format(new Date(year, month - 1, day));
}

/** Signed amount with an explicit minus sign so meaning never depends on colour alone. */
export function formatSigned(cents: number) {
  return cents < 0 ? `−${formatCash(-cents)}` : formatCash(cents);
}

export function transactionLabel(transaction: LedgerTransaction, dataset: LedgerDataset) {
  if (transaction.note) return transaction.note;
  if (transaction.type === 'transfer') return 'Transfer';
  return dataset.categories.find((category) => category.id === transaction.categoryId)?.name ?? 'Entry';
}

export function signFor(transaction: LedgerTransaction) {
  if (transaction.type === 'income' || transaction.type === 'refund') return '+';
  if (transaction.type === 'expense') return '−';
  return '';
}
