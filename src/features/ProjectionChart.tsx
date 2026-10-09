import { useId, useMemo, useState, type ReactNode } from 'react';
import { dateOrdinal } from '../domain/calendar';
import type { Forecast } from '../domain/forecast';
import { formatCash } from '../domain/money';
import type { Plan } from '../domain/plan';
import { destinationSeries, projectionSeries } from '../domain/projections';
import { formatDate } from './shared';

export function ProjectionChart({ plan, forecast, scenarioPlan, scenarioForecast, controls }: {
  plan: Plan; forecast: Forecast; scenarioPlan?: Plan; scenarioForecast?: Forecast; controls?: ReactNode;
}) {
  const id = useId();
  const [accountId, setAccountId] = useState('');
  const [tableOpen, setTableOpen] = useState(false);
  const [sampleIndex, setSampleIndex] = useState<number>();
  const destinations = plan.accounts.filter((account) => account.kind !== 'spendable');
  const effectiveAccountId = destinations.some((account) => account.accountId === accountId) ? accountId : '';
  const result = useMemo(() => {
    try {
      if (scenarioForecast && (scenarioForecast.window.startDate !== forecast.window.startDate ||
        scenarioForecast.window.endDate !== forecast.window.endDate)) throw new Error('Compare the same forecast period.');
      const points = projectionSeries(plan, forecast);
      const values = destinationSeries(plan, points, effectiveAccountId || undefined);
      const comparisonPoints = scenarioPlan && scenarioForecast ? projectionSeries(scenarioPlan, scenarioForecast) : undefined;
      const comparison = scenarioPlan && comparisonPoints ? destinationSeries(scenarioPlan, comparisonPoints, effectiveAccountId || undefined) : undefined;
      return { ok: true as const, points, values, comparisonPoints, comparison };
    } catch (cause) {
      return { ok: false as const, error: cause instanceof Error ? cause.message : 'Cannot draw this projection. Check forecast inputs.' };
    }
  }, [plan, forecast, scenarioPlan, scenarioForecast, effectiveAccountId]);
  if (!destinations.length) return <p className="field-help">Add a savings destination to see balances over time.</p>;
  if (!result.ok) return <p className="error" role="alert">{result.error}</p>;
  const { values, comparison } = result;
  const width = 560;
  const height = 270;
  const left = 4;
  const right = 4;
  const top = 6;
  const bottom = 6;
  const firstDay = dateOrdinal(forecast.window.startDate);
  const lastDay = dateOrdinal(forecast.window.endDate);
  const upper = Math.max(1, ...values.flatMap((point) => [point.totalCents, point.contributionBasisCents]),
    ...(comparison?.flatMap((point) => [point.totalCents, point.contributionBasisCents]) ?? []));
  const lower = Math.min(0, ...values.flatMap((point) => [point.totalCents, point.contributionBasisCents]),
    ...(comparison?.flatMap((point) => [point.totalCents, point.contributionBasisCents]) ?? []));
  const x = (date: string, index: number) => left + (lastDay === firstDay ? index / Math.max(1, values.length - 1) :
    (dateOrdinal(date) - firstDay) / (lastDay - firstDay)) * (width - left - right);
  const y = (cents: number) => top + (upper - cents) / (upper - lower) * (height - top - bottom);
  const path = (points: typeof values, field: 'totalCents' | 'contributionBasisCents') =>
    points.map((point, index) => `${index === 0 ? 'M' : 'L'}${x(point.date, index).toFixed(2)},${y(point[field]).toFixed(2)}`).join(' ');
  const showBasis = forecast.mode === 'hypothetical' || scenarioForecast?.mode === 'hypothetical' ||
    values.some((point) => point.gainLossCents !== 0) || comparison?.some((point) => point.gainLossCents !== 0);
  const compact = (cents: number) => new Intl.NumberFormat(undefined, {
    style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1,
  }).format(cents / 100);
  const selected = effectiveAccountId ? destinations.find((account) => account.accountId === effectiveAccountId)?.name : 'All savings destinations';
  const last = values[values.length - 1];
  const selectedIndex = Math.min(sampleIndex ?? values.length - 1, values.length - 1);
  const sample = values[selectedIndex];
  const samplePhase = sample.phase === 'opening' ? 'Opening, before events' : 'Closing, after events';
  return <figure className="projection-chart" aria-labelledby={`${id}-caption`}>
    <figcaption id={`${id}-caption`} className="visually-hidden">Balances over time</figcaption>
    <div className="chart-toolbar">
      <div className="destination-control"><label htmlFor={`${id}-account`}>Chart destination</label>
        <select id={`${id}-account`} value={effectiveAccountId} onChange={(event) => setAccountId(event.target.value)}>
          <option value="">All savings destinations</option>
          {destinations.map((account) => <option key={account.accountId} value={account.accountId}>{account.name}</option>)}
        </select>
      </div>
      {controls}
      <p>{forecast.mode === 'contributions-only' ? 'Contribution-only projection' : 'Hypothetical price-return projection'}</p>
    </div>
    {accountId && !effectiveAccountId && <p className="field-help">The selected destination was removed. Showing all savings destinations.</p>}
    <div className="projection-plot">
      <div className="projection-axis" aria-hidden="true">{[4, 3, 2, 1, 0].map((tick) =>
        <span key={tick}>{compact(Math.round(lower + (upper - lower) * tick / 4))}</span>)}</div>
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`}>
      <title id={`${id}-title`}>{selected}: cumulative balance projection</title>
      {[0, 1, 2, 3, 4].map((tick) => {
        const cents = Math.round(lower + (upper - lower) * tick / 4);
        return <line key={tick} x1={left} x2={width - right} y1={y(cents)} y2={y(cents)} className="chart-grid" />;
      })}
      <path d={path(values, 'totalCents')} className="chart-saved" />
      {showBasis && <path d={path(values, 'contributionBasisCents')} className="chart-saved chart-basis" />}
      {comparison && <path d={path(comparison, 'totalCents')} className="chart-scenario" />}
      {comparison && showBasis && <path d={path(comparison, 'contributionBasisCents')} className="chart-scenario chart-basis" />}
      {sampleIndex !== undefined && <>
        <line x1={x(sample.date, selectedIndex)} x2={x(sample.date, selectedIndex)} y1={top} y2={height - bottom} className="chart-sample-guide" />
        <circle cx={x(sample.date, selectedIndex)} cy={y(sample.totalCents)} r="4" className="chart-sample-point" />
      </>}
    </svg>
    </div>
    <div className="projection-dates" aria-hidden="true"><span>{forecast.window.startDate}</span><span>{forecast.window.endDate}</span></div>
    <ul className="chart-legend" aria-label="Projection legend">
      <li><span className="legend-line saved" aria-hidden="true" />Saved total{forecast.mode === 'hypothetical' ? ' (hypothetical)' : ' (fixed prices)'}</li>
      {showBasis && <li><span className="legend-line saved basis" aria-hidden="true" />Saved starting balance + net contributions</li>}
      {comparison && <li><span className="legend-line scenario" aria-hidden="true" />Scenario total{scenarioForecast?.mode === 'hypothetical' ? ' (hypothetical)' : ' (fixed prices)'}</li>}
      {comparison && showBasis && <li><span className="legend-line scenario basis" aria-hidden="true" />Scenario starting balance + net contributions</li>}
    </ul>
    <details><summary>Inspect monthly balances</summary>
    <div className="sample-inspector">
      <div><label htmlFor={`${id}-sample`}>Projection sample</label>
        <input id={`${id}-sample`} type="range" min={0} max={values.length - 1} step={1} value={selectedIndex}
          aria-valuetext={`${formatDate(sample.date)}. ${samplePhase}. Saved total ${formatCash(sample.totalCents)}.`}
          onChange={(event) => setSampleIndex(Number(event.target.value))} /></div>
      <div className="sample-readout" aria-live="polite">
        <strong>{formatDate(sample.date)} · {formatCash(sample.totalCents)}</strong>
        <span>{samplePhase} · starting balance + net contributions {formatCash(sample.contributionBasisCents)} · value change {formatCash(sample.gainLossCents)}</span>
        {comparison && <span>Scenario total {formatCash(comparison[selectedIndex].totalCents)}</span>}
      </div>
    </div>
    </details>
    <details><summary>How this projection works</summary>
    <p id={`${id}-description`} className="field-help">{selected}. {formatDate(forecast.window.startDate)} to {formatDate(forecast.window.endDate)}.
      {' '}Saved ending total {formatCash(last.totalCents)}; value change {formatCash(last.gainLossCents)}.
      {comparison && ` Scenario ending total ${formatCash(comparison[comparison.length - 1].totalCents)}.`}
      {' '}Monthly closing samples, not daily balances. Opening value is before the first day's events.</p>
    <p className="field-help">Dashed lines exclude holding value changes. Individual accounts include net internal transfers. Hypothetical returns are not predictions; fees, taxes and dividends are excluded.</p>
    </details>
    <details onToggle={(event) => setTableOpen(event.currentTarget.open)}><summary>View balance table</summary>
      {tableOpen && <div className="table-scroll" role="region" aria-label="Projection table" tabIndex={0}>
        <table className="projection-table"><caption>Exact cents by destination; opening before events, closing after events.</caption>
          <thead><tr><th scope="col">Date</th><th scope="col">Account</th><th scope="col">Cash</th><th scope="col">Holdings</th>
            <th scope="col">Starting + net flows</th><th scope="col">Saved total</th><th scope="col">Value change</th>
            {comparison && <th scope="col">Scenario total</th>}</tr></thead>
          <tbody>{result.points.flatMap((point, index) => point.accounts.filter((account) =>
            destinations.some((destination) => destination.accountId === account.accountId) && (!effectiveAccountId || account.accountId === effectiveAccountId))
            .map((account) => {
              const other = result.comparisonPoints?.[index].accounts.find((entry) => entry.accountId === account.accountId);
              return <tr key={`${point.phase}-${point.date}-${account.accountId}`}>
                <th scope="row"><span>{formatDate(point.date)}</span><span className="sample-phase">{point.phase}</span></th><td>{plan.accounts.find((entry) => entry.accountId === account.accountId)?.name}</td>
                <td>{formatCash(account.cashCents)}</td><td>{formatCash(account.holdingsCents)}</td>
                <td>{formatCash(account.contributionBasisCents)}</td><td>{formatCash(account.totalCents)}</td>
                <td>{formatCash(account.gainLossCents)}</td>{comparison && <td>{other ? formatCash(other.totalCents) : 'Unavailable'}</td>}
              </tr>;
            }))}</tbody>
        </table>
      </div>}
    </details>
  </figure>;
}
