import { useEffect, useRef, useState } from 'react';
import type { LedgerDataset, LedgerTransaction } from '../../domain/ledger';
import { parseAmountExpression, validateSplit, type SplitPartInput } from '../../domain/ledgerReview';
import { formatCash, parseCash } from '../../domain/money';
import { transactionLabel } from './format';

export function SplitEditor({ ledger, original, busy, onSave, onCancel }: {
  ledger: LedgerDataset;
  original: LedgerTransaction;
  busy: boolean;
  onSave: (parts: SplitPartInput[], amounts: string[]) => void;
  onCancel: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const [parts, setParts] = useState<SplitPartInput[]>(() => [
    { amount: original.amount, categoryId: original.categoryId!, tagIds: original.tagIds, note: original.note ?? '' },
    { amount: '', categoryId: original.categoryId!, tagIds: original.tagIds, note: original.note ?? '' },
  ]);
  const kind = original.type === 'income' ? 'income' : 'expense';
  const categories = ledger.categories.filter((category) => category.kind === kind &&
    (!category.archived || category.id === original.categoryId));
  const tags = ledger.tags.filter((tag) => !tag.archived || original.tagIds.includes(tag.id));
  let assigned = 0n;
  let invalidPart = false;
  for (const part of parts) {
    try { assigned += BigInt(parseCash(parseAmountExpression(part.amount))); } catch { invalidPart = true; }
  }
  const remaining = BigInt(parseCash(original.amount)) - assigned;
  let error = '';
  let amounts: string[] = [];
  try { amounts = validateSplit(original, parts); } catch (cause) { error = cause instanceof Error ? cause.message : 'Check the parts.'; }
  const label = transactionLabel(original, ledger);
  const change = (index: number, next: Partial<SplitPartInput>) =>
    setParts((current) => current.map((part, position) => position === index ? { ...part, ...next } : part));

  return <form className="split-editor" aria-labelledby="split-title" onSubmit={(event) => {
    event.preventDefault();
    if (!error) onSave(parts, amounts);
  }} onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onCancel(); } }}>
    <h2 id="split-title" ref={heading} tabIndex={-1}>Split {label}</h2>
    <p className="field-help">The original {formatCash(parseCash(original.amount))} entry on {original.localDate} is replaced by these parts, so it never counts twice. Tag one part with a trip to separate the trip portion.</p>
    {parts.map((part, index) => <fieldset key={index} className="split-part">
      <legend>Part {index + 1}</legend>
      <label htmlFor={`split-amount-${index}`}>Amount (USD)
        <input id={`split-amount-${index}`} inputMode="decimal" autoComplete="off" value={part.amount} disabled={busy}
          onChange={(event) => change(index, { amount: event.target.value })} />
      </label>
      <label htmlFor={`split-category-${index}`}>Category
        <select id={`split-category-${index}`} value={part.categoryId} disabled={busy} onChange={(event) => change(index, { categoryId: event.target.value })}>
          {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
        </select>
      </label>
      <label htmlFor={`split-note-${index}`} className="split-note">Description (optional)
        <input id={`split-note-${index}`} maxLength={200} value={part.note ?? ''} disabled={busy} onChange={(event) => change(index, { note: event.target.value })} />
      </label>
      {tags.length > 0 && <div className="ledger-tags" role="group" aria-label={`Part ${index + 1} tags`}>
        {tags.map((tag) => <label key={tag.id} className="check-label">
          <input type="checkbox" checked={part.tagIds.includes(tag.id)} disabled={busy} onChange={(event) => change(index, {
            tagIds: event.target.checked ? [...part.tagIds, tag.id] : part.tagIds.filter((id) => id !== tag.id),
          })} />
          <span>{tag.name}</span>
        </label>)}
      </div>}
      {parts.length > 2 && <button type="button" className="text-button" disabled={busy} onClick={() =>
        setParts((current) => current.filter((_, position) => position !== index))}>Remove part {index + 1}</button>}
    </fieldset>)}
    <p className={remaining === 0n && !invalidPart ? 'ledger-status' : 'field-help'} aria-live="polite">
      {invalidPart ? 'Enter a positive amount for every part.' : remaining === 0n ? 'Parts match the original amount.'
        : remaining > 0n ? `${formatCash(Number(remaining))} left to assign.` : `Parts exceed the original by ${formatCash(Number(-remaining))}.`}
    </p>
    <div className="actions">
      <button type="submit" disabled={busy || Boolean(error)}>Save split</button>
      <button type="button" className="secondary" disabled={busy || parts.length >= 20} onClick={() =>
        setParts((current) => [...current, { amount: '', categoryId: original.categoryId!, tagIds: original.tagIds, note: original.note ?? '' }])}>Add part</button>
      <button type="button" className="secondary" disabled={busy} onClick={onCancel}>Cancel split</button>
    </div>
  </form>;
}
