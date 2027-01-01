import type { LedgerDataset } from '../../domain/ledger';
import { yearSummary, type MonthStatus } from '../../domain/ledgerReview';
import { checkedCash, formatCash } from '../../domain/money';
import { yearProjection, type YearProjection } from '../../domain/outlook';
import { formatMonth, formatSigned } from './format';

const statusLabels: Record<MonthStatus, string> = {
  'no-records': 'No records',
  'income-unconfirmed': 'Income unconfirmed',
  'recorded-so-far': 'Recorded so far',
  future: 'Future month',
};

export function LedgerYear({ ledger, year, today, onOpenMonth }: {
  ledger: LedgerDataset;
  year: string;
  today: string;
  onOpenMonth: (month: string) => void;
}) {
  const months = yearSummary(ledger, year, today);
  const recorded = months.filter((month) => month.transactionCount > 0);
  const annualNet = checkedCash(recorded.reduce((sum, month) => sum + BigInt(month.recordedNetCents), 0n));
  let projections: YearProjection[];
  let projectionFailed = false;
  try { projections = yearProjection(ledger, year, today); }
  catch {
    projectionFailed = true;
    projections = months.map((month) => ({ month: month.month, recordedNetCents: month.recordedNetCents, projectedNetCents: 0, complete: false, hasInputs: false }));
  }
  const projected = projections.filter((month) => month.hasInputs);
  const largest = Math.max(1, ...months.map((month) => Math.abs(month.recordedNetCents)),
    ...projected.map((month) => Math.abs(month.projectedNetCents)));
  const hasNegative = months.some((month) => month.recordedNetCents < 0) || projected.some((month) => month.projectedNetCents < 0);
  const unconfirmed = months.filter((month) => month.status === 'income-unconfirmed').length;

  return <section className="ledger-year" aria-labelledby="year-title">
    <h2 id="year-title">{year} recorded and projected net</h2>
    <p className="year-total"><strong>{formatSigned(annualNet)}</strong> across {recorded.length} {recorded.length === 1 ? 'month' : 'months'} with records.
      {unconfirmed > 0 && ` ${unconfirmed} ${unconfirmed === 1 ? 'month has' : 'months have'} unconfirmed income.`}</p>
    <p className="field-help">Recorded net is income minus expenses after refunds. Transfers are left out. It is not a bank balance. Projected net appears for months with Monthly Forecast inputs: <em>complete</em> when income, bills and remaining everyday spending are all confirmed, otherwise <em>partial</em>.</p>
    {projectionFailed && <p className="error" role="alert">Projected net could not be added up safely for {year}. Check Monthly Forecast for an amount typed by mistake; recorded totals are unaffected.</p>}
    <div className={`year-bars${hasNegative ? '' : ' no-negative'}`} aria-hidden="true">
      {months.map((month, index) => {
        const height = `${Math.round(Math.abs(month.recordedNetCents) / largest * 100)}%`;
        const projection = projections[index].hasInputs ? projections[index] : undefined;
        const projectedHeight = projection && `${Math.round(Math.abs(projection.projectedNetCents) / largest * 100)}%`;
        const projectedClass = `year-bar-projected${projection?.complete ? '' : ' partial'}`;
        return <div key={month.month} className={`year-bar ${month.status}`}>
          <span className="year-bar-positive">{month.recordedNetCents > 0 && <span style={{ height }} />}
            {projection && projection.projectedNetCents > 0 && <span className={projectedClass} style={{ height: projectedHeight }} />}</span>
          <span className="year-bar-negative">{month.recordedNetCents < 0 && <span style={{ height }} />}
            {projection && projection.projectedNetCents < 0 && <span className={projectedClass} style={{ height: projectedHeight }} />}</span>
          <span className="year-bar-label">{formatMonth(month.month, 'short').split(' ')[0]}</span>
        </div>;
      })}
    </div>
    {projected.length > 0 && <ul className="year-legend" aria-hidden="true">
      <li><span className="swatch recorded" /> Recorded net</li>
      <li><span className="swatch projected" /> Projected (complete)</li>
      <li><span className="swatch projected partial" /> Projected (partial)</li>
    </ul>}
    <p className="field-help" id="year-table-help">Select a month to open its ledger. On narrow screens, scroll the table sideways to see projected net and status.</p>
    <div className="table-scroll" role="region" tabIndex={0} aria-label={`${year} monthly table`} aria-describedby="year-table-help">
      <table className="year-table">
        <caption className="visually-hidden">Monthly recorded and projected net for {year}</caption>
        <thead><tr><th scope="col">Month</th><th scope="col">Income</th><th scope="col">Net expenses</th><th scope="col">Recorded net</th><th scope="col">Projected net</th><th scope="col">Status</th></tr></thead>
        <tbody>
          {months.map((month, index) => <tr key={month.month}>
            <th scope="row"><button type="button" className="text-button" onClick={() => onOpenMonth(month.month)}>{formatMonth(month.month)}</button></th>
            <td>{month.transactionCount ? formatCash(month.incomeCents) : '–'}</td>
            <td>{month.transactionCount ? formatSigned(month.netExpenseCents) : '–'}</td>
            <td className={month.recordedNetCents < 0 ? 'negative' : undefined}>{month.transactionCount ? formatSigned(month.recordedNetCents) : '–'}</td>
            <td className={projections[index].hasInputs && projections[index].projectedNetCents < 0 ? 'negative' : undefined}>
              {projections[index].hasInputs ? <>{formatSigned(projections[index].projectedNetCents)} <span className="projection-kind">{projections[index].complete ? 'complete' : 'partial'}</span></> : '–'}</td>
            <td>{statusLabels[month.status]}</td>
          </tr>)}
        </tbody>
      </table>
    </div>
  </section>;
}
