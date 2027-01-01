import { useEffect, useRef, useState, type FormEvent } from 'react';
import { toggleAutomation, upsertPurchase, upsertTransfer } from '../domain/changes';
import { planForecast } from '../domain/forecast';
import { cashInput, formatCash, parseCash } from '../domain/money';
import type { Plan, PurchaseSchedule, TransferSchedule } from '../domain/plan';
import { RecurrenceFields } from './RecurrenceFields';
import { defaultTiming, describeRecurrence, formatDate, saveError, type SavePlan, type Timing } from './shared';

type Automation = TransferSchedule | PurchaseSchedule;
type Kind = 'transfer' | 'purchase';

function AutomationForm({ kind, plan, schedule, busy, save, close }: {
  kind: Kind; plan: Plan; schedule: Automation | null; busy: boolean; save: SavePlan; close: () => void;
}) {
  const initialFunding = schedule
    ? 'sourceAccountId' in schedule ? schedule.sourceAccountId : schedule.fundingAccountId
    : plan.accounts.find((account) => account.kind === (kind === 'transfer' ? 'spendable' : 'brokerage'))?.accountId ??
      plan.accounts[0]?.accountId ?? '';
  const [funding, setFunding] = useState(initialFunding);
  const [destination, setDestination] = useState(schedule?.destinationAccountId ??
    plan.accounts.find((account) => account.kind !== 'spendable' && account.accountId !== initialFunding)?.accountId ?? initialFunding);
  const [label, setLabel] = useState(schedule?.label ?? '');
  const [amount, setAmount] = useState(schedule ? cashInput(schedule.amountCents) : '');
  const [assetId, setAssetId] = useState(schedule && 'assetId' in schedule ? schedule.assetId : plan.assetReferences[0]?.assetId ?? '');
  const [fractional, setFractional] = useState(schedule && 'fractionalShares' in schedule ? schedule.fractionalShares : true);
  const [timing, setTiming] = useState<Timing>(schedule ? {
    recurrence: schedule.recurrence, startDate: schedule.startDate, endDate: schedule.endDate,
  } : kind === 'transfer' && plan.incomeSchedules.length ? {
    startDate: plan.asOfDate, recurrence: { type: 'per-paycheck', incomeScheduleId: plan.incomeSchedules[0].scheduleId },
  } : { ...defaultTiming(plan.asOfDate), recurrence: { type: 'weekly', anchorDate: plan.asOfDate, weekendPolicy: 'none' } });
  const [error, setError] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const amountInput = useRef<HTMLInputElement>(null);
  useEffect(() => { amountInput.current?.focus(); }, []);
  const prefix = kind === 'transfer' ? 'transfer' : 'purchase';
  const invalid = { 'aria-invalid': Boolean(error), 'aria-describedby': error ? `${prefix}-error` : undefined };
  const fundingAccount = plan.accounts.find((account) => account.accountId === funding);
  const directBuy = kind === 'purchase' && fundingAccount?.kind === 'spendable';
  const draftId = useRef(crypto.randomUUID());

  function candidate(): Plan {
    const common = {
      scheduleId: schedule?.scheduleId ?? draftId.current, amountCents: parseCash(amount),
      ...(label.trim() ? { label } : {}), ...timing, active: schedule?.active ?? true,
    };
    return kind === 'transfer'
      ? upsertTransfer(plan, { ...common, sourceAccountId: funding, destinationAccountId: destination })
      : upsertPurchase(plan, { ...common, fundingAccountId: funding,
        destinationAccountId: directBuy ? destination : funding, assetId, fractionalShares: fractional });
  }

  let preview: { lines: string[] } | { error: string } | undefined;
  if (previewOpen) {
    try {
      const forecast = planForecast(candidate());
      preview = { lines: forecast.events.filter((event) => event.scheduleId === (schedule?.scheduleId ?? draftId.current))
        .slice(0, 5).map((event) => `${formatDate(event.date)}: ${formatCash(event.executedCents)} executed` +
          (event.unfundedCents ? `, ${formatCash(event.unfundedCents)} not funded` : '') +
          (event.residualCents ? `, ${formatCash(event.residualCents)} rounding residual` : '')) };
    } catch (cause) { preview = { error: cause instanceof Error ? cause.message : 'Cannot preview this schedule. Check its inputs.' }; }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    try {
      await save(candidate(), kind === 'transfer' ? 'Transfer schedule saved. Forecast updated.' : 'Purchase schedule saved. Forecast updated.');
      close();
    } catch (cause) { setError(saveError(cause)); }
  }

  return <form className="editor" aria-labelledby={`${prefix}-form-title`} onSubmit={(event) => void submit(event)}>
    <h3 id={`${prefix}-form-title`}>{schedule ? 'Edit' : 'Add'} {kind === 'transfer' ? 'transfer' : 'purchase'}</h3>
    <fieldset disabled={busy}>
      <div className="form-grid">
        <div><label htmlFor={`${prefix}-amount`}>Amount (USD)</label>
          <input id={`${prefix}-amount`} ref={amountInput} required inputMode="decimal" value={amount} {...invalid}
            onChange={(event) => setAmount(event.target.value)} /></div>
        <div><label htmlFor={`${prefix}-funding`}>{kind === 'transfer' ? 'From account' : 'Funding cash account'}</label>
          <select id={`${prefix}-funding`} required value={funding} {...invalid} onChange={(event) => {
            const next = event.target.value;
            setFunding(next);
            if (destination === next) setDestination(plan.accounts.find((account) =>
              account.kind !== 'spendable' && account.accountId !== next)?.accountId ?? '');
          }}>{plan.accounts.map((account) => <option key={account.accountId} value={account.accountId}>
            {account.name} · starting cash {formatCash(account.startingCashCents)}
          </option>)}</select></div>
        {(kind === 'transfer' || directBuy) && <div><label htmlFor={`${prefix}-destination`}>{kind === 'transfer' ? 'To account' : 'Holdings destination'}</label>
          <select id={`${prefix}-destination`} required value={destination} {...invalid} onChange={(event) => setDestination(event.target.value)}>
            <option value="" disabled>Choose a destination</option>
            {plan.accounts.filter((account) => account.kind !== 'spendable' && account.accountId !== funding)
              .map((account) => <option key={account.accountId} value={account.accountId}>{account.name}</option>)}
          </select></div>}
        {kind === 'purchase' && <div><label htmlFor="purchase-asset">Asset</label>
          <select id="purchase-asset" required value={assetId} {...invalid} onChange={(event) => setAssetId(event.target.value)}>
            {plan.assetReferences.map((asset) => <option key={asset.assetId} value={asset.assetId}>
              {asset.identifier} · manual reference {formatCash(asset.referencePriceCents)}
            </option>)}
          </select></div>}
      </div>
      {kind === 'purchase' && !directBuy && <p className="field-help">Units stay in {fundingAccount?.name}. Buying from already-allocated cash is not a second saving contribution.</p>}
      <RecurrenceFields prefix={prefix} value={timing} onChange={setTiming} incomes={plan.incomeSchedules} allowLinked
        errorId={error ? `${prefix}-error` : undefined} />
      <details className="advanced-options"><summary>{kind === 'purchase' ? 'Share preference & schedule name' : 'Schedule name'}</summary>
        <label htmlFor={`${prefix}-label`}>Schedule name (optional)</label>
        <input id={`${prefix}-label`} maxLength={120} value={label} onChange={(event) => setLabel(event.target.value)} {...invalid} />
        {kind === 'purchase' && <label className="check-label"><input type="checkbox" checked={fractional}
          onChange={(event) => setFractional(event.target.checked)} />Allow fractional units</label>}
      </details>
      <details className="preview-details" onToggle={(event) => setPreviewOpen(event.currentTarget.open)}>
        <summary>Preview next dates & funding</summary>
        {preview && ('error' in preview ? <p className="error">{preview.error}</p> :
          preview.lines.length ? <ul>{preview.lines.map((line, index) => <li key={index}>{line}</li>)}</ul> :
            <p>No occurrences in the selected forecast period.</p>)}
      </details>
      {error && <p id={`${prefix}-error`} role="alert" className="error">{error}</p>}
      <div className="actions"><button type="submit">Save {kind === 'transfer' ? 'transfer' : 'purchase'}</button>
        <button type="button" className="secondary" onClick={close}>Cancel</button></div>
    </fieldset>
  </form>;
}

export function Automations({ kind, plan, busy, save, openAccounts, openAssets, onDraftChange }: {
  kind: Kind; plan: Plan; busy: boolean; save: SavePlan; openAccounts: () => void; openAssets?: () => void;
  onDraftChange?: (active: boolean) => void;
}) {
  const [editing, setEditing] = useState<Automation | null | undefined>();
  const [error, setError] = useState('');
  const addButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  useEffect(() => { onDraftChange?.(editing !== undefined); }, [editing, onDraftChange]);
  useEffect(() => {
    if (restoreFocus.current && editing === undefined && !busy) {
      addButton.current?.focus();
      restoreFocus.current = false;
    }
  }, [editing, busy]);
  const schedules = kind === 'transfer' ? plan.transferSchedules : plan.purchaseSchedules;
  const eligible = plan.accounts.some((account) => account.kind === 'spendable') &&
    plan.accounts.some((account) => account.kind !== 'spendable');
  const hasAssets = plan.assetReferences.length > 0;
  const name = kind === 'transfer' ? 'Transfers' : 'Recurring Investments';
  const accountName = (id: string) => plan.accounts.find((account) => account.accountId === id)?.name;

  async function toggle(scheduleId: string) {
    setError('');
    try {
      await save(toggleAutomation(plan, kind === 'transfer' ? 'transferSchedules' : 'purchaseSchedules', scheduleId),
        `${kind === 'transfer' ? 'Transfer' : 'Purchase'} schedule updated. Forecast updated.`);
    } catch (cause) { setError(saveError(cause)); }
  }

  return <section aria-labelledby={`${kind}-title`}>
    <div className="section-heading"><h2 id={`${kind}-title`}>{name}</h2>
      {eligible && (kind === 'transfer' || hasAssets) ? <button type="button" ref={addButton} hidden={editing !== undefined}
        disabled={busy || editing !== undefined} onClick={() => setEditing(null)}>Add {kind}</button> :
        <button type="button" className="secondary" disabled={busy} onClick={eligible && openAssets ? openAssets : openAccounts}>
          {eligible ? 'Add an asset reference first' : 'Add funding and destination accounts'}
        </button>}
    </div>
    {editing !== undefined && <AutomationForm key={editing?.scheduleId ?? 'new'} kind={kind} plan={plan} schedule={editing}
      busy={busy} save={save} close={() => { restoreFocus.current = true; setEditing(undefined); }} />}
    {!schedules.length ? <p className="empty-state">{kind === 'transfer'
      ? 'Move cash into savings, brokerage, or 529 accounts on your schedule.'
      : 'Estimate recurring buys using your own reference prices. Nothing is traded.'}</p> :
      <ul className="item-list">{schedules.map((schedule) => <li key={schedule.scheduleId}>
        <div><h3>{schedule.label ?? ('assetId' in schedule
          ? `Buy ${plan.assetReferences.find((asset) => asset.assetId === schedule.assetId)?.identifier}` : 'Transfer')}</h3>
          <p>{accountName('sourceAccountId' in schedule ? schedule.sourceAccountId : schedule.fundingAccountId)} to {accountName(schedule.destinationAccountId)}</p>
          <p>{describeRecurrence(schedule.recurrence)} · {schedule.active ? 'Active' : 'Paused'}</p></div>
        <div className="amount-cell"><strong>{formatCash(schedule.amountCents)}</strong><span>Per occurrence</span></div>
        <div className="row-actions"><button type="button" className="secondary" disabled={busy || editing !== undefined}
          aria-label={`Edit ${kind} ${schedule.label ?? schedule.scheduleId}`} onClick={() => setEditing(schedule)}>Edit</button>
          <button type="button" className="text-button" disabled={busy || editing !== undefined}
            aria-label={`${schedule.active ? 'Pause' : 'Resume'} ${kind} ${schedule.label ?? schedule.scheduleId}`}
            onClick={() => void toggle(schedule.scheduleId)}>{schedule.active ? 'Pause' : 'Resume'}</button></div>
      </li>)}</ul>}
    {error && <p className="error" role="alert">{error}</p>}
  </section>;
}
