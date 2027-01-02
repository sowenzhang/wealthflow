import { useEffect, useRef, useState } from 'react';
import { parseOccurrenceLink, type LedgerDataset, type LedgerExpectation, type LedgerTransaction } from '../../domain/ledger';
import { cashInput, formatCash, parseCash } from '../../domain/money';
import {
  matchCandidates, monthOutlook, normalizeAllowance,
  type MonthOutlook, type OutlookAllowanceMode, type OutlookInput, type OutlookOccurrence, type OutlookSettings,
} from '../../domain/outlook';
import { ExpectationEditor } from './ExpectationEditor';
import { formatDay, formatMonth, formatSigned, transactionLabel } from './format';

const missingLabels: Record<OutlookInput, string> = {
  income: 'confirm expected income',
  bills: 'confirm bills',
  allowance: 'enter remaining everyday spending (0 is fine)',
};

const stateLabels: Record<OutlookOccurrence['state'], string> = {
  expected: 'Expected',
  overdue: 'Overdue',
  matched: 'Recorded',
  skipped: 'Skipped',
};

type RowMode = { id: string; mode: 'record' | 'match' };

function safeOutlook(ledger: LedgerDataset, month: string, today: string): MonthOutlook | undefined {
  try { return monthOutlook(ledger, month, today); }
  catch { return undefined; }
}

export function LedgerOutlook({
  ledger, month, today, busy, onSaveSettings, onRecord, onLink, onUnlink, onSetSkipped, onSaveExpectation, onDeleteExpectation, onDraftChange,
}: {
  ledger: LedgerDataset;
  month: string;
  today: string;
  busy: boolean;
  onSaveSettings: (settings: OutlookSettings) => Promise<boolean>;
  onRecord: (occurrence: OutlookOccurrence, amount: string, date: string) => Promise<boolean>;
  onLink: (occurrence: OutlookOccurrence, transaction: LedgerTransaction) => Promise<boolean>;
  onUnlink: (transaction: LedgerTransaction) => Promise<boolean>;
  onSetSkipped: (occurrence: OutlookOccurrence, skipped: boolean) => Promise<boolean>;
  onSaveExpectation: (expectation: LedgerExpectation, mode: 'create' | 'update') => Promise<boolean>;
  onDeleteExpectation: (expectation: LedgerExpectation) => Promise<boolean>;
  onDraftChange: (dirty: boolean) => void;
}) {
  const outlook = safeOutlook(ledger, month, today);
  const settings = outlook?.settings ?? { incomeConfirmed: false, billsConfirmed: false };
  const [rowMode, setRowMode] = useState<RowMode>();
  const [recordAmount, setRecordAmount] = useState('');
  const [recordDate, setRecordDate] = useState('');
  const [matchId, setMatchId] = useState('');
  const [allowanceMode, setAllowanceMode] = useState<OutlookAllowanceMode>(settings.allowance?.mode ?? 'remaining');
  const [allowanceAmount, setAllowanceAmount] = useState(settings.allowance?.amount ?? '');
  const [allowanceError, setAllowanceError] = useState('');
  const [editingId, setEditingId] = useState<string>();
  const [confirmingDelete, setConfirmingDelete] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [expectationDraft, setExpectationDraft] = useState(false);
  const [settingsMonth, setSettingsMonth] = useState(month);
  const pendingFocus = useRef<string>(undefined);
  const expectations = ledger.expectations ?? [];
  const monthLabel = formatMonth(month);
  // Controls announce busy with aria-disabled instead of disabled, so keyboard focus stays put while a save runs.
  const lock = { 'aria-disabled': busy || undefined };
  const hasDraft = Boolean(rowMode || editingId || adding || expectationDraft ||
    allowanceAmount !== (settings.allowance?.amount ?? '') ||
    allowanceMode !== (settings.allowance?.mode ?? 'remaining'));
  useEffect(() => { onDraftChange(hasDraft); }, [hasDraft, onDraftChange]);
  useEffect(() => () => onDraftChange(false), [onDraftChange]);

  if (settingsMonth !== month) {
    setSettingsMonth(month);
    setAllowanceMode(settings.allowance?.mode ?? 'remaining');
    setAllowanceAmount(settings.allowance?.amount ?? '');
    setAllowanceError('');
    setRowMode(undefined);
  }

  // Inline forms unmount the focused control when they close, so focus returns to a stable target instead of the page body.
  useEffect(() => {
    const key = pendingFocus.current;
    if (!key) return;
    pendingFocus.current = undefined;
    Array.from(document.querySelectorAll<HTMLElement>('[data-focus-key]')).find((element) => element.dataset.focusKey === key)?.focus();
  });

  function closeRow(occurrenceId: string) {
    pendingFocus.current = `occurrence:${occurrenceId}`;
    setRowMode(undefined);
  }

  function openRow(occurrence: OutlookOccurrence, mode: RowMode['mode']) {
    if (busy) return;
    setRowMode({ id: occurrence.id, mode });
    setRecordAmount(cashInput(occurrence.amountCents));
    setRecordDate(occurrence.effectiveDate);
    setMatchId(matchCandidates(ledger, occurrence)[0]?.id ?? '');
  }

  async function saveAllowance(clear = false) {
    if (busy) return;
    setAllowanceError('');
    if (clear) {
      if (await onSaveSettings({ incomeConfirmed: settings.incomeConfirmed, billsConfirmed: settings.billsConfirmed })) {
        setAllowanceAmount('');
        setAllowanceMode('remaining');
      }
      return;
    }
    let amount: string;
    try { amount = normalizeAllowance(allowanceAmount); }
    catch (cause) { setAllowanceError(cause instanceof Error ? cause.message : 'Enter an amount.'); return; }
    if (await onSaveSettings({ ...settings, allowance: { mode: allowanceMode, amount } })) setAllowanceAmount(amount);
  }

  const manager = <section className="expectation-manager" aria-labelledby="expectations-title">
    <h3 id="expectations-title" tabIndex={-1} data-focus-key="expectations">Expected income and bills</h3>
    <p className="field-help">These repeat on their schedule across months. Recording the actual amount replaces that month's expectation once.</p>
    {expectations.length > 0 && <ul className="manage-list">
      {expectations.map((expectation) => {
        const linked = ledger.transactions.filter((entry) => entry.occurrenceId !== undefined &&
          parseOccurrenceLink(entry.occurrenceId)?.expectationId === expectation.id).length;
        const category = ledger.categories.find((item) => item.id === expectation.categoryId)?.name;
        const closeEditor = () => { pendingFocus.current = `expectation:${expectation.id}`; setEditingId(undefined); setConfirmingDelete(undefined); };
        return <li key={expectation.id} className="manage-row">
          {editingId === expectation.id ? <ExpectationEditor key={`${expectation.id}-${expectation.revision}`} ledger={ledger} initial={expectation} defaultDate={`${month}-01`} busy={busy}
            onDraftChange={setExpectationDraft}
            onSave={(saved, mode) => onSaveExpectation(saved, mode).then((ok) => { if (ok) closeEditor(); return ok; })}
            onCancel={closeEditor} /> : <>
            <div className="manage-name">
              <strong>{expectation.name}</strong>
              <span>{expectation.type === 'income' ? 'Income' : 'Bill'} · {formatCash(parseCash(expectation.amount))} · {category}</span>
            </div>
            {confirmingDelete === expectation.id ? <div className="manage-confirm" role="group" aria-label={`Delete ${expectation.name}`}
              onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); closeEditor(); } }}>
              <p>Delete {expectation.name}? Future projections stop including it. {linked > 0
                ? `${linked} recorded ${linked === 1 ? 'entry stays' : 'entries stay'} in the ledger, unlinked.` : 'No recorded entries are linked.'}</p>
              <div className="row-actions">
                <button type="button" className="danger" {...lock}
                  onClick={() => {
                    if (busy) return;
                    void onDeleteExpectation(expectation).then((ok) => {
                      if (!ok) return;
                      pendingFocus.current = 'expectations';
                      setConfirmingDelete(undefined);
                    });
                  }}>Delete expected item</button>
                <button type="button" className="secondary" autoFocus {...lock} onClick={() => { if (!busy) closeEditor(); }}>Keep it</button>
              </div>
            </div> : <div className="row-actions">
              <button type="button" className="secondary" {...lock} data-focus-key={`expectation:${expectation.id}`} aria-label={`Edit ${expectation.name}`}
                onClick={() => { if (!busy) { setConfirmingDelete(undefined); setEditingId(expectation.id); } }}>Edit</button>
              <button type="button" className="secondary" {...lock} aria-label={`Delete ${expectation.name}`}
                onClick={() => { if (!busy) { setEditingId(undefined); setConfirmingDelete(expectation.id); } }}>Delete</button>
            </div>}
          </>}
        </li>;
      })}
    </ul>}
    {adding || expectations.length === 0
      ? <ExpectationEditor ledger={ledger} defaultDate={month === today.slice(0, 7) ? today : `${month}-01`} busy={busy}
        onDraftChange={setExpectationDraft}
        onSave={(saved, mode) => onSaveExpectation(saved, mode).then((ok) => { if (ok && expectations.length > 0) { pendingFocus.current = 'add-expectation'; setAdding(false); } return ok; })}
        {...(expectations.length > 0 ? { onCancel: () => { pendingFocus.current = 'add-expectation'; setAdding(false); } } : {})} />
      : <button type="button" className="secondary" {...lock} data-focus-key="add-expectation" onClick={() => { if (!busy) setAdding(true); }}>Add expected item</button>}
  </section>;

  if (!outlook) {
    return <section className="ledger-outlook" aria-labelledby="outlook-title">
      <h2 id="outlook-title">{monthLabel} monthly forecast</h2>
      <p className="error" role="alert">This month's amounts are too large to add up safely. Check the expected items and entries below for an amount typed by mistake.</p>
      {manager}
    </section>;
  }

  const resultClass = ['outlook-result', outlook.projectedNetCents < 0 ? 'negative' : '', outlook.complete ? '' : 'partial'].filter(Boolean).join(' ');

  return <section className="ledger-outlook" aria-labelledby="outlook-title">
    <h2 id="outlook-title">{monthLabel} monthly forecast</h2>
    <p className="field-help">Add income and bills you expect, then say how much everyday spending is still to come. Recording or matching an item affects the ledger. These schedules do not update your Savings Plan.</p>

    <dl className="outlook-sum" aria-label={`${monthLabel} projection`}>
      <div><dt>Recorded net so far</dt><dd>{formatSigned(outlook.recordedNetCents)}</dd></div>
      <div><dt>Expected income still to come</dt><dd>+{formatCash(outlook.outstandingIncomeCents)}</dd></div>
      <div><dt>Bills still to pay</dt><dd>−{formatCash(outlook.outstandingExpenseCents)}</dd></div>
      <div><dt>Remaining everyday spending</dt><dd>{outlook.allowanceCents === undefined ? 'Not entered' : `−${formatCash(outlook.allowanceCents)}`}</dd></div>
      <div className={resultClass}>
        <dt>{outlook.complete ? 'Projected month' : 'Partial estimate'}</dt>
        <dd>{formatSigned(outlook.projectedNetCents)}</dd>
      </div>
    </dl>
    {outlook.complete
      ? <p className="outlook-verdict">{outlook.projectedNetCents < 0
        ? `Expected outflows exceed income by ${formatCash(-outlook.projectedNetCents)} this month.`
        : `Income is expected to exceed outflows by ${formatCash(outlook.projectedNetCents)} this month.`}</p>
      : <p className="outlook-verdict">Not a full projection yet. To finish it: {outlook.missing.map((input) => missingLabels[input]).join('; ')}.</p>}
    <p className="field-help">This is a spending-based estimate for the month, not a bank balance: a negative month does not mean an account will run out. Savings Plan reserves and transfers are not included.</p>
    {outlook.overdueCount > 0 && <p className="ledger-notice-text">{outlook.overdueCount} expected {outlook.overdueCount === 1 ? 'item is' : 'items are'} past due and not yet recorded. They still count until you record, match or skip them.</p>}

    {expectations.length === 0 ? manager : <section aria-labelledby="occurrences-title">
      <h3 id="occurrences-title">Expected in {monthLabel}</h3>
      {outlook.occurrences.length === 0 ? <p className="empty-state">Nothing is scheduled this month. Add or edit items under Expected income and bills.</p> :
        <ul className="occurrence-list">
          {outlook.occurrences.map((occurrence) => {
            const { expectation } = occurrence;
            const label = `${expectation.name} on ${formatDay(occurrence.effectiveDate)}`;
            const open = rowMode?.id === occurrence.id ? rowMode.mode : undefined;
            const candidates = open === 'match' ? matchCandidates(ledger, occurrence) : [];
            const focusKey = `occurrence:${occurrence.id}`;
            const cancel = () => { if (!busy) closeRow(occurrence.id); };
            return <li key={occurrence.id} className={`occurrence-row ${occurrence.state}`}>
              <time dateTime={occurrence.effectiveDate}>{occurrence.effectiveDate.slice(5)}</time>
              <div className="ledger-description">
                <strong>{expectation.name}</strong>
                <span>
                  <span className={`state-label ${occurrence.state}`}>{stateLabels[occurrence.state]}</span>
                  {occurrence.transaction && ` · ${transactionLabel(occurrence.transaction, ledger)} ${formatCash(parseCash(occurrence.transaction.amount))} on ${formatDay(occurrence.transaction.localDate)}`}
                  {occurrence.effectiveDate !== occurrence.nominalDate && ` · moved from ${formatDay(occurrence.nominalDate)}`}
                </span>
              </div>
              <strong className={`ledger-amount${expectation.type === 'income' ? ' positive' : ''}`}>
                {expectation.type === 'income' ? '+' : '−'}{formatCash(occurrence.amountCents)}
              </strong>
              {!open && <div className="row-actions">
                {(occurrence.state === 'expected' || occurrence.state === 'overdue') && <>
                  <button type="button" className="secondary" {...lock} data-focus-key={focusKey} aria-label={`Record ${label}`} onClick={() => openRow(occurrence, 'record')}>Record</button>
                  <button type="button" className="secondary" {...lock} aria-label={`Match ${label} to an entry`} onClick={() => openRow(occurrence, 'match')}>Match</button>
                  <button type="button" className="secondary" {...lock} aria-label={`Skip ${label}`}
                    onClick={() => { if (!busy) { pendingFocus.current = focusKey; void onSetSkipped(occurrence, true); } }}>Skip</button>
                </>}
                {occurrence.state === 'matched' && occurrence.transaction && <button type="button" className="secondary" {...lock} data-focus-key={focusKey} aria-label={`Unlink ${label}`}
                  onClick={() => { if (!busy) { pendingFocus.current = focusKey; void onUnlink(occurrence.transaction!); } }}>Unlink</button>}
                {occurrence.state === 'skipped' && <button type="button" className="secondary" {...lock} data-focus-key={focusKey} aria-label={`Restore ${label}`}
                  onClick={() => { if (!busy) { pendingFocus.current = focusKey; void onSetSkipped(occurrence, false); } }}>Restore</button>}
              </div>}
              {open === 'record' && <form className="occurrence-form" aria-label={`Record ${label}`}
                onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); cancel(); } }}
                onSubmit={(event) => { event.preventDefault(); if (!busy) void onRecord(occurrence, recordAmount, recordDate).then((ok) => { if (ok) closeRow(occurrence.id); }); }}>
                <label htmlFor={`record-amount-${occurrence.id}`}>Actual amount
                  <input id={`record-amount-${occurrence.id}`} inputMode="decimal" autoComplete="off" autoFocus required value={recordAmount} readOnly={busy}
                    onChange={(event) => setRecordAmount(event.target.value)} />
                </label>
                <label htmlFor={`record-date-${occurrence.id}`}>Date
                  <input id={`record-date-${occurrence.id}`} type="date" required value={recordDate} readOnly={busy} onChange={(event) => setRecordDate(event.target.value)} />
                </label>
                <div className="row-actions">
                  <button type="submit" {...lock} disabled={!recordAmount.trim() || !recordDate}>Save entry</button>
                  <button type="button" className="secondary" {...lock} onClick={cancel}>Cancel</button>
                </div>
              </form>}
              {open === 'match' && <form className="occurrence-form" aria-label={`Match ${label}`}
                onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); cancel(); } }}
                onSubmit={(event) => {
                  event.preventDefault();
                  const chosen = candidates.find((candidate) => candidate.id === matchId);
                  if (chosen && !busy) void onLink(occurrence, chosen).then((ok) => { if (ok) closeRow(occurrence.id); });
                }}>
                {candidates.length === 0 ? <p className="field-help">No unmatched {expectation.type === 'income' ? 'income' : 'expense'} entries within 45 days. Use Record instead.</p> :
                  <label htmlFor={`match-${occurrence.id}`}>Entry that paid this
                    <select id={`match-${occurrence.id}`} autoFocus value={matchId} onChange={(event) => { if (!busy) setMatchId(event.target.value); }}>
                      {candidates.map((candidate) => <option key={candidate.id} value={candidate.id}>
                        {formatDay(candidate.localDate)} · {transactionLabel(candidate, ledger)} · {formatCash(parseCash(candidate.amount))}
                      </option>)}
                    </select>
                  </label>}
                <div className="row-actions">
                  {candidates.length > 0 && <button type="submit" {...lock} disabled={!matchId}>Match entry</button>}
                  <button type="button" className="secondary" {...lock} autoFocus={candidates.length === 0} onClick={cancel}>Cancel</button>
                </div>
              </form>}
            </li>;
          })}
        </ul>}
    </section>}

    <section className="outlook-inputs" aria-labelledby="outlook-inputs-title">
      <h3 id="outlook-inputs-title">Inputs for {monthLabel}</h3>
      <label className="check-label"><input type="checkbox" checked={settings.incomeConfirmed} {...lock}
        onChange={(event) => { if (!busy) void onSaveSettings({ ...settings, incomeConfirmed: event.target.checked }); }} /> All expected income for this month is listed</label>
      <label className="check-label"><input type="checkbox" checked={settings.billsConfirmed} {...lock}
        onChange={(event) => { if (!busy) void onSaveSettings({ ...settings, billsConfirmed: event.target.checked }); }} /> All bills and scheduled expenses for this month are listed</label>
      <form className="allowance-form" onSubmit={(event) => { event.preventDefault(); void saveAllowance(); }}>
        <fieldset>
          <legend>Remaining everyday spending</legend>
          <label className="check-label"><input type="radio" name="allowance-mode" value="remaining" checked={allowanceMode === 'remaining'} {...lock}
            onChange={() => { if (!busy) setAllowanceMode('remaining'); }} /> Amount I still expect to spend</label>
          <label className="check-label"><input type="radio" name="allowance-mode" value="target" checked={allowanceMode === 'target'} {...lock}
            onChange={() => { if (!busy) setAllowanceMode('target'); }} /> Monthly target (spending so far is subtracted)</label>
        </fieldset>
        <label htmlFor="allowance-amount">Amount (USD)
          <input id="allowance-amount" inputMode="decimal" autoComplete="off" value={allowanceAmount} readOnly={busy}
            aria-invalid={Boolean(allowanceError) || undefined}
            aria-describedby={allowanceError ? 'allowance-help allowance-error' : 'allowance-help'} onChange={(event) => setAllowanceAmount(event.target.value)} />
        </label>
        <p className="field-help" id="allowance-help">{allowanceMode === 'target'
          ? `Spending so far outside expected bills: ${formatSigned(outlook.variableSpendingCents)}. What is left of the target is subtracted, never less than zero.`
          : 'Enter 0 if you expect no more everyday spending this month.'}</p>
        {allowanceError && <p className="error" id="allowance-error" role="alert">{allowanceError}</p>}
        <div className="row-actions">
          <button type="submit" {...lock} disabled={!allowanceAmount.trim()}>Save everyday spending</button>
          {settings.allowance && <button type="button" className="secondary" {...lock} onClick={() => void saveAllowance(true)}>Clear</button>}
        </div>
      </form>
    </section>

    {expectations.length > 0 && manager}
  </section>;
}
