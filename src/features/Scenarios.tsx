import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { planForecast } from '../domain/forecast';
import { Precise } from '../domain/investments';
import { cashInput, formatCash, parseCash, PlanInputError } from '../domain/money';
import type { Plan } from '../domain/plan';
import { changeScenario, createScenario, scenarioForApply, scenarioHasChanges, scenarioIsCurrent } from '../domain/scenarios';
import { ProjectionChart } from './ProjectionChart';
import { RecurrenceFields } from './RecurrenceFields';
import { describeRecurrence, parsePercentage, saveError, type SavePlan, type Timing } from './shared';

export function Scenarios({ baseline, busy, hasBaselineDrafts, save, onPendingChange, openRequest = 0 }: {
  baseline: Plan; busy: boolean; hasBaselineDrafts: boolean; save: SavePlan; onPendingChange?: (pending: boolean) => void;
  openRequest?: number;
}) {
  const id = useId();
  const [scenario, setScenario] = useState(() => createScenario(baseline));
  const [open, setOpen] = useState(false);
  const [epoch, setEpoch] = useState(0);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [editorDirty, setEditorDirty] = useState(false);
  const confirmation = useRef<HTMLHeadingElement>(null);
  const applyButton = useRef<HTMLButtonElement>(null);
  const restartButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const disclosure = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!openRequest || !disclosure.current) return;
    disclosure.current.open = true;
    summary.current?.focus({ preventScroll: true });
    disclosure.current.scrollIntoView?.({ block: 'start' });
  }, [openRequest]);
  const current = scenarioIsCurrent(scenario, baseline);
  const changed = scenarioHasChanges(scenario);
  useEffect(() => { onPendingChange?.(changed || editorDirty); }, [changed, editorDirty, onPendingChange]);
  useEffect(() => { if (confirming) confirmation.current?.focus(); }, [confirming]);
  useEffect(() => {
    if (restoreFocus.current && !confirming && !busy) {
      restartButton.current?.focus();
      restoreFocus.current = false;
    }
  }, [confirming, busy]);
  const comparison = useMemo(() => {
    if (!open || !current) return undefined;
    try { return { ok: true as const, saved: planForecast(scenario.baseline), alternative: planForecast(scenario.plan) }; }
    catch (cause) { return { ok: false as const, error: cause instanceof Error ? cause.message : 'Cannot calculate this scenario.' }; }
  }, [open, current, scenario]);
  const cashStatus = (value: string) => value === 'negative' ? 'Projected negative cash' :
    value === 'nonnegative' ? 'Nonnegative under entered assumptions' : 'Not yet evaluable';
  const bufferStatus = (value: string) => value === 'below-buffer' ? 'Below your buffer' :
    value === 'above-buffer' ? 'At or above your buffer' : value === 'not-provided' ? 'No buffer entered' : 'Not yet evaluable';
  const holdingPairs = new Map<string, { accountId: string; assetId: string }>();
  if (comparison?.ok) {
    for (const holding of [...comparison.saved.holdings, ...comparison.alternative.holdings]) {
      holdingPairs.set(JSON.stringify([holding.accountId, holding.assetId]), {
        accountId: holding.accountId, assetId: holding.assetId,
      });
    }
  }

  function reset() {
    setScenario(createScenario(baseline));
    setEpoch((value) => value + 1);
    setConfirming(false);
    setEditorDirty(false);
    setError('');
    setStatus('Scenario restarted from the saved plan. Nothing was saved.');
  }

  async function apply() {
    setError('');
    if (hasBaselineDrafts || editorDirty) {
      setError('Save or cancel plan editors and update or discard scenario editor changes before applying.');
      return;
    }
    try {
      const next = scenarioForApply(scenario, baseline);
      await save(next, 'Scenario applied to the saved plan. Forecast updated.');
      setScenario(createScenario(next));
      setEpoch((value) => value + 1);
      setEditorDirty(false);
      restoreFocus.current = true;
      setConfirming(false);
      setStatus('Scenario applied. This is now the saved baseline.');
    } catch (cause) { setError(saveError(cause)); }
  }

  return <details className="scenario-disclosure" ref={disclosure} onToggle={(event) => {
    const nextOpen = event.currentTarget.open;
    if (nextOpen && !current && !changed && !editorDirty) {
      setScenario(createScenario(baseline));
      setEpoch((value) => value + 1);
    }
    setOpen(nextOpen);
  }}>
    <summary ref={summary}>Explore a scenario{changed && <span className="draft-badge"> · not applied</span>}</summary>
    <section aria-labelledby={`${id}-title`} className="scenario-body">
      <h2 id={`${id}-title`}>What if I change my contributions?</h2>
      <p>Try amounts, dates or your own returns. The saved plan stays unchanged until you apply.</p>
      {open && !current && <p className="warning-text" role="alert">The saved plan changed. Your scenario is kept, but its comparison is stale. Restart before applying.</p>}
      <ScenarioEditor key={epoch} scenarioPlan={scenario.plan} busy={busy || !current} onDirtyChange={setEditorDirty} onChange={(changes) => {
        setScenario(changeScenario(scenario, changes));
        setConfirming(false);
        setStatus('Scenario updated. Saved plan unchanged.');
      }} />
      {open && status && <p role="status">{status}</p>}
      {comparison && !comparison.ok && <p className="error" role="alert">{comparison.error}</p>}
      {comparison?.ok && <section aria-label="Scenario comparison">
        <h3>Saved plan vs scenario</h3>
        <div className="table-scroll" role="region" aria-label="Scenario comparison table" tabIndex={0}>
          <table><caption>Same period and starting balances. Both projections use their own stated price assumptions.</caption>
            <thead><tr><th scope="col">Measure</th><th scope="col">Saved plan</th><th scope="col">Scenario</th></tr></thead>
            <tbody>
              <tr><th scope="row">New saving allocations</th><td>{formatCash(comparison.saved.newAllocationsCents)}</td><td>{formatCash(comparison.alternative.newAllocationsCents)}</td></tr>
              <tr><th scope="row">Contribution rate</th><td>{comparison.saved.savingRatePercent === null ? 'N/A' : `${comparison.saved.savingRatePercent.toFixed(2)}%`}</td>
                <td>{comparison.alternative.savingRatePercent === null ? 'N/A' : `${comparison.alternative.savingRatePercent.toFixed(2)}%`}</td></tr>
              <tr><th scope="row">Ending destination balances</th><td>{formatCash(comparison.saved.destinationWealthCents)}</td><td>{formatCash(comparison.alternative.destinationWealthCents)}</td></tr>
              <tr><th scope="row">{comparison.saved.afterReserveCents === undefined ? 'Unallocated before living expenses' : 'Remaining after reserve'}</th>
                <td>{formatCash(comparison.saved.afterReserveCents ?? comparison.saved.unallocatedCents)}</td>
                <td>{formatCash(comparison.alternative.afterReserveCents ?? comparison.alternative.unallocatedCents)}</td></tr>
              <tr><th scope="row">Cashflow</th><td>{cashStatus(comparison.saved.cashflow)}</td><td>{cashStatus(comparison.alternative.cashflow)}</td></tr>
              <tr><th scope="row">Buffer status</th><td>{bufferStatus(comparison.saved.bufferStatus)}</td><td>{bufferStatus(comparison.alternative.bufferStatus)}</td></tr>
              {comparison.saved.minimumSpendable.map((minimum) => {
                const other = comparison.alternative.minimumSpendable.find((entry) => entry.accountId === minimum.accountId);
                return <tr key={minimum.accountId}><th scope="row">{baseline.accounts.find((account) => account.accountId === minimum.accountId)?.name} minimum cash</th>
                  <td>{formatCash(minimum.cents)}</td><td>{other ? formatCash(other.cents) : 'Unavailable'}</td></tr>;
              })}
              {comparison.saved.accounts.filter((account) => baseline.accounts.find((entry) => entry.accountId === account.accountId)?.kind !== 'spendable')
                .map((account) => {
                  const other = comparison.alternative.accounts.find((entry) => entry.accountId === account.accountId);
                  return <tr key={account.accountId}><th scope="row">{baseline.accounts.find((entry) => entry.accountId === account.accountId)?.name} ending balance</th>
                    <td>{formatCash(account.endingWealthCents)}</td><td>{other ? formatCash(other.endingWealthCents) : 'Unavailable'}</td></tr>;
                })}
              {[...holdingPairs.values()].map((holding) => {
                const original = comparison.saved.holdings.find((entry) => entry.accountId === holding.accountId && entry.assetId === holding.assetId);
                const alternative = comparison.alternative.holdings.find((entry) => entry.accountId === holding.accountId && entry.assetId === holding.assetId);
                const name = baseline.assetReferences.find((asset) => asset.assetId === holding.assetId)?.identifier;
                return <tr key={`${holding.accountId}-${holding.assetId}`}><th scope="row">{name} ending units · {baseline.accounts.find((account) => account.accountId === holding.accountId)?.name}</th>
                  <td>{original ? new Precise(original.endingUnits).toFixed(6) : '0.000000'}</td>
                  <td>{alternative ? new Precise(alternative.endingUnits).toFixed(6) : '0.000000'}</td></tr>;
              })}
            </tbody>
          </table>
        </div>
        <p className="field-help">Saved prices: {comparison.saved.mode === 'hypothetical' ? 'hypothetical returns' : 'fixed manual prices'}.
          {' '}Scenario prices: {comparison.alternative.mode === 'hypothetical' ? 'hypothetical returns' : 'fixed manual prices'}.
          {' '}Negative cash or funding warnings still matter even when a target is met.</p>
        {(comparison.alternative.cashflow === 'negative' || comparison.alternative.warnings.some((warning) => warning.kind.startsWith('unfunded'))) &&
          <p className="warning-text">The scenario has projected cash or purchase funding shortfalls. Review the comparison before applying.</p>}
        <ProjectionChart plan={scenario.baseline} forecast={comparison.saved} scenarioPlan={scenario.plan} scenarioForecast={comparison.alternative} />
      </section>}
      <div className="actions">
        <button type="button" ref={applyButton} disabled={busy || !current || !changed || hasBaselineDrafts || editorDirty || !comparison?.ok}
          aria-describedby={`${id}-apply-help`} onClick={() => {
            setConfirming(true);
          }}>Apply scenario to saved plan</button>
        <button type="button" className="secondary" ref={restartButton} disabled={busy} onClick={reset}>Restart scenario from saved plan</button>
      </div>
      <p id={`${id}-apply-help`} className="field-help">{editorDirty ? 'Update or discard scenario editor changes before applying the displayed comparison.' : hasBaselineDrafts
        ? 'Save or cancel your plan editors first; their drafts are not part of this scenario.'
        : 'Applying replaces the saved contribution schedules and assumptions after confirmation. Export a backup first if you want to keep the old plan.'}</p>
      {confirming && <div className="confirmation">
        <h3 ref={confirmation} tabIndex={-1}>Apply this scenario?</h3>
        <p>The current saved baseline will be replaced by these scenario inputs. Nothing is traded or uploaded.</p>
        <div className="actions"><button type="button" disabled={busy || !current || hasBaselineDrafts || editorDirty} onClick={() => void apply()}>Confirm apply scenario</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => { setConfirming(false); applyButton.current?.focus(); }}>Keep saved plan</button></div>
      </div>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  </details>;
}

type Changes = Parameters<typeof changeScenario>[1];
function ScenarioEditor({ scenarioPlan, busy, onChange, onDirtyChange }: {
  scenarioPlan: Plan; busy: boolean; onChange: (changes: Changes) => void; onDirtyChange: (dirty: boolean) => void;
}) {
  const options = [
    ...scenarioPlan.transferSchedules.map((schedule) => ({ key: JSON.stringify(['transfer', schedule.scheduleId]), kind: 'transfer' as const, schedule })),
    ...scenarioPlan.purchaseSchedules.map((schedule) => ({ key: JSON.stringify(['purchase', schedule.scheduleId]), kind: 'purchase' as const, schedule })),
  ];
  const [selection, setSelection] = useState(options[0]?.key ?? '');
  const selected = options.find((option) => option.key === selection);
  const [amount, setAmount] = useState(selected ? cashInput(selected.schedule.amountCents) : '');
  const [timing, setTiming] = useState<Timing>(selected ? {
    recurrence: selected.schedule.recurrence, startDate: selected.schedule.startDate, endDate: selected.schedule.endDate,
  } : { startDate: scenarioPlan.asOfDate, recurrence: { type: 'once', anchorDate: scenarioPlan.asOfDate, weekendPolicy: 'none' } });
  const [active, setActive] = useState(selected?.schedule.active ?? true);
  const [assetId, setAssetId] = useState(scenarioPlan.assetReferences[0]?.assetId ?? '');
  const [annualReturn, setAnnualReturn] = useState(String(scenarioPlan.assetReferences[0]?.annualPriceReturnPercent ?? 0));
  const [growth, setGrowth] = useState(scenarioPlan.settings.useHypotheticalReturns ?? false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  const invalid = { 'aria-invalid': Boolean(error), 'aria-describedby': error ? 'scenario-editor-error' : undefined };
  function discard() {
    if (selected) {
      setAmount(cashInput(selected.schedule.amountCents));
      setTiming({ recurrence: selected.schedule.recurrence, startDate: selected.schedule.startDate, endDate: selected.schedule.endDate });
      setActive(selected.schedule.active);
    }
    setAnnualReturn(String(scenarioPlan.assetReferences.find((asset) => asset.assetId === assetId)?.annualPriceReturnPercent ?? 0));
    setGrowth(scenarioPlan.settings.useHypotheticalReturns ?? false);
    setDirty(false);
    setError('');
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    try {
      const changes: Changes = {};
      if (growth !== Boolean(scenarioPlan.settings.useHypotheticalReturns)) changes.useHypotheticalReturns = growth;
      if (selected) {
        const schedule = { scheduleId: selected.schedule.scheduleId, amountCents: parseCash(amount),
          ...timing, endDate: timing.endDate ?? null, active };
        if (selected.kind === 'transfer') changes.transfers = [schedule];
        else changes.purchases = [schedule];
      }
      if (assetId) {
        const annualPriceReturnPercent = parsePercentage(annualReturn);
        if (annualPriceReturnPercent !== scenarioPlan.assetReferences.find((asset) => asset.assetId === assetId)?.annualPriceReturnPercent) {
          changes.returns = [{ assetId, annualPriceReturnPercent }];
        }
      }
      if (!selected && !assetId) throw new PlanInputError('Add a transfer, purchase or asset before exploring a scenario.');
      onChange(changes);
      setDirty(false);
    } catch (cause) { setError(saveError(cause)); }
  }
  return <form className="scenario-editor" onSubmit={submit}>
    <fieldset disabled={busy}>
      {options.length > 0 ? <>
        <label htmlFor="scenario-schedule">Scenario schedule</label>
        <select id="scenario-schedule" value={selection} disabled={dirty || busy} onChange={(event) => {
          const option = options.find((entry) => entry.key === event.target.value);
          if (!option) return;
          setSelection(option.key); setAmount(cashInput(option.schedule.amountCents)); setActive(option.schedule.active);
          setTiming({ recurrence: option.schedule.recurrence, startDate: option.schedule.startDate, endDate: option.schedule.endDate });
        }}>{options.map((option) => <option key={option.key} value={option.key}>
          {option.kind === 'transfer' ? 'Transfer' : 'Purchase'}: {option.schedule.label ?? option.schedule.scheduleId} · {formatCash(option.schedule.amountCents)} · {describeRecurrence(option.schedule.recurrence)}
        </option>)}</select>
        <div className="form-grid"><div><label htmlFor="scenario-amount">Scenario amount (USD)</label>
          <input id="scenario-amount" required inputMode="decimal" value={amount} {...invalid}
            onChange={(event) => { setAmount(event.target.value); setDirty(true); }} /></div>
          <label className="check-label"><input type="checkbox" checked={active} onChange={(event) => { setActive(event.target.checked); setDirty(true); }} />Schedule active in scenario</label>
        </div>
        <RecurrenceFields prefix="scenario" value={timing} incomes={scenarioPlan.incomeSchedules} allowLinked
          errorId={error ? 'scenario-editor-error' : undefined} onChange={(next) => { setTiming(next); setDirty(true); }} />
      </> : <p className="field-help">Add a transfer or purchase to compare contribution schedules.</p>}
      <details><summary>Scenario price assumptions</summary>
        <label className="check-label"><input type="checkbox" checked={growth}
          onChange={(event) => { setGrowth(event.target.checked); setDirty(true); }} />Use hypothetical returns in scenario</label>
        {scenarioPlan.assetReferences.length > 0 && <div className="form-grid">
          <div><label htmlFor="scenario-asset">Scenario asset</label><select id="scenario-asset" value={assetId} disabled={dirty || busy}
            onChange={(event) => { setAssetId(event.target.value); setAnnualReturn(String(scenarioPlan.assetReferences.find((asset) => asset.assetId === event.target.value)?.annualPriceReturnPercent ?? 0)); }}>
            {scenarioPlan.assetReferences.map((asset) => <option key={asset.assetId} value={asset.assetId}>{asset.identifier}</option>)}
          </select></div>
          <div><label htmlFor="scenario-return">Scenario annual price return (%)</label><input id="scenario-return" required inputMode="decimal"
            value={annualReturn} {...invalid} onChange={(event) => { setAnnualReturn(event.target.value); setDirty(true); }} /></div>
        </div>}
        <p className="field-help">Fixed manual prices when unchecked. Returns are your hypothetical assumptions, not recommendations.</p>
      </details>
      {dirty && <p className="field-help">Update or discard editor changes before selecting another schedule or applying the comparison.</p>}
      {error && <p id="scenario-editor-error" className="error" role="alert">{error}</p>}
      <div className="actions"><button type="submit">Update scenario comparison</button>
        {dirty && <button type="button" className="secondary" onClick={discard}>Discard editor changes</button>}</div>
    </fieldset>
  </form>;
}
