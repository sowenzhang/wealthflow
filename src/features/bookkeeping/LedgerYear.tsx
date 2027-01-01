import type { LedgerDataset } from '../../domain/ledger';
import { yearSummary, type MonthStatus } from '../../domain/ledgerReview';
import { checkedCash, formatCash } from '../../domain/money';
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
  const largest = Math.max(1, ...months.map((month) => Math.abs(month.recordedNetCents)));
  const unconfirmed = months.filter((month) => month.status === 'income-unconfirmed').length;

  return <section className="ledger-year" aria-labelledby="year-title">
    <h2 id="year-title">{year} recorded net</h2>
    <p className="year-total"><strong>{formatSigned(annualNet)}</strong> across {recorded.length} {recorded.length === 1 ? 'month' : 'months'} with records.
      {unconfirmed > 0 && ` ${unconfirmed} ${unconfirmed === 1 ? 'month has' : 'months have'} unconfirmed income.`}</p>
    <p className="field-help">Recorded net is income minus expenses after refunds. Transfers are left out. It is not a bank balance or a forecast.</p>
    <div className="year-bars" aria-hidden="true">
      {months.map((month) => {
        const height = `${Math.round(Math.abs(month.recordedNetCents) / largest * 100)}%`;
        return <div key={month.month} className={`year-bar ${month.status}`}>
          <span className="year-bar-positive">{month.recordedNetCents > 0 && <span style={{ height }} />}</span>
          <span className="year-bar-negative">{month.recordedNetCents < 0 && <span style={{ height }} />}</span>
          <span className="year-bar-label">{formatMonth(month.month, 'short').split(' ')[0]}</span>
        </div>;
      })}
    </div>
    <div className="table-scroll" tabIndex={0} aria-label={`${year} monthly table`}>
      <table className="year-table">
        <caption>Monthly recorded totals for {year}. Select a month to open its ledger.</caption>
        <thead><tr><th scope="col">Month</th><th scope="col">Income</th><th scope="col">Net expenses</th><th scope="col">Recorded net</th><th scope="col">Status</th></tr></thead>
        <tbody>
          {months.map((month) => <tr key={month.month}>
            <th scope="row"><button type="button" className="text-button" onClick={() => onOpenMonth(month.month)}>{formatMonth(month.month)}</button></th>
            <td>{month.transactionCount ? formatCash(month.incomeCents) : '–'}</td>
            <td>{month.transactionCount ? formatSigned(month.netExpenseCents) : '–'}</td>
            <td className={month.recordedNetCents < 0 ? 'negative' : undefined}>{month.transactionCount ? formatSigned(month.recordedNetCents) : '–'}</td>
            <td>{statusLabels[month.status]}</td>
          </tr>)}
        </tbody>
      </table>
    </div>
  </section>;
}
