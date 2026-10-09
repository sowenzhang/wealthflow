import { useEffect, useRef, useState, type FormEvent } from 'react';
import { accountIsReferenced, deleteAccount, upsertAccount } from '../domain/changes';
import { cashInput, formatCash, parseCash, PlanInputError } from '../domain/money';
import type { Account, Plan } from '../domain/plan';
import { formatDate, saveError, type SavePlan } from './shared';

const accountKinds = [
  { value: 'spendable', label: 'Spendable / checking' },
  { value: 'savings', label: 'Savings' },
  { value: 'brokerage', label: 'Brokerage' },
  { value: '529', label: '529' },
  { value: 'other-savings', label: 'Other savings goal' },
] as const;

function AccountForm({ plan, account, busy, save, close }: {
  plan: Plan; account: Account | null; busy: boolean; save: SavePlan; close: () => void;
}) {
  const [name, setName] = useState(account?.name ?? '');
  const [kind, setKind] = useState<Account['kind']>(account?.kind ??
    (plan.accounts.some((entry) => entry.kind === 'spendable') ? 'savings' : 'spendable'));
  const [amount, setAmount] = useState(cashInput(account?.startingCashCents ?? 0));
  const [date, setDate] = useState(account?.snapshotDate ?? plan.asOfDate);
  const [error, setError] = useState('');
  const nameInput = useRef<HTMLInputElement>(null);
  useEffect(() => { nameInput.current?.focus(); }, []);
  const invalid = { 'aria-invalid': Boolean(error), 'aria-describedby': error ? 'account-error' : undefined };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    try {
      const latest = account ? plan.accounts.find((entry) => entry.accountId === account.accountId) : undefined;
      if (account && !latest) throw new PlanInputError('This account was removed. Cancel this editor and choose an existing account.');
      const next = upsertAccount(plan, {
        accountId: account?.accountId ?? crypto.randomUUID(),
        name, kind, startingCashCents: parseCash(amount), snapshotDate: date,
        startingHoldings: latest?.startingHoldings ?? [],
      });
      await save(next, 'Account saved on this device.');
      close();
    } catch (cause) { setError(saveError(cause)); }
  }

  return (
    <form className="editor" onSubmit={(event) => void submit(event)} aria-labelledby="account-form-title">
      <h2 id="account-form-title">{account ? 'Edit account' : 'Add account'}</h2>
      <fieldset disabled={busy}>
        <div className="form-grid">
          <div><label htmlFor="account-name">Account name</label>
            <input id="account-name" ref={nameInput} value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} {...invalid} /></div>
          <div><label htmlFor="account-kind">Account type</label>
            <select id="account-kind" value={kind} {...invalid} onChange={(event) => {
              const selected = accountKinds.find((entry) => entry.value === event.target.value);
              if (selected) setKind(selected.value);
            }}>{accountKinds.map((entry) => <option key={entry.value} value={entry.value}>{entry.label}</option>)}</select></div>
          <div><label htmlFor="account-cash">Starting cash (USD)</label>
            <input id="account-cash" inputMode="decimal" value={amount} required onChange={(event) => setAmount(event.target.value)} {...invalid} /></div>
          <div><label htmlFor="account-date">Balance date</label>
            <input id="account-date" type="date" value={date} required min="0001-01-01" max="9999-12-31" onChange={(event) => setDate(event.target.value)} {...invalid} /></div>
        </div>
        <p className="field-help">Cash at the beginning of the balance date, before that day's deposits. Forecasts require {formatDate(plan.asOfDate)} for every account. Existing units are managed under Purchases.</p>
        {error && <p id="account-error" className="error" role="alert">{error}</p>}
        <div className="actions"><button type="submit">Save account</button>
          <button type="button" className="secondary" onClick={close}>Cancel</button></div>
      </fieldset>
    </form>
  );
}

export function Accounts({ plan, busy, save, embedded = false, onDraftChange }: {
  plan: Plan; busy: boolean; save: SavePlan; embedded?: boolean; onDraftChange?: (active: boolean) => void;
}) {
  const [editing, setEditing] = useState<Account | null | undefined>();
  const [deleting, setDeleting] = useState<Account>();
  const [error, setError] = useState('');
  const confirmationTitle = useRef<HTMLHeadingElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const Heading = embedded ? 'h2' : 'h1';
  useEffect(() => { onDraftChange?.(editing !== undefined); }, [editing, onDraftChange]);
  useEffect(() => { if (deleting) confirmationTitle.current?.focus(); }, [deleting]);
  useEffect(() => {
    if (restoreFocus.current && !busy && editing === undefined && !deleting) {
      addButton.current?.focus();
      restoreFocus.current = false;
    }
  }, [editing, deleting, busy]);

  function closeEditor() {
    restoreFocus.current = true;
    setEditing(undefined);
  }

  async function confirmDelete() {
    if (!deleting) return;
    try {
      await save(deleteAccount(plan, deleting.accountId), 'Account deleted.');
      restoreFocus.current = true;
      setDeleting(undefined);
      setError('');
    } catch (cause) { setError(saveError(cause)); }
  }

  return (
    <section aria-labelledby="accounts-title">
      <div className="page-heading">
        <div><Heading id="accounts-title" tabIndex={-1}>Accounts</Heading>
          <p>Start with the account that receives your pay.</p></div>
        <button type="button" ref={addButton} hidden={editing !== undefined} disabled={busy || editing !== undefined} onClick={() => {
          setDeleting(undefined); setError(''); setEditing(null);
        }}>Add account</button>
      </div>
      {editing !== undefined && <AccountForm key={editing?.accountId ?? 'new'} plan={plan} account={editing}
        busy={busy} save={save} close={closeEditor} />}
      {plan.accounts.length === 0 ? <p className="empty-state">No accounts yet. Add a spendable account, then any savings destinations.</p> : (
        <ul className="item-list">
          {plan.accounts.map((account) => (
            <li key={account.accountId}>
              <div><h2>{account.name}</h2>
                <p>{accountKinds.find((entry) => entry.value === account.kind)?.label}</p></div>
              <div className="amount-cell"><strong>{formatCash(account.startingCashCents)}</strong>
                <span>Starting cash &middot; {formatDate(account.snapshotDate)}</span></div>
              <div className="row-actions">
                <button type="button" className="secondary" disabled={busy || editing !== undefined}
                  aria-label={`Edit account ${account.name}`} onClick={() => { setDeleting(undefined); setEditing(account); }}>Edit</button>
                <button type="button" className="text-button" disabled={busy || editing !== undefined} aria-label={`Delete account ${account.name}`}
                  onClick={() => { setEditing(undefined); setError(''); setDeleting(account); }}>Delete</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {deleting && <div className="confirmation" role="region" aria-label="Delete account confirmation">
        <h2 ref={confirmationTitle} tabIndex={-1}>Delete {deleting.name}?</h2>
        {accountIsReferenced(plan, deleting.accountId) ? (
          <p>This account is used by a schedule or essential reserve, including paused schedules. Move or remove those references before deleting it.</p>
        ) : <><p>Its starting balance and any existing holdings will be removed from this plan.</p>
          <button type="button" disabled={busy} onClick={() => void confirmDelete()}>Confirm delete account</button></>}
        <button type="button" className="secondary" disabled={busy} onClick={() => {
          restoreFocus.current = true; setDeleting(undefined); setError('');
        }}>Keep account</button>
        {error && <p className="error" role="alert">{error}</p>}
      </div>}
    </section>
  );
}
