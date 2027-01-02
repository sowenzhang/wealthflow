import { useEffect, useState, type FormEvent } from 'react';
import type { LedgerCategory, LedgerDataset, LedgerTag } from '../../domain/ledger';

type Editable = { type: 'category'; item: LedgerCategory } | { type: 'tag'; item: LedgerTag };

const tagKinds: Record<LedgerTag['kind'], string> = { trip: 'Trip', project: 'Project', vehicle: 'Vehicle', general: 'General' };

export function LedgerManagement({ ledger, busy, onSaveCategory, onSaveTag, onDeleteTag, onDraftChange }: {
  ledger: LedgerDataset;
  busy: boolean;
  onSaveCategory: (category: LedgerCategory) => Promise<boolean>;
  onSaveTag: (tag: LedgerTag) => Promise<boolean>;
  onDeleteTag: (tag: LedgerTag) => Promise<boolean>;
  onDraftChange: (dirty: boolean) => void;
}) {
  const [renaming, setRenaming] = useState<string>();
  const [confirmingDelete, setConfirmingDelete] = useState<string>();
  const [draftName, setDraftName] = useState('');
  const [newName, setNewName] = useState('');
  const [newKind, setNewKind] = useState<'expense' | 'income'>('expense');
  const hasDraft = Boolean(renaming || newName);
  useEffect(() => { onDraftChange(hasDraft); }, [hasDraft, onDraftChange]);
  useEffect(() => () => onDraftChange(false), [onDraftChange]);

  async function save(target: Editable, changes: { name?: string; archived?: boolean }) {
    const ok = target.type === 'category'
      ? await onSaveCategory({ ...target.item, ...changes })
      : await onSaveTag({ ...target.item, ...changes });
    if (ok) setRenaming(undefined);
  }

  async function addCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!newName.trim()) return;
    const order = Math.max(-1, ...ledger.categories.filter((category) => category.kind === newKind).map((category) => category.displayOrder)) + 1;
    if (await onSaveCategory({ id: crypto.randomUUID(), name: newName.trim(), kind: newKind, archived: false, displayOrder: order })) setNewName('');
  }

  function row(target: Editable, detail: string) {
    const { item } = target;
    const key = `${target.type}-${item.id}`;
    const usage = ledger.transactions.filter((entry) => target.type === 'category'
      ? entry.categoryId === item.id : entry.tagIds.includes(item.id)).length;
    return <li key={key} className="manage-row">
      {renaming === key ? <form className="manage-rename" onSubmit={(event) => { event.preventDefault(); void save(target, { name: draftName.trim() }); }}
        onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); setRenaming(undefined); } }}>
        <label htmlFor={`rename-${key}`} className="visually-hidden">New name for {item.name}</label>
        <input id={`rename-${key}`} autoFocus maxLength={80} required value={draftName} disabled={busy} onChange={(event) => setDraftName(event.target.value)} />
        <button type="submit" disabled={busy || !draftName.trim()}>Save name</button>
        <button type="button" className="secondary" disabled={busy} onClick={() => setRenaming(undefined)}>Cancel</button>
      </form> : <div className="manage-name">
        <strong>{item.name}</strong>
        <span>{detail} · {usage} {usage === 1 ? 'entry' : 'entries'}{item.archived ? ' · Archived' : ''}</span>
      </div>}
      {confirmingDelete === key && target.type === 'tag' ? <div className="manage-confirm" role="group" aria-label={`Delete ${item.name}`}
        onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); setConfirmingDelete(undefined); } }}>
        <p>Delete {item.name} permanently? {usage > 0
          ? `It will be removed from ${usage} ${usage === 1 ? 'entry' : 'entries'}. Their amounts and totals stay the same.`
          : 'No entries use it.'} This cannot be undone.</p>
        <div className="row-actions">
          <button type="button" className="danger" disabled={busy} onClick={() => void onDeleteTag(target.item).then((ok) => { if (ok) setConfirmingDelete(undefined); })}>Delete permanently</button>
          <button type="button" className="secondary" disabled={busy} autoFocus onClick={() => setConfirmingDelete(undefined)}>Keep tag</button>
        </div>
      </div> : renaming !== key && <div className="row-actions">
        <button type="button" className="secondary" disabled={busy} aria-label={`Rename ${item.name}`}
          onClick={() => { setConfirmingDelete(undefined); setRenaming(key); setDraftName(item.name); }}>Rename</button>
        <button type="button" className="secondary" disabled={busy} aria-label={`${item.archived ? 'Restore' : 'Archive'} ${item.name}`}
          onClick={() => void save(target, { archived: !item.archived })}>{item.archived ? 'Restore' : 'Archive'}</button>
        {target.type === 'tag' && <button type="button" className="secondary" disabled={busy} aria-label={`Delete ${item.name}`}
          onClick={() => { setRenaming(undefined); setConfirmingDelete(key); }}>Delete</button>}
      </div>}
    </li>;
  }

  return <section className="ledger-management" aria-labelledby="manage-title">
    <h2 id="manage-title">Categories and tags</h2>
    <p className="field-help">Renaming keeps every past entry linked. Archiving hides a category or tag from new entries; past entries and totals keep it. Deleting a tag removes it from its entries without changing any amounts.</p>
    <h3>Expense categories</h3>
    <ul className="manage-list">{ledger.categories.filter((category) => category.kind === 'expense').map((item) => row({ type: 'category', item }, 'Expense'))}</ul>
    <h3>Income categories</h3>
    <ul className="manage-list">{ledger.categories.filter((category) => category.kind === 'income').map((item) => row({ type: 'category', item }, 'Income'))}</ul>
    <form className="tag-form" onSubmit={(event) => void addCategory(event)}>
      <label htmlFor="new-category-name">New category name
        <input id="new-category-name" maxLength={80} value={newName} disabled={busy} onChange={(event) => setNewName(event.target.value)} />
      </label>
      <label htmlFor="new-category-kind">Kind
        <select id="new-category-kind" value={newKind} disabled={busy} onChange={(event) => setNewKind(event.target.value === 'income' ? 'income' : 'expense')}>
          <option value="expense">Expense</option><option value="income">Income</option>
        </select>
      </label>
      <button type="submit" disabled={busy || !newName.trim()}>Add category</button>
    </form>
    <h3>Tags</h3>
    {ledger.tags.length === 0 ? <p className="empty-state">No tags yet. Create one from the Trips section in Bookkeeping.</p> :
      <ul className="manage-list">{ledger.tags.map((item) => row({ type: 'tag', item }, tagKinds[item.kind]))}</ul>}
  </section>;
}
