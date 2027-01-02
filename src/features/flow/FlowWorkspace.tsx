import { useEffect, useMemo, useRef, useState } from 'react';
import {
  applyReserveChange, forecastMonths, groupSmallUses, plannedFlow, recordedFlow, type FlowLink, type ReserveChange,
} from '../../domain/flow';
import { planForecast } from '../../domain/forecast';
import type { LedgerDataset } from '../../domain/ledger';
import { formatCash, parseCash, PlanInputError } from '../../domain/money';
import type { Plan } from '../../domain/plan';
import { shiftMonth } from '../../domain/calendar';
import type { PlanRepository } from '../../storage/repository';
import { formatDay, formatMonth, formatSigned, transactionLabel } from '../bookkeeping/format';
import { ProjectionChart } from '../ProjectionChart';
import { formatDate } from '../shared';
import { FlowDiagram } from './FlowDiagram';
import { ReserveSnapshot } from './ReserveSnapshot';
import { useActivityLog } from '../activity/activityContext';

type Mode = 'recorded' | 'planned';
type PlanState = { status: 'loading' } | { status: 'none' } | { status: 'ready'; plan: Plan } | { status: 'error'; message: string };

const message = (cause: unknown, fallback: string) => cause instanceof Error && cause.message ? cause.message : fallback;

function findLink(links: readonly FlowLink[], id?: string): FlowLink | undefined {
  if (!id) return undefined;
  for (const link of links) {
    if (link.id === id) return link;
    const member = link.members && findLink(link.members, id);
    if (member) return member;
  }
  return undefined;
}

export function FlowWorkspace({
  ledger, ledgerLoading, ledgerError, month, today, visible, planRepository, planEpoch, planHasDrafts,
  onMonthChange, onPlanChanged, onOpenLedger, onOpenPlanning, onBusyChange, onDraftChange,
}: {
  ledger?: LedgerDataset;
  ledgerLoading: boolean;
  ledgerError: string;
  month: string;
  today: string;
  visible: boolean;
  planRepository: PlanRepository;
  planEpoch: number;
  planHasDrafts: boolean;
  onMonthChange: (month: string) => void;
  onPlanChanged: () => void;
  onOpenLedger: (month: string, categoryId?: string) => void;
  onOpenPlanning: () => void;
  /** Reports an in-flight Planning write so the app can hold navigation until it settles. */
  onBusyChange: (busy: boolean) => void;
  onDraftChange: (dirty: boolean) => void;
}) {
  const [mode, setMode] = useState<Mode>('recorded');
  const [selectedId, setSelectedId] = useState<string>();
  const [otherExpanded, setOtherExpanded] = useState(false);
  const [planState, setPlanState] = useState<PlanState>({ status: 'loading' });
  const [plannedMonth, setPlannedMonth] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [undoChange, setUndo] = useState<ReserveChange>();
  const busyRef = useRef(false);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const focusDetail = useRef(false);
  const returnFocus = useRef<HTMLElement | null>(null);
  const activity = useActivityLog();

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    void planRepository.load().then((plan) => {
      if (!cancelled) setPlanState(plan ? { status: 'ready', plan } : { status: 'none' });
    }, (cause: unknown) => {
      activity.failure('plan.load', cause, { view: 'flow' });
      if (!cancelled) setPlanState({ status: 'error', message: message(cause, 'Could not open the saved plan. Nothing was changed.') });
    });
    return () => { cancelled = true; };
  }, [planRepository, planEpoch, visible, activity]);

  useEffect(() => { setSelectedId(undefined); setOtherExpanded(false); }, [mode, month, plannedMonth]);
  useEffect(() => {
    if (focusDetail.current && selectedId) detailHeading.current?.focus();
    focusDetail.current = false;
  }, [selectedId]);

  const recorded = useMemo(() => {
    if (!ledger) return undefined;
    try { return { flow: groupSmallUses(recordedFlow(ledger, month)) }; }
    catch (cause) { return { error: message(cause, 'Could not add up this month safely. Check for an amount typed by mistake.') }; }
  }, [ledger, month]);

  const plan = planState.status === 'ready' ? planState.plan : undefined;
  const forecast = useMemo(() => {
    if (!plan) return undefined;
    try {
      const value = planForecast(plan);
      return { value, months: forecastMonths(value) };
    } catch (cause) { return { error: message(cause, 'The saved plan cannot be forecast yet. Open Savings Plan to check its inputs.') }; }
  }, [plan]);
  const activePlannedMonth = forecast?.months?.includes(plannedMonth ?? '') ? plannedMonth!
    : forecast?.months?.includes(month) ? month : forecast?.months?.[0];
  const planned = useMemo(() => {
    if (!plan || !forecast?.value || !activePlannedMonth) return undefined;
    try { return { flow: plannedFlow(plan, forecast.value, activePlannedMonth) }; }
    catch (cause) { return { error: message(cause, 'Could not read the planned flow for this month.') }; }
  }, [plan, forecast, activePlannedMonth]);

  function select(link: FlowLink) {
    focusDetail.current = true;
    const active = document.activeElement;
    // Picking a member inside the open detail keeps the original trigger, because the member button unmounts.
    if (active instanceof HTMLElement && active !== document.body && !active.closest('.flow-detail')) returnFocus.current = active;
    setSelectedId((current) => current === link.id ? undefined : link.id);
  }

  async function guarded(event: string, action: () => Promise<string>) {
    if (busyRef.current) return false;
    if (planHasDrafts) {
      activity.failure(event, new Error('Planning has unsaved changes.'));
      setError('Savings Plan has unsaved changes. Save or discard them there first, so nothing is lost.');
      return false;
    }
    busyRef.current = true;
    setBusy(true);
    onBusyChange(true);
    setError('');
    setStatus('');
    try {
      setStatus(await action());
      activity.action(event);
      onPlanChanged();
      return true;
    } catch (cause) {
      activity.failure(event, cause);
      setError(message(cause, 'Could not update Savings Plan. Your saved plan was not changed.'));
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
      onBusyChange(false);
    }
  }

  async function writeReserve(change: ReserveChange, direction: 'apply' | 'undo') {
    const current = await planRepository.load();
    if (!current) throw new PlanInputError('Savings Plan has no saved plan. Nothing was changed.');
    const updated = applyReserveChange(current, change, direction);
    await planRepository.save(updated);
    setPlanState({ status: 'ready', plan: updated });
  }

  // An undo belongs to the plan it changed; a restored or replaced plan drops it.
  const undo = undoChange && plan?.planId === undoChange.planId ? undoChange : undefined;

  const copyReserve = (change: ReserveChange) => guarded('reserve.copy', async () => {
    await writeReserve(change, 'apply');
    setUndo(change);
    return `Essential reserve copied to Savings Plan: ${formatCash(change.after.monthlyEssentialReserveCents ?? 0)} a month.`;
  });
  const undoReserve = () => guarded('reserve.undo', async () => {
    if (!undo) throw new PlanInputError('There is no reserve change to undo.');
    await writeReserve(undo, 'undo');
    setUndo(undefined);
    return undo.before.monthlyEssentialReserveCents === undefined ? 'Reserve change undone. Savings Plan has no essential reserve again.'
      : `Reserve change undone. Savings Plan is back to ${formatCash(undo.before.monthlyEssentialReserveCents)} a month.`;
  });

  const recordedFlowValue = recorded?.flow;
  const plannedFlowValue = planned?.flow;
  const selected = mode === 'recorded'
    ? recordedFlowValue && findLink([...recordedFlowValue.sources, ...recordedFlowValue.uses], selectedId)
    : plannedFlowValue && findLink([...plannedFlowValue.sources, ...plannedFlowValue.uses], selectedId);

  function recordedDetail(link: FlowLink) {
    if (!ledger || !recordedFlowValue) return null;
    const sources = recordedFlowValue.sources.filter((item) => item.kind === 'income' || item.kind === 'net-refund');
    const outflows = recordedFlowValue.uses.filter((item) => item.kind !== 'remainder');
    const sum = (links: FlowLink[]) => links.reduce((total, item) => total + item.cents, 0);
    if (link.kind === 'remainder') return <p>Income and net refunds {formatCash(sum(sources))} minus category outflows {formatCash(sum(outflows))} leaves {formatCash(link.cents)}. It is the part of this month’s recorded money not yet spent. It is not a bank balance and not confirmed saving.</p>;
    if (link.kind === 'unfunded') return <p>Category outflows {formatCash(sum(outflows))} exceed income and net refunds {formatCash(sum(sources))} by {formatCash(link.cents)}. Your records do not show whether savings, credit or something else covered it.</p>;
    if (link.kind === 'unconfirmed') return <>
      <p>No income is recorded for {formatMonth(month)} and zero income has not been confirmed, so {formatCash(link.cents)} of outflows have no recorded source.</p>
      <button type="button" className="secondary" onClick={() => onOpenLedger(month)}>Open {formatMonth(month)} in the ledger</button>
    </>;
    if (link.kind === 'other') return <>
      <p>The smallest categories are grouped so the drawing stays readable. Select one to see its entries.</p>
      <ul className="flow-members">{link.members?.map((member) => <li key={member.id}>
        <button type="button" className="text-button" onClick={() => select(member)}>{member.label}</button> {formatCash(member.cents)}
      </li>)}</ul>
    </>;
    const rows = ledger.transactions.filter((transaction) => link.transactionIds.includes(transaction.id))
      .sort((first, second) => first.localDate.localeCompare(second.localDate));
    return <>
      <p>{rows.length} {rows.length === 1 ? 'entry' : 'entries'} · {link.kind === 'net-refund' ? 'refunds exceed spending by' : link.kind === 'category' ? 'net spending' : 'total'} {formatCash(link.cents)}</p>
      {link.categoryId && <div className="actions"><button type="button" className="secondary" onClick={() => onOpenLedger(month, link.categoryId)}>
        {rows.length === 1 ? 'Open this entry in the ledger' : 'Open these entries in the ledger'}</button></div>}
      <ul className="flow-rows">{rows.map((transaction) => <li key={transaction.id}>
        <span>{formatDay(transaction.localDate)}</span><span>{transactionLabel(transaction, ledger)}</span>
        <span className="amount">{transaction.type === 'expense' ? '−' : '+'}{formatCash(parseCash(transaction.amount))}</span>
      </li>)}</ul>
    </>;
  }

  function plannedDetail(link: FlowLink) {
    if (!plannedFlowValue || !forecast?.value) return null;
    const flow = plannedFlowValue;
    if (link.kind === 'unallocated') return <p>Planned income {formatCash(flow.incomeCents)}{flow.reserveEntered ? ` minus essential reserve ${formatCash(flow.reserveCents)}` : ''} minus new saving {formatCash(flow.allocationCents)} leaves {formatCash(link.cents)}.{' '}
      {flow.reserveEntered ? 'Savings Plan does not decide whether this is safe to spend.' : 'No essential reserve is entered in Savings Plan, so this is unallocated, not safe-to-spend money.'}</p>;
    if (link.kind === 'unfunded') return <p>The essential reserve and new saving exceed planned income by {formatCash(link.cents)} this month. The plan would draw on existing spendable cash; check the forecast warnings in Savings Plan.</p>;
    const events = forecast.value.events.filter((event) => link.eventIds.includes(event.id));
    const destination = link.kind === 'allocation' ? flow.destinations.find((item) => `allocation:${item.accountId}` === link.id) : undefined;
    return <>
      <ul className="flow-rows">{events.map((event) => <li key={event.id}>
        <span>{formatDate(event.date)}</span><span>{event.label}</span>
        <span className="amount">{formatCash(event.kind === 'income' || event.kind === 'reserve' ? event.executedCents : event.newAllocationCents)}</span>
      </li>)}</ul>
      <p>{events.length} planned {events.length === 1 ? 'event' : 'events'} · total {formatCash(link.cents)}</p>
      {destination && (destination.purchasedFromCashCents > 0 || destination.movedInCents > 0 || destination.movedOutCents > 0) &&
        <p className="field-help">Inside {destination.name}: {destination.purchasedFromCashCents > 0 ? `purchases paid from its cash ${formatCash(destination.purchasedFromCashCents)}; ` : ''}
          net cash change {formatSigned(destination.netCashChangeCents)}. These are details of the same money, not extra saving.</p>}
    </>;
  }

  const recordedStatus = recordedFlowValue && ({
    'no-records': 'No records',
    'income-unconfirmed': 'Income unconfirmed',
    'recorded-so-far': 'Recorded so far',
  } as const)[recordedFlowValue.status];

  const detail = selected && <section className="flow-detail" aria-labelledby="flow-detail-title">
      <h2 id="flow-detail-title" ref={detailHeading} tabIndex={-1}>{selected.label} · {formatCash(selected.cents)}</h2>
      {mode === 'recorded' ? recordedDetail(selected) : plannedDetail(selected)}
      <button type="button" className="text-button" onClick={() => {
        setSelectedId(undefined);
        const target = returnFocus.current;
        requestAnimationFrame(() => { if (target?.isConnected) target.focus(); });
      }}>Close details</button>
    </section>;

  return <section className="flow-workspace" hidden={!visible} aria-labelledby="flow-title">
    <div className="ledger-heading">
      <div>
        <h1 id="flow-title">Wealth Flow</h1>
        <p>Where money went in a month, and where a plan would send it. Recorded and planned figures are kept separate.</p>
      </div>
    </div>
    <div className="ledger-toolbar">
      {mode === 'recorded' ? <div className="month-navigation" role="group" aria-label="Flow month">
        <button type="button" className="secondary" aria-label="Previous month" onClick={() => onMonthChange(shiftMonth(month, -1))}>‹</button>
        <label htmlFor="flow-month" className="visually-hidden">Month</label>
        <input id="flow-month" type="month" value={month} onChange={(event) => {
          if (/^\d{4}-(0[1-9]|1[0-2])$/.test(event.target.value)) onMonthChange(event.target.value);
        }} />
        <button type="button" className="secondary" aria-label="Next month" onClick={() => onMonthChange(shiftMonth(month, 1))}>›</button>
      </div> : forecast?.months && activePlannedMonth ? <label className="flow-planned-month" htmlFor="flow-planned-month">Planned month
        <select id="flow-planned-month" value={activePlannedMonth} onChange={(event) => setPlannedMonth(event.target.value)}>
          {forecast.months.map((value) => <option key={value} value={value}>{formatMonth(value)}</option>)}
        </select>
      </label> : <span className="flow-toolbar-spacer" />}
      <div className="view-switch" role="group" aria-label="Flow source">
        <button type="button" aria-pressed={mode === 'recorded'} onClick={() => { if (mode !== 'recorded') activity.action('navigate.flow-mode', { to: 'recorded' }); setMode('recorded'); setStatus(''); }}>Recorded</button>
        <button type="button" aria-pressed={mode === 'planned'} onClick={() => { if (mode !== 'planned') activity.action('navigate.flow-mode', { to: 'planned' }); setMode('planned'); setStatus(''); }}>Planned</button>
      </div>
    </div>
    {status && <p role="status" className="ledger-status">{status}</p>}
    {error && <p role="alert" className="error">{error}</p>}

    {mode === 'recorded' && (ledgerLoading ? <p role="status">Opening your local ledger…</p> : !ledger ? <p className="error" role="alert">{ledgerError || 'The ledger is unavailable.'}</p> : <>
      {recorded?.error && <p className="error" role="alert">{recorded.error}</p>}
      {recordedFlowValue && <>
        <dl className="ledger-totals" aria-label={`${formatMonth(month)} recorded totals`}>
          <div><dt>Recorded income</dt><dd>{formatCash(recordedFlowValue.incomeCents)}</dd></div>
          <div><dt>Net expenses</dt><dd>{formatSigned(recordedFlowValue.netExpenseCents)}</dd></div>
          <div className={recordedFlowValue.recordedNetCents < 0 ? 'negative' : undefined}><dt>Recorded net</dt><dd>{formatSigned(recordedFlowValue.recordedNetCents)}</dd></div>
        </dl>
        <p className="flow-status"><strong>{recordedStatus}</strong>{' · '}
          {recordedFlowValue.status === 'no-records' ? `Nothing is recorded for ${formatMonth(month)}.`
            : recordedFlowValue.status === 'income-unconfirmed' ? 'Outflows are shown, but income has not been recorded or confirmed as zero.'
              : 'A month is never assumed complete from the date.'}
          {recordedFlowValue.transferCount > 0 && ` ${recordedFlowValue.transferCount} ${recordedFlowValue.transferCount === 1 ? 'transfer is' : 'transfers are'} left out.`}</p>
        {recordedFlowValue.status !== 'no-records' && <FlowDiagram flow={recordedFlowValue} title={`Where ${formatMonth(month)}’s recorded money went`}
          summary={`Sources ${recordedFlowValue.sources.map((link) => `${link.label} ${formatCash(link.cents)}`).join(', ')}. Uses ${recordedFlowValue.uses.map((link) => `${link.label} ${formatCash(link.cents)}`).join(', ')}.`}
          note={recordedFlowValue.sources.some((link) => link.kind === 'net-refund') ? `Categories where refunds exceed spending are shown as sources, so both sides total ${formatCash(recordedFlowValue.totalCents)} rather than recorded income.` : undefined}
          selectedId={selectedId} onSelect={select} otherExpanded={otherExpanded} onToggleOther={() => setOtherExpanded((value) => !value)} detail={detail} />}
      </>}
    </>)}

    {mode === 'planned' && (planState.status === 'loading' ? <p role="status">Opening your saved plan…</p>
      : planState.status === 'error' ? <p className="error" role="alert">{planState.message}</p>
        : planState.status === 'none' ? <div className="ledger-notice"><p>No saved plan yet. Add income and savings destinations in Savings Plan to see a planned flow.</p>
          <button type="button" className="secondary" onClick={onOpenPlanning}>Open Savings Plan</button></div>
          : forecast?.error ? <div className="ledger-notice"><p className="error">{forecast.error}</p>
            <button type="button" className="secondary" onClick={onOpenPlanning}>Open Savings Plan</button></div>
            : <>
              {planned?.error && <p className="error" role="alert">{planned.error}</p>}
              {plannedFlowValue && forecast?.value && plan && <>
                <dl className="ledger-totals" aria-label={`${formatMonth(plannedFlowValue.month)} planned totals`}>
                  <div><dt>Planned income</dt><dd>{formatCash(plannedFlowValue.incomeCents)}</dd></div>
                  <div><dt>New saving</dt><dd>{formatCash(plannedFlowValue.allocationCents)}</dd></div>
                  <div className={plannedFlowValue.unallocatedCents < 0 ? 'negative' : undefined}><dt>{plannedFlowValue.reserveEntered ? 'Unallocated after reserve' : 'Unallocated'}</dt>
                    <dd>{formatSigned(plannedFlowValue.unallocatedCents)}</dd></div>
                </dl>
                <details className="flow-assumptions"><summary>Assumptions behind this planned month</summary>
                  <ul>
                    <li>From the saved Savings Plan, not from your records or Monthly Forecast. Drafts are not included.</li>
                    <li>Forecast period {formatDate(forecast.value.window.startDate)} to {formatDate(forecast.value.window.endDate)}{plannedFlowValue.partial ? '; this month is only partly inside it' : ''}.</li>
                    <li>{plannedFlowValue.reserveEntered ? `Essential reserve ${formatCash(plan.settings.monthlyEssentialReserveCents ?? 0)} a month, set in Savings Plan.` : 'No essential reserve is entered, so the remainder is unallocated, not safe-to-spend money.'}</li>
                    <li>New saving counts spendable money moving into a savings or investing destination, or buying directly from spendable cash. Moves between owned savings accounts and purchases paid from a destination’s own cash are not counted again.</li>
                    <li>{forecast.value.mode === 'hypothetical' ? 'Hypothetical returns you entered are used for purchase prices and balances. They are not predictions.' : 'Contribution-only: prices stay at your reference prices.'}</li>
                  </ul>
                </details>
                {plannedFlowValue.totalCents === 0 && plannedFlowValue.unmet.length === 0
                  ? <p className="field-help">No planned income, reserve or saving falls in {formatMonth(plannedFlowValue.month)}.</p>
                  : <FlowDiagram flow={plannedFlowValue} title={`Planned flow for ${formatMonth(plannedFlowValue.month)}`}
                    summary={`Sources ${plannedFlowValue.sources.map((link) => `${link.label} ${formatCash(link.cents)}`).join(', ')}. Uses ${plannedFlowValue.uses.map((link) => `${link.label} ${formatCash(link.cents)}`).join(', ')}.`}
                    selectedId={selectedId} onSelect={select} detail={detail} />}
                {plannedFlowValue.unmet.length > 0 && <section className="flow-unmet" aria-labelledby="flow-unmet-title">
                  <h2 id="flow-unmet-title">Unmet commitments</h2>
                  <p className="field-help">Planned moves the source account could not fully cover. A transfer is skipped entirely when its source is short, so the amount not moved can exceed the funding gap. They are not part of the flow above.</p>
                  <ul className="flow-rows">{plannedFlowValue.unmet.map((item) => <li key={item.eventId}>
                    <span>{formatDate(item.date)}</span><span>{item.label}</span>
                    <span className="amount negative">{item.shortfallCents === item.unfundedCents
                      ? `${formatCash(item.unfundedCents)} short of ${formatCash(item.requestedCents)}`
                      : `${formatCash(item.unfundedCents)} not moved · funding gap ${formatCash(item.shortfallCents)}`}</span>
                  </li>)}</ul>
                </section>}
                {plannedFlowValue.negativeCash.length > 0 && <section className="flow-unmet" aria-labelledby="flow-negative-title">
                  <h2 id="flow-negative-title">Spendable cash below zero</h2>
                  <p className="field-help">The forecast takes these accounts below zero during {formatMonth(plannedFlowValue.month)}, for example when the reserve or a saving move comes before payday. The monthly totals above are unchanged; check the timing in Savings Plan.</p>
                  <ul className="flow-rows">{plannedFlowValue.negativeCash.map((item) => <li key={item.accountId}>
                    <span>{formatDate(item.date)}</span><span>{item.name} (lowest point)</span>
                    <span className="amount negative">−{formatCash(item.shortfallCents)}</span>
                  </li>)}</ul>
                </section>}
                {plannedFlowValue.destinations.length > 0 && <div className="table-scroll" role="region" tabIndex={0} aria-label="Planned destination details">
                  <table className="flow-destinations">
                    <caption>Inside each destination this month</caption>
                    <thead><tr><th scope="col">Account</th><th scope="col">New saving</th><th scope="col">Bought from its cash</th>
                      <th scope="col">Moved in</th><th scope="col">Moved out</th><th scope="col">Net cash change</th></tr></thead>
                    <tbody>{plannedFlowValue.destinations.map((item) => <tr key={item.accountId}>
                      <th scope="row">{item.name}</th><td>{formatCash(item.allocationCents)}</td><td>{formatCash(item.purchasedFromCashCents)}</td>
                      <td>{formatCash(item.movedInCents)}</td><td>{formatCash(item.movedOutCents)}</td><td>{formatSigned(item.netCashChangeCents)}</td>
                    </tr>)}</tbody>
                  </table>
                </div>}
                <section className="flow-accumulation" aria-labelledby="flow-accumulation-title">
                  <h2 id="flow-accumulation-title">Projected balances</h2>
                  <p className="field-help">What the plan’s savings destinations could accumulate by {formatDate(forecast.value.window.endDate)}.
                    {' '}{forecast.value.mode === 'hypothetical' ? 'Dashed lines show starting balance plus net contributions; solid lines add the hypothetical returns you entered.' : 'Contribution-only baseline. Turn on hypothetical returns in Savings Plan settings to compare.'}
                    {' '}Actual net worth is not shown: it needs dated asset and liability balances, which Wealthflow does not record.</p>
                  <ProjectionChart plan={plan} forecast={forecast.value} />
                </section>
              </>}
            </>)}


    {mode === 'recorded' && ledger && <ReserveSnapshot ledger={ledger} today={today} plan={plan} onOpenPlanning={onOpenPlanning}
      planMessage={planState.status === 'none' ? 'Savings Plan has no saved plan yet. Open Savings Plan and add a spendable account before copying an estimate.'
        : planState.status === 'error' ? planState.message : undefined}
      planHasDrafts={planHasDrafts} busy={busy} undo={undo} onCopy={copyReserve} onUndo={undoReserve} onDraftChange={onDraftChange} />}
  </section>;
}
