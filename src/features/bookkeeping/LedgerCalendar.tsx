import type { LedgerDataset } from '../../domain/ledger';
import { dailyTotals, dayCategoryMatrix, filterTransactions, type LedgerFilter } from '../../domain/ledgerReview';
import { formatCash } from '../../domain/money';
import { formatDay, formatMonth, formatSigned } from './format';

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function LedgerCalendar({ ledger, month, tagFilter, onOpenDay }: {
  ledger: LedgerDataset;
  month: string;
  tagFilter: Pick<LedgerFilter, 'tagIds' | 'tagMode' | 'excludeTagIds'>;
  onOpenDay: (day: string, categoryId?: string) => void;
}) {
  const rows = filterTransactions(ledger.transactions, { period: month, ...tagFilter });
  const days = dailyTotals(rows, month);
  const [year, monthNumber] = month.split('-').map(Number);
  const leading = new Date(year, monthNumber - 1, 1).getDay();
  const matrix = dayCategoryMatrix(rows, ledger.categories, month);

  return <section className="ledger-calendar" aria-labelledby="calendar-title">
    <h2 id="calendar-title">{formatMonth(month)} calendar</h2>
    <p className="field-help">Each day shows net expenses after refunds. Select a day to review and edit its entries.</p>
    <div className="calendar-grid" role="list" aria-label={`Days in ${formatMonth(month)}`}>
      {weekdays.map((day) => <span key={day} className="calendar-weekday" aria-hidden="true">{day}</span>)}
      {Array.from({ length: leading }, (_, index) => <span key={`blank-${index}`} aria-hidden="true" />)}
      {days.map((day) => {
        const label = day.transactionCount === 0
          ? `${formatDay(day.date)}: no entries`
          : `${formatDay(day.date)}: net expenses ${formatSigned(day.netExpenseCents)}${day.incomeCents ? `, income ${formatCash(day.incomeCents)}` : ''}, ${day.transactionCount} ${day.transactionCount === 1 ? 'entry' : 'entries'}`;
        return <div role="listitem" key={day.date}>
          <button type="button" className={`calendar-day${day.transactionCount ? ' has-entries' : ''}`} aria-label={label}
            onClick={() => onOpenDay(day.date)}>
            <span className="calendar-date">{Number(day.date.slice(8))}</span>
            {day.transactionCount > 0 && <span className="calendar-amount">{day.netExpenseCents !== 0 ? formatSigned(day.netExpenseCents) : `${day.transactionCount} ${day.transactionCount === 1 ? 'entry' : 'entries'}`}</span>}
          </button>
        </div>;
      })}
    </div>
    <h3 id="matrix-title">Daily spending by category</h3>
    {matrix.rows.length === 0 ? <p className="empty-state">No spending recorded this month.</p> : <div className="table-scroll" tabIndex={0} aria-labelledby="matrix-title">
      <table className="ledger-matrix">
        <caption>Net expenses by day and category. Select an amount to open those entries.</caption>
        <thead><tr><th scope="col">Day</th>{matrix.categories.map((category) => <th scope="col" key={category.id}>{category.name}</th>)}<th scope="col">Day total</th></tr></thead>
        <tbody>
          {matrix.rows.map((row) => <tr key={row.date}>
            <th scope="row"><button type="button" className="text-button" onClick={() => onOpenDay(row.date)}>{formatDay(row.date)}</button></th>
            {matrix.categories.map((category) => {
              const cents = row.cells.get(category.id);
              return <td key={category.id}>{cents === undefined ? <span aria-label="None">–</span> :
                <button type="button" className="text-button" aria-label={`${category.name} on ${formatDay(row.date)}: ${formatSigned(cents)}`}
                  onClick={() => onOpenDay(row.date, category.id)}>{formatSigned(cents)}</button>}</td>;
            })}
            <td>{formatSigned(row.netExpenseCents)}</td>
          </tr>)}
        </tbody>
      </table>
    </div>}
  </section>;
}
