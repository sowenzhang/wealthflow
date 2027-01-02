import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { proposedReserve, reserveChange, reserveEstimate, reserveMonthOptions, reserveSettings, type ReserveChange, type ReserveSettings } from '../../domain/flow';
import type { LedgerDataset } from '../../domain/ledger';
import { formatCash } from '../../domain/money';
import type { Plan } from '../../domain/plan';
import { formatMonth, formatSigned } from '../bookkeeping/format';

const dayLabel = (day: ReserveSettings['reserveDay']) => day === undefined ? 'Not set' : day === 'last-day' ? 'Last day' : `Day ${day}`;

export function ReserveSnapshot({ ledger, today, plan, onOpenPlanning, planMessage, planHasDrafts, busy, undo, onCopy, onUndo, onDraftChange }: {
  ledger: LedgerDataset;
  today: string;
  plan?: Plan;
  onOpenPlanning: () => void;
  planMessage?: string;
  planHasDrafts: boolean;
  busy: boolean;
  undo?: ReserveChange;
  onCopy: (change: ReserveChange) => Promise<boolean>;
  onUndo: () => Promise<boolean>;
  onDraftChange: (dirty: boolean) => void;
}) {
  const id = useId();
  const [months, setMonths] = useState<string[]>([]);
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [day, setDay] = useState('1');
  const [accountId, setAccountId] = useState('');
  const [review, setReview] = useState<ReserveChange>();
  const hasDraft = months.length > 0 || categoryIds.length > 0 || day !== '1' || Boolean(accountId);
  useEffect(() => { onDraftChange(hasDraft); }, [hasDraft, onDraftChange]);
  useEffect(() => () => onDraftChange(false), [onDraftChange]);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const undoButton = useRef<HTMLButtonElement>(null);
  const options = useMemo(() => reserveMonthOptions(ledger, today), [ledger, today]);
  // Selections follow the ledger: a month whose records were deleted, or that no longer adds up safely, drops out.
  const activeMonths = useMemo(() => months.filter((month) => options.some((option) => option.month === month && option.netExpenseCents !== undefined)), [months, options]);
  // Archived categories stay selectable while earlier months hold their spending; this is a historical estimate, not a new assignment.
  const usedEarlier = useMemo(() => new Set(ledger.transactions.filter((row) => row.localDate.slice(0, 7) < today.slice(0, 7) && row.categoryId)
    .map((row) => row.categoryId)), [ledger, today]);
  const categories = ledger.categories.filter((category) => category.kind === 'expense' && (!category.archived || usedEarlier.has(category.id) || categoryIds.includes(category.id)))
    .sort((first, second) => first.displayOrder - second.displayOrder);
  const estimate = useMemo(() => {
    if (!activeMonths.length || !categoryIds.length) return undefined;
    try { return { value: reserveEstimate(ledger, activeMonths, categoryIds) }; }
    catch (cause) { return { error: cause instanceof Error ? cause.message : 'Could not estimate a reserve from these choices.' }; }
  }, [ledger, activeMonths, categoryIds]);
  const current = plan ? reserveSettings(plan) : undefined;
  const spendable = plan?.accounts.filter((account) => account.kind === 'spendable') ?? [];
  const needsDay = Boolean(plan && current?.reserveDay === undefined);
  const needsAccount = Boolean(plan && !current?.reserveAccountId && spendable.length > 1);
  const proposal = (() => {
    if (!plan || !estimate?.value) return undefined;
    try {
      return { value: proposedReserve(plan, estimate.value.monthlyCents, day === 'last-day' ? 'last-day' : Number(day), accountId || undefined) };
    } catch (cause) { return { error: cause instanceof Error ? cause.message : 'This estimate cannot be copied yet.' }; }
  })();

  useEffect(() => { if (review) reviewHeading.current?.focus(); }, [review]);
  useEffect(() => { setReview(undefined); }, [activeMonths, categoryIds, day, accountId, plan, ledger]);

  const toggle = (list: string[], value: string, checked: boolean) => checked ? [...list, value] : list.filter((item) => item !== value);
  const accountName = (value?: string) => value ? plan?.accounts.find((account) => account.accountId === value)?.name ?? 'Removed account' : 'Not set';

  return <details className="reserve-snapshot" open={Boolean(undo) || undefined}>
    <summary>Estimate an essential reserve for Savings Plan (optional)</summary>
    <p>Savings Plan can set aside a monthly essential reserve before counting money as unallocated. You can estimate it from months you have recorded. You choose the months and which categories count as essential. Nothing changes in Savings Plan until you review and confirm the copy.</p>
    {undo && <p className="ledger-status">Reserve copied to Savings Plan: {formatCash(undo.after.monthlyEssentialReserveCents ?? 0)} a month.{' '}
      <button type="button" ref={undoButton} className="text-button" aria-disabled={busy || undefined}
        onClick={() => { if (!busy) void onUndo(); }}>Undo reserve change</button></p>}
    {options.length === 0 ? <p className="field-help">No earlier months have records yet. Record at least one full month in Bookkeeping first.</p> : <div className="reserve-choices">
      <fieldset>
        <legend>Complete months to average</legend>
        <p className="field-help" id={`${id}-months-help`}>Only months before this one are listed. Tick the months you consider complete; the date alone never marks a month complete.</p>
        {options.map((option) => <label key={option.month} className="check-label">
          <input type="checkbox" checked={activeMonths.includes(option.month)} aria-describedby={`${id}-months-help`}
            disabled={option.netExpenseCents === undefined}
            onChange={(event) => setMonths((list) => toggle(list, option.month, event.target.checked))} />
          <span>{formatMonth(option.month)} <span className="muted">· {option.netExpenseCents === undefined ? 'amounts too large to add up safely; check for a typing mistake'
            : `net expenses ${formatSigned(option.netExpenseCents)}`} · {option.transactionCount} {option.transactionCount === 1 ? 'entry' : 'entries'}</span></span>
        </label>)}
      </fieldset>
      <fieldset>
        <legend>Categories that count as essential</legend>
        <p className="field-help">Only you can decide what is essential. Nothing is pre-selected.</p>
        {categories.map((category) => <label key={category.id} className="check-label">
          <input type="checkbox" checked={categoryIds.includes(category.id)}
            onChange={(event) => setCategoryIds((list) => toggle(list, category.id, event.target.checked))} />
          <span>{category.name}{category.archived ? ' (archived)' : ''}</span>
        </label>)}
      </fieldset>
    </div>}
    {hasDraft && <button type="button" className="secondary" onClick={() => {
      setMonths([]); setCategoryIds([]); setDay('1'); setAccountId(''); setReview(undefined);
    }}>Clear estimate choices</button>}
    {estimate?.error && <p className="error" role="alert">{estimate.error}</p>}
    {estimate?.value && <section className="reserve-estimate" aria-labelledby={`${id}-estimate`}>
      <h3 id={`${id}-estimate`}>Estimate: {formatCash(estimate.value.monthlyCents)} a month</h3>
      <p className="reserve-equation">{formatCash(estimate.value.includedCents)} essential net spending ÷ {estimate.value.divisor} {estimate.value.divisor === 1 ? 'month' : 'months'} = {formatCash(estimate.value.monthlyCents)} a month</p>
      <dl className="reserve-facts">
        <div><dt>Source range</dt><dd>{formatMonth(estimate.value.firstMonth)} – {formatMonth(estimate.value.lastMonth)}</dd></div>
        <div><dt>Essential net spending</dt><dd>{formatCash(estimate.value.includedCents)}</dd></div>
        <div><dt>Divided by</dt><dd>{estimate.value.divisor} selected {estimate.value.divisor === 1 ? 'month' : 'months'}</dd></div>
      </dl>
      <p className="field-help">Net spending is expenses minus refunds in the ticked categories. Every ticked month counts in the average, even a month where a category was $0. The result is rounded to the nearest cent.</p>
      <p>Included: {estimate.value.included.map((row) => `${row.category.name} ${formatSigned(row.cents)}`).join(' · ')}</p>
      <p>Excluded: {estimate.value.excluded.length ? `${estimate.value.excluded.map((row) => `${row.category.name} ${formatSigned(row.cents)}`).join(' · ')} (total ${formatSigned(estimate.value.excludedCents)})` : 'no other spending'}
        {'. '}Income is not used{estimate.value.transferCount > 0 ? `; ${estimate.value.transferCount} ${estimate.value.transferCount === 1 ? 'transfer is' : 'transfers are'} left out` : ''}.</p>
      {!plan ? <div className="ledger-notice"><p>{planMessage ?? 'Open Savings Plan to create a plan before copying an estimate.'}</p>
        <button type="button" className="secondary" onClick={onOpenPlanning}>Open Savings Plan</button></div> : <>
        {(needsDay || needsAccount) && <div className="reserve-plan-fields">
          {needsDay && <label htmlFor={`${id}-day`}>Reserve day of month
            <select id={`${id}-day`} value={day} onChange={(event) => setDay(event.target.value)}>
              {Array.from({ length: 28 }, (_, index) => <option key={index + 1} value={String(index + 1)}>{index + 1}</option>)}
              <option value="last-day">Last day</option>
            </select></label>}
          {needsAccount && <label htmlFor={`${id}-account`}>Funding account
            <select id={`${id}-account`} value={accountId} onChange={(event) => setAccountId(event.target.value)}>
              <option value="">Choose an account</option>
              {spendable.map((account) => <option key={account.accountId} value={account.accountId}>{account.name}</option>)}
            </select></label>}
        </div>}
        {proposal?.error && <p className="field-help">{proposal.error}</p>}
        {proposal?.value && current && !review && <button type="button" className="secondary" aria-disabled={busy || undefined}
          onClick={() => { if (!busy && plan) setReview(reserveChange(plan, proposal.value)); }}>Review copy to Savings Plan</button>}
      </>}
    </section>}
    {review && <section className="confirmation" aria-labelledby={`${id}-review`}>
      <h3 id={`${id}-review`} ref={reviewHeading} tabIndex={-1}>Review reserve change</h3>
      <table className="reserve-diff">
        <caption className="visually-hidden">Savings Plan settings before and after this copy</caption>
        <thead><tr><th scope="col">Setting</th><th scope="col">Now</th><th scope="col">After copy</th></tr></thead>
        <tbody>
          <tr><th scope="row">Monthly essential reserve</th>
            <td>{review.before.monthlyEssentialReserveCents === undefined ? 'Not set' : formatCash(review.before.monthlyEssentialReserveCents)}</td>
            <td>{formatCash(review.after.monthlyEssentialReserveCents ?? 0)}</td></tr>
          <tr><th scope="row">Reserve day</th><td>{dayLabel(review.before.reserveDay)}</td><td>{dayLabel(review.after.reserveDay)}</td></tr>
          <tr><th scope="row">Funding account</th><td>{accountName(review.beforeFundingAccountId)}</td>
            <td>{accountName(review.afterFundingAccountId)}</td></tr>
        </tbody>
      </table>
      <p>Only these settings change. The savings projection will use the new reserve; your records and Monthly Forecast are not changed. You can undo this afterwards.</p>
      {planHasDrafts && <p className="error">Savings Plan has unsaved changes. Save or discard them there before copying, so nothing is lost.</p>}
      <div className="actions">
        <button type="button" aria-disabled={busy || planHasDrafts || undefined} onClick={async () => {
          if (busy || planHasDrafts) return;
          if (await onCopy(review)) {
            setReview(undefined);
            requestAnimationFrame(() => undoButton.current?.focus());
          }
        }}>Copy to Savings Plan</button>
        <button type="button" className="secondary" onClick={() => setReview(undefined)}>Cancel</button>
      </div>
    </section>}
  </details>;
}
