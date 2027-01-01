import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { recordPaycheck, revertPaycheck, toggleIncome, upsertIncome } from '../domain/changes';
import { monthWindow, shiftMonth } from '../domain/calendar';
import { incomeSummary, incomeTimeline, type IncomeOccurrence } from '../domain/income';
import { cashInput, formatCash, parseCash } from '../domain/money';
import type { IncomeSchedule, Plan } from '../domain/plan';
import { describeRecurrence, formatDate, saveError, type SavePlan } from './shared';
import { RecurrenceFields, type Timing } from './RecurrenceFields';

function IncomeForm({ plan, schedule, busy, save, close }: {
  plan: Plan; schedule: IncomeSchedule | null; busy: boolean; save: SavePlan; close: () => void;
}) {
  const [label, setLabel] = useState(schedule?.label ?? '');
  const [accountId, setAccountId] = useState(schedule?.targetAccountId ?? plan.accounts.find((account) => account.kind === 'spendable')?.accountId ?? '');
  const [amount, setAmount] = useState(schedule ? cashInput(schedule.amountCents) : '');
  const [timing, setTiming] = useState<Timing>(schedule ? {
    recurrence: schedule.recurrence, startDate: schedule.startDate, endDate: schedule.endDate,
  } : { startDate: plan.asOfDate, recurrence: {
    type: 'semimonthly', anchorDate: plan.asOfDate, days: [15, 'last-day'], weekendPolicy: 'none',
  } });
  const [error, setError] = useState('');
  const nameInput = useRef<HTMLInputElement>(null);
  useEffect(() => { nameInput.current?.focus(); }, []);
  const invalid = { 'aria-invalid': Boolean(error), 'aria-describedby': error ? 'income-form-error' : undefined };

  function previewDates(): { dates: string } | { error: string } {
    try {
      const candidate = upsertIncome(plan, {
        scheduleId: schedule?.scheduleId ?? 'preview-income',
        targetAccountId: accountId, label: label || 'Paycheck preview',
        amountCents: parseCash(amount || '0'), ...timing, active: true,
      });
      const finalMonth = timing.startDate.startsWith('9999-') ? '9999-12' : shiftMonth(timing.startDate.slice(0, 7), 12);
      const dates = incomeTimeline(candidate, { startDate: timing.startDate, endDate: monthWindow(finalMonth).endDate })
        .filter((entry) => entry.scheduleId === (schedule?.scheduleId ?? 'preview-income'))
        .slice(0, 5).map((entry) => formatDate(entry.effectiveDate)).join(' / ');
      return { dates: dates || 'No occurrences in the next 13 calendar months.' };
    } catch (cause) {
      return { error: cause instanceof Error ? cause.message : 'Enter valid income details to preview dates.' };
    }
  }
  const preview = previewDates();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    try {
      const next = upsertIncome(plan, {
        scheduleId: schedule?.scheduleId ?? crypto.randomUUID(),
        targetAccountId: accountId, label, amountCents: parseCash(amount),
        ...timing, active: schedule?.active ?? true,
      });
      await save(next, 'Income schedule saved on this device.');
      close();
    } catch (cause) { setError(saveError(cause)); }
  }

  return (
    <form className="editor" onSubmit={(event) => void submit(event)} aria-labelledby="income-form-title">
      <h2 id="income-form-title">{schedule ? 'Edit income schedule' : 'Add income schedule'}</h2>
      <fieldset disabled={busy}>
        <div className="form-grid">
          <div><label htmlFor="income-label">Income name</label>
            <input id="income-label" ref={nameInput} value={label} required maxLength={120} onChange={(event) => setLabel(event.target.value)} {...invalid} /></div>
          <div><label htmlFor="income-account">Receiving account</label>
            <select id="income-account" value={accountId} required onChange={(event) => setAccountId(event.target.value)} {...invalid}>
              {plan.accounts.filter((account) => account.kind === 'spendable').map((account) =>
                <option key={account.accountId} value={account.accountId}>{account.name}</option>)}
            </select></div>
          <div><label htmlFor="income-amount">Usual take-home pay (USD)</label>
            <input id="income-amount" inputMode="decimal" value={amount} required onChange={(event) => setAmount(event.target.value)} {...invalid} /></div>
        </div>
        <RecurrenceFields prefix="income" value={timing} onChange={setTiming} incomes={plan.incomeSchedules}
          errorId={error ? 'income-form-error' : undefined} />
        <p className="schedule-preview">{'dates' in preview
          ? <><strong>Next dates:</strong> {preview.dates}</>
          : <>Preview unavailable: {preview.error}</>}</p>
        {error && <p id="income-form-error" className="error" role="alert">{error}</p>}
        <div className="actions"><button type="submit">Save income schedule</button>
          <button type="button" className="secondary" onClick={close}>Cancel</button></div>
      </fieldset>
    </form>
  );
}

function ActualForm({ plan, occurrence, busy, save, close, selectMonth }: {
  plan: Plan; occurrence: IncomeOccurrence; busy: boolean; save: SavePlan;
  close: () => void; selectMonth: (month: string) => void;
}) {
  const [amount, setAmount] = useState(cashInput(occurrence.amountCents));
  const [date, setDate] = useState(occurrence.effectiveDate);
  const [error, setError] = useState('');
  const [reverting, setReverting] = useState(false);
  const amountInput = useRef<HTMLInputElement>(null);
  useEffect(() => { amountInput.current?.focus(); amountInput.current?.select(); }, []);
  const invalid = { 'aria-invalid': Boolean(error), 'aria-describedby': error ? 'actual-error' : undefined };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    try {
      await save(recordPaycheck(plan, {
        scheduleId: occurrence.scheduleId, nominalOccurrenceDate: occurrence.nominalDate,
        amountCents: parseCash(amount), actualDepositDate: date,
      }), 'Forecast paycheck adjusted. The ledger, Monthly Forecast and future planned amounts are unchanged.');
      selectMonth(date.slice(0, 7));
      close();
    } catch (cause) { setError(saveError(cause)); }
  }

  async function revert() {
    setError('');
    try {
      await save(revertPaycheck(plan, occurrence.scheduleId, occurrence.nominalDate),
        'Actual removed. The planned amount is used again unless the schedule is paused.');
      selectMonth(occurrence.nominalDate.slice(0, 7));
      close();
    } catch (cause) { setError(saveError(cause)); }
  }

  return <form className="editor" onSubmit={(event) => void submit(event)} aria-labelledby="actual-title">
    <h2 id="actual-title">{occurrence.source === 'actual' ? 'Edit forecast paycheck' : 'Adjust forecast paycheck'}</h2>
    <p>{occurrence.label} &middot; Scheduled for {formatDate(occurrence.nominalDate)}</p>
    <fieldset disabled={busy}>
      <div className="form-grid">
        <div><label htmlFor="actual-amount">Actual take-home pay (USD)</label>
          <input id="actual-amount" ref={amountInput} inputMode="decimal" value={amount} required
            onChange={(event) => setAmount(event.target.value)} {...invalid} /></div>
        <div><label htmlFor="actual-date">Actual deposit date</label>
          <input id="actual-date" type="date" value={date} required min="0001-01-01" max="9999-12-31"
            onChange={(event) => setDate(event.target.value)} {...invalid} /></div>
      </div>
      <p className="field-help">Changes this Savings Plan occurrence only. It does not create a ledger entry or update the Monthly Forecast. The usual paycheck stays unchanged.</p>
      {error && <p id="actual-error" className="error" role="alert">{error}</p>}
      <div className="actions"><button type="submit">Save actual paycheck</button>
        <button type="button" className="secondary" onClick={close}>Cancel</button>
        {occurrence.source === 'actual' && !reverting && <button type="button" className="text-button"
          onClick={() => setReverting(true)}>Revert to planned</button>}</div>
      {reverting && <div className="confirmation">
        <p>Remove the actual amount and deposit date? Paused schedules will no longer show this paycheck.</p>
        <div className="actions"><button type="button" onClick={() => void revert()}>Confirm revert</button>
          <button type="button" className="secondary" onClick={() => setReverting(false)}>Keep actual</button></div>
      </div>}
    </fieldset>
  </form>;
}

export function Income({ plan, busy, save, initialOccurrence, goToAccounts, embedded = false, onDraftChange, onActualClose }: {
  plan: Plan; busy: boolean; save: SavePlan; initialOccurrence?: IncomeOccurrence; goToAccounts: () => void; embedded?: boolean;
  onDraftChange?: (active: boolean) => void;
  onActualClose?: () => void;
}) {
  const [month, setMonth] = useState(initialOccurrence?.effectiveDate.slice(0, 7) ?? plan.asOfDate.slice(0, 7));
  const [editing, setEditing] = useState<IncomeSchedule | null | undefined>();
  const [actual, setActual] = useState<IncomeOccurrence | undefined>(initialOccurrence);
  const [error, setError] = useState('');
  const title = useRef<HTMLHeadingElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const actualTrigger = useRef<HTMLButtonElement | null>(null);
  const restoreFocus = useRef<'schedule' | 'actual' | undefined>(undefined);
  useEffect(() => { onDraftChange?.(editing !== undefined || actual !== undefined); }, [editing, actual, onDraftChange]);
  useEffect(() => {
    if (busy) return;
    if (restoreFocus.current === 'schedule' && editing === undefined) {
      addButton.current?.focus();
      restoreFocus.current = undefined;
    } else if (restoreFocus.current === 'actual' && actual === undefined) {
      if (actualTrigger.current?.isConnected) actualTrigger.current.focus();
      else title.current?.focus();
      restoreFocus.current = undefined;
    }
  }, [actual, editing, busy]);
  const hasSpendable = plan.accounts.some((account) => account.kind === 'spendable');
  const Heading = embedded ? 'h2' : 'h1';
  useEffect(() => {
    if (initialOccurrence) {
      setActual(initialOccurrence);
      setMonth(initialOccurrence.effectiveDate.slice(0, 7));
    }
  }, [initialOccurrence]);
  const result = useMemo<
    { ok: true; rows: IncomeOccurrence[]; summary: ReturnType<typeof incomeSummary> } |
    { ok: false; error: string }
  >(() => {
    try {
      const rows = incomeTimeline(plan, monthWindow(month));
      return { ok: true, rows, summary: incomeSummary(rows) };
    } catch {
      return { ok: false, error: 'Cannot calculate this income period. Check the month, schedule dates, and amount limits.' };
    }
  }, [plan, month]);

  async function toggle(schedule: IncomeSchedule) {
    setError('');
    try {
      await save(toggleIncome(plan, schedule.scheduleId), schedule.active
        ? 'Schedule paused. Recorded paychecks remain; unrecorded occurrences are excluded.'
        : 'Schedule resumed.');
    } catch (cause) { setError(saveError(cause)); }
  }

  function closeActual() {
    restoreFocus.current = 'actual';
    setActual(undefined);
    onActualClose?.();
  }

  return <section aria-labelledby="income-title">
    <div className="page-heading">
      <div><Heading id="income-title" ref={title} tabIndex={-1}>Income Sources</Heading><p>Schedule take-home pay for the savings projection.</p></div>
      {hasSpendable ? <button type="button" ref={addButton} hidden={editing !== undefined || Boolean(actual)}
        disabled={busy || editing !== undefined || Boolean(actual)} onClick={() => {
        setActual(undefined); setEditing(null);
      }}>Add income</button> : <button type="button" onClick={goToAccounts}>Add a spendable account</button>}
    </div>
    {actual && <ActualForm key={actual.id} plan={plan} occurrence={actual} busy={busy} save={save}
      close={closeActual} selectMonth={setMonth} />}
    {editing !== undefined && <IncomeForm key={editing?.scheduleId ?? 'new'} plan={plan} schedule={editing} busy={busy} save={save}
      close={() => { restoreFocus.current = 'schedule'; setEditing(undefined); }} />}
    <div className="period-picker">
      <div><label htmlFor="income-month">Income month</label><input id="income-month" type="month"
        value={month} required min="0001-01" max="9999-12" onChange={(event) => setMonth(event.target.value)} /></div>
      <div className="actions">
        <button type="button" className="secondary" disabled={!/^\d{4}-\d{2}$/.test(month) || month === '0001-01'}
          onClick={() => setMonth(shiftMonth(month, -1))}>Previous month</button>
        <button type="button" className="secondary" disabled={!/^\d{4}-\d{2}$/.test(month) || month === '9999-12'}
          onClick={() => setMonth(shiftMonth(month, 1))}>Next month</button>
      </div>
    </div>
    {!result.ok ? <p role="alert" className="error">{result.error}</p> : (
      <>
        <dl className="income-totals" aria-label={`Income totals for ${month}`}>
          <div><dt>Total take-home income</dt><dd>{formatCash(result.summary.totalCents)}</dd></div>
          <div><dt>Recorded actuals</dt><dd>{formatCash(result.summary.actualCents)}</dd></div>
          <div><dt>Still expected</dt><dd>{formatCash(result.summary.plannedCents)}</dd></div>
        </dl>
        <p className="field-help">Full calendar month, inclusive effective deposit dates. Income only, not account balance or spending money.</p>
        {result.rows.length === 0 ? <p className="empty-state">No income in this month. Add a schedule or choose another month.</p> : (
          <ol className="timeline">
            {result.rows.map((entry) => <li key={entry.id}>
              <div className="date-cell"><strong>{formatDate(entry.effectiveDate)}</strong>
                {entry.nominalDate !== entry.effectiveDate && <span>Scheduled: {formatDate(entry.nominalDate)}</span>}</div>
              <div><h2>{entry.label}</h2><p>{plan.accounts.find((account) => account.accountId === entry.accountId)?.name}</p></div>
              <div className="amount-cell"><strong>{formatCash(entry.amountCents)}</strong>
                <span>{entry.source === 'actual' ? 'Recorded actual' : 'Expected paycheck'}</span></div>
              <button type="button" className="secondary" disabled={busy || editing !== undefined || Boolean(actual)} aria-label={`${entry.source === 'actual' ? 'Edit forecast paycheck' : 'Adjust forecast paycheck'} ${entry.label} ${entry.nominalDate}`}
                onClick={(event) => { actualTrigger.current = event.currentTarget; setEditing(undefined); setActual(entry); }}>
                {entry.source === 'actual' ? 'Edit forecast' : 'Adjust forecast'}</button>
            </li>)}
          </ol>
        )}
      </>
    )}
    <div className="subsection"><h2>Income schedules</h2>
      {plan.incomeSchedules.length === 0 ? <p>No schedules yet.</p> : <ul className="item-list">
        {plan.incomeSchedules.map((schedule) => <li key={schedule.scheduleId}>
          <div><h3>{schedule.label ?? 'Income'}</h3><p>{describeRecurrence(schedule.recurrence)}</p>
            <p>{schedule.active ? 'Active' : 'Paused'} &middot; From {formatDate(schedule.startDate)}{schedule.endDate ? ` through ${formatDate(schedule.endDate)}` : ''}</p></div>
          <div className="amount-cell"><strong>{formatCash(schedule.amountCents)}</strong><span>Usual take-home pay</span></div>
          <div className="row-actions"><button type="button" className="secondary" disabled={busy || editing !== undefined || Boolean(actual)}
            aria-label={`Edit income ${schedule.label ?? 'Income'}`} onClick={() => { setActual(undefined); setEditing(schedule); }}>Edit</button>
            <button type="button" className="text-button" disabled={busy || editing !== undefined || Boolean(actual)}
              aria-label={`${schedule.active ? 'Pause' : 'Resume'} ${schedule.label ?? 'Income'}`} onClick={() => void toggle(schedule)}>
              {schedule.active ? 'Pause' : 'Resume'}</button></div>
        </li>)}
      </ul>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  </section>;
}
