import { useRef, useState, type ReactNode } from 'react';
import { monthlyForecastMetrics, type Forecast, type ForecastWarning } from '../domain/forecast';
import { Precise } from '../domain/investments';
import { formatCash } from '../domain/money';
import type { Plan } from '../domain/plan';
import { formatDate } from './shared';
import { ProjectionChart } from './ProjectionChart';

export type ForecastResult = { ok: true; value: Forecast } | { ok: false; error: string };

function units(value: string) {
  return new Precise(value).toFixed(6).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}
function rate(value: number | null) {
  return value === null ? 'N/A' : `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value)}%`;
}

export function ForecastContext({ result, hasDrafts = false }: { result: ForecastResult; hasDrafts?: boolean }) {
  if (!result.ok) return <div className="mobile-context">Forecast unavailable. Check the message below.</div>;
  const value = result.value;
  return <div className="mobile-context" aria-label="Persistent forecast context">
    <div><span>Contribution rate</span><strong>{rate(value.savingRatePercent)}</strong></div>
    <div><span>Destinations</span><strong>{formatCash(value.destinationWealthCents)}</strong></div>
    <div><span>{value.afterReserveCents === undefined ? 'Unallocated' : 'After reserve'}</span>
      <strong>{formatCash(value.afterReserveCents ?? value.unallocatedCents)}</strong></div>
    <small>{value.window.startDate} to {value.window.endDate}{value.afterReserveCents === undefined ? ' · before living expenses' : ''}
      {value.cashflow === 'negative' ? ' · cash shortfall' : value.bufferStatus === 'below-buffer' ? ' · below buffer' : ''}
      {hasDrafts ? ' · drafts not included' : ''}</small>
  </div>;
}

export function ForecastSummary({ plan, result, hasDrafts = false, projectionControls, onExploreScenario }: {
  plan: Plan; result: ForecastResult; hasDrafts?: boolean; projectionControls?: ReactNode; onExploreScenario?: () => void;
}) {
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [eventLimit, setEventLimit] = useState(50);
  const [holdingsOpen, setHoldingsOpen] = useState(false);
  const fundingHeading = useRef<HTMLHeadingElement>(null);
  const fundingDetails = useRef<HTMLDetailsElement>(null);
  const accountName = (id: string) => plan.accounts.find((account) => account.accountId === id)?.name ?? 'Account';
  const assetName = (id: string) => plan.assetReferences.find((asset) => asset.assetId === id)?.identifier ?? 'Asset';
  function describeWarning(warning: ForecastWarning) {
    const action = warning.kind === 'negative-cash' ? 'Cash below zero' :
      warning.kind === 'below-buffer' ? 'Below chosen buffer' :
        warning.kind === 'unfunded-transfer' ? 'Internal transfer skipped; funding shortfall' : 'Purchase funding shortfall';
    return `${formatDate(warning.date)} · ${accountName(warning.accountId)} · ${action}: ${formatCash(warning.shortfallCents)}`;
  }
  if (!result.ok) return <aside className="forecast-summary" aria-label="Forecast results">
    <h2>Forecast results</h2><p className="error" role="alert">{result.error}</p>
  </aside>;
  const value = result.value;
  const targetText = value.targetStatus === 'no-target' ? 'No target set' :
    value.targetStatus === 'no-income' ? 'No income to compare with your target' :
      `${value.targetStatus === 'on-target' ? 'On' : value.targetStatus === 'above-target' ? 'Above' : 'Below'} your ${plan.settings.desiredSavingsRatePercent}% target`;
  const seenWarnings = new Set<string>();
  const warnings = value.warnings.filter((warning) => {
    const key = JSON.stringify([warning.kind, warning.accountId]);
    if (seenWarnings.has(key)) return false;
    seenWarnings.add(key);
    return true;
  });
  return <aside className="forecast-summary" aria-label="Forecast results">
    <div className="forecast-heading">
      <h2>Forecast results</h2>
      <p className="forecast-period">{formatDate(value.window.startDate)} to {formatDate(value.window.endDate)}</p>
      <p className="field-help">Saved plan · {value.mode === 'contributions-only' ? 'Contribution-only, fixed manual prices' : 'Hypothetical price returns enabled'}</p>
      <div className="projection-actions">
        {warnings.length > 0 && <button type="button" className="forecast-risk" onClick={() => {
          if (fundingDetails.current) fundingDetails.current.open = true;
          fundingHeading.current?.scrollIntoView?.({ block: 'start' });
          fundingHeading.current?.focus({ preventScroll: true });
        }}>{value.cashflow === 'negative' ? 'Cash shortfall' : value.bufferStatus === 'below-buffer' ? 'Below cash buffer' : 'Funding shortfall'}<span className="visually-hidden"> details</span></button>}
        {onExploreScenario && <button type="button" className="secondary" onClick={onExploreScenario}>Explore scenario</button>}
      </div>
    </div>
    {hasDrafts && <p className="draft-note">Unsaved drafts are kept in their sections. Save to update these results.</p>}
    <section className="accumulation" aria-labelledby="balances-title"><h3 id="balances-title">How much will I accumulate?</h3>
      <dl className="result-metrics accumulation-metrics"><div><dt>Destination balances at end</dt><dd>{formatCash(value.destinationWealthCents)}</dd></div></dl>
      <ProjectionChart plan={plan} forecast={value} controls={projectionControls} />
      <details><summary>Balances by account</summary>
        <dl className="result-metrics accumulation-breakdown">
          <div><dt>Starting cash & holdings</dt><dd>{formatCash(value.destinationStartingCents)}</dd></div>
          <div><dt>Estimated holding value change</dt><dd>{formatCash(value.destinationGainLossCents)}</dd></div>
        </dl>
        <ul className="balance-list">{value.accounts.map((account) => <li key={account.accountId}>
          <strong>{accountName(account.accountId)}: {formatCash(account.endingWealthCents)}</strong>
          <span>Cash {formatCash(account.endingCashCents)} · holdings {formatCash(account.endingHoldingsCents)}</span>
          <span>Starting cash {formatCash(account.startingCashCents)} · starting holdings {formatCash(account.startingHoldingsCents)}</span>
          <span>New allocations {formatCash(account.newContributionsCents)} · value change {formatCash(account.gainLossCents)}</span>
        </li>)}</ul>
      </details>
    </section>
    {warnings.length > 0 && <section aria-label="Forecast warnings" aria-live="polite">
      <details className="forecast-warnings" ref={fundingDetails}>
      <summary>Funding warning details ({warnings.length})</summary>
      <h3 ref={fundingHeading} tabIndex={-1}>Check funding</h3><ul>{warnings.map((warning) =>
        <li key={`${warning.kind}-${warning.accountId}`}>{describeWarning(warning)}</li>)}</ul>
      </details>
    </section>}
    <div className="forecast-answers">
    <section aria-labelledby="confidence-title"><h3 id="confidence-title">Am I saving enough?</h3>
      <dl className="result-metrics"><div><dt>Contribution rate</dt><dd>{rate(value.savingRatePercent)}</dd></div></dl>
      <p>{targetText}.</p>
      <div className="remaining"><strong>{formatCash(value.afterReserveCents ?? value.unallocatedCents)}</strong>
        <span>{value.afterReserveCents === undefined ? 'Unallocated income before living expenses' : 'Estimated remaining after essential reserve'}</span></div>
      <details><summary>Contribution & cashflow details</summary>
      <dl className="result-metrics">
        <div><dt>New saving allocations</dt><dd>{formatCash(value.newAllocationsCents)}</dd></div>
        <div><dt>Take-home income</dt><dd>{formatCash(value.incomeCents)}</dd></div>
      </dl>
      <p>This is not a retirement-sufficiency verdict.</p>
      <p>{value.cashflow === 'not-evaluable' ? 'Add a spendable account to check cashflow.' :
        value.cashflow === 'negative' ? 'Projected spendable cash goes below zero.' : 'Projected spendable cash stays nonnegative under entered assumptions.'}</p>
      <p>{value.bufferStatus === 'not-provided' ? 'No cash buffer entered.' :
        value.bufferStatus === 'not-evaluable' ? 'Buffer cannot be evaluated yet.' :
          value.bufferStatus === 'below-buffer' ? 'At least one spendable account falls below your buffer.' : 'Spendable balances stay at or above your buffer.'}</p>
      {value.minimumSpendable.map((minimum) => <p className="field-help" key={minimum.accountId}>
        {accountName(minimum.accountId)} minimum: {formatCash(minimum.cents)} on {formatDate(minimum.date)}, including starting cash.
      </p>)}
      <details><summary>Monthly contribution rates</summary><ul className="balance-list">
        {monthlyForecastMetrics(value).map((month) => <li key={month.month}>
          <strong>{month.month}{month.partial ? ' (partial month)' : ''} · {rate(month.savingRatePercent)}</strong>
          <span>Income {formatCash(month.incomeCents)} · new allocations {formatCash(month.allocatedCents)}</span>
          <span>{month.afterReserveCents === undefined ? 'Unallocated before living expenses' : 'After essential reserve'} {formatCash(month.afterReserveCents ?? month.unallocatedCents)}</span>
        </li>)}
      </ul></details>
      </details>
    </section>
    <section aria-labelledby="ownership-title"><h3 id="ownership-title">How much will I own?</h3>
      {value.holdings.length === 0 ? <p>Add a purchase or starting position to estimate units.</p> : (
        <details onToggle={(event) => setHoldingsOpen(event.currentTarget.open)}><summary>Investment units & values ({value.holdings.length})</summary>
          {holdingsOpen && <ul className="balance-list">{value.holdings.map((holding) => <li key={`${holding.accountId}-${holding.assetId}`}>
            <strong>{assetName(holding.assetId)} · {accountName(holding.accountId)}</strong>
            <span>Starting {units(holding.startingUnits)} + purchased {units(holding.purchasedUnits)} = ending {units(holding.endingUnits)} units</span>
            <span>Executed principal {formatCash(holding.purchaseSpendCents)} · ending value {formatCash(holding.endingValueCents)}</span>
            <span>Starting value {formatCash(holding.startingValueCents)} · estimated gain/loss {formatCash(holding.gainLossCents)}</span>
            <span>Ending assumed price {formatCash(holding.endingPriceCents)} · rounding residual across fills {formatCash(holding.purchaseResidualCents)}</span>
          </li>)}</ul>}
          <p className="field-help">Units displayed to 6 decimal places; internal quantities retain up to 12. Uninvested cash is shown per account, not counted as asset gain.</p>
        </details>
      )}
    </section>
    </div>
    <details onToggle={(event) => setLedgerOpen(event.currentTarget.open)}><summary>Cash movements & purchase attempts ({value.events.length})</summary>
      {ledgerOpen && <><ol className="event-list">{value.events.slice(0, eventLimit).map((event) => <li key={event.id}>
        <strong>{formatDate(event.date)} · {event.label}{event.kind === 'income' ? event.incomeSource === 'actual' ? ' (recorded actual)' : ' (expected income)' : ''}</strong>
        <span>Requested {formatCash(event.requestedCents)} · executed {formatCash(event.executedCents)}
          {event.unfundedCents ? ` · not funded ${formatCash(event.unfundedCents)}` : ''}
          {event.residualCents ? ` · rounding residual ${formatCash(event.residualCents)}` : ''}</span>
        <span>{event.postings.map((posting) => `${accountName(posting.accountId)} ${formatCash(posting.deltaCents)}`).join(' / ')}</span>
        {event.units !== undefined && <span>{units(event.units)} units at assumed {event.assumedPriceCents === undefined ? 'price unavailable' : formatCash(event.assumedPriceCents)} per unit</span>}
      </li>)}</ol>
        {value.events.length > eventLimit && <button type="button" className="secondary" onClick={() => setEventLimit((limit) => limit + 50)}>Show 50 more movements</button>}
      </>}
    </details>
    <details><summary>Forecast assumptions & limitations</summary>
      <p className="field-help">Hypothetical, not predictions. Valuations may differ by cents due to rounding. No fees, taxes, dividends or cash interest. Partial months are included; reserves post only on their configured day.</p>
    </details>
  </aside>;
}
