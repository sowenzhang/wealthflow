import { useEffect, useState, type ReactNode } from 'react';
import type { LedgerDataset } from '../../domain/ledger';
import { shiftMonth } from '../../domain/calendar';
import {
  filterTransactions, rankExpenseCategories, summarizeTransactions, tripTotals,
  type ActiveTrip,
} from '../../domain/ledgerReview';
import { formatCash } from '../../domain/money';
import type { ReviewFilter } from './filters';
import { formatMonth, formatSigned } from './format';

export function LedgerReviewPanel({
  ledger, month, today, filter, busy, activeTrip, onFilterChange, onStartTrip, onEndTrip, tagCreator, onDraftChange,
}: {
  ledger: LedgerDataset;
  month: string;
  today: string;
  filter: ReviewFilter;
  busy: boolean;
  activeTrip?: ActiveTrip;
  onFilterChange: (filter: ReviewFilter) => void;
  onStartTrip: (trip: ActiveTrip) => void;
  onEndTrip: () => void;
  tagCreator: ReactNode;
  onDraftChange: (dirty: boolean) => void;
}) {
  const [tripChoice, setTripChoice] = useState('');
  const [tripEnd, setTripEnd] = useState('');
  const tagFilter = { tagIds: filter.tagIds, tagMode: filter.tagMode, excludeTagIds: filter.excludeTagIds };
  const monthRows = filterTransactions(ledger.transactions, { period: month, ...tagFilter });
  const previousMonth = shiftMonth(month, -1);
  const previousRows = filterTransactions(ledger.transactions, { period: previousMonth, ...tagFilter });
  const ranked = rankExpenseCategories(monthRows, ledger.categories);
  const previous = new Map(rankExpenseCategories(previousRows, ledger.categories)
    .map((total) => [total.category.id, total.netExpenseCents] as const));
  const largest = Math.max(1, ...ranked.map((total) => Math.abs(total.netExpenseCents)));
  const excluded = filter.excludeTagIds.length
    ? summarizeTransactions(filterTransactions(ledger.transactions, { period: month, tagIds: filter.tagIds, tagMode: filter.tagMode }))
      .netExpenseCents - summarizeTransactions(monthRows).netExpenseCents
    : 0;
  const usableTags = ledger.tags.filter((tag) => !tag.archived || ledger.transactions.some((entry) => entry.tagIds.includes(tag.id)));
  const trips = tripTotals(ledger, month).filter((total) => !total.tag.archived || total.allDatesCents !== 0);
  const activeTrips = ledger.tags.filter((tag) => tag.kind === 'trip' && !tag.archived);
  const tripDraft = Boolean(!activeTrip && (tripEnd || (tripChoice && tripChoice !== activeTrips[0]?.id)));
  const activeTripId = activeTrip?.tagId;
  useEffect(() => {
    if (activeTripId) { setTripChoice(''); setTripEnd(''); }
  }, [activeTripId]);
  useEffect(() => { onDraftChange(tripDraft); }, [tripDraft, onDraftChange]);
  useEffect(() => () => onDraftChange(false), [onDraftChange]);
  const activeTripTag = activeTrip && ledger.tags.find((tag) => tag.id === activeTrip.tagId);
  const update = (next: Partial<ReviewFilter>) => onFilterChange({ ...filter, ...next });

  return <aside className="ledger-review" aria-label="Month review">
    <section aria-labelledby="category-bars-title">
      <h2 id="category-bars-title">Spending by category</h2>
      <p className="field-help">Net of refunds for {formatMonth(month)}{hasTagFilter(filter) ? ', using the tag filters below' : ''}. Select a category to filter the entries.</p>
      {ranked.length === 0 ? <p className="empty-state">No spending recorded{hasTagFilter(filter) ? ' for these filters' : ''}.</p> :
        <ul className="category-bars">
          {ranked.map((total) => {
            const selected = filter.categoryId === total.category.id;
            const prior = previous.get(total.category.id) ?? 0;
            const negative = total.netExpenseCents < 0;
            return <li key={total.category.id}>
              <button type="button" className="category-bar" aria-pressed={selected}
                aria-label={`${total.category.name}: ${negative ? `net refunds ${formatCash(-total.netExpenseCents)}` : formatCash(total.netExpenseCents)}. Previous month ${formatSigned(prior)}.`}
                onClick={() => update({ categoryId: selected ? undefined : total.category.id })}>
                <span className="category-bar-label">
                  <span>{total.category.name}{total.category.archived ? ' (archived)' : ''}</span>
                  <strong className={negative ? 'positive' : undefined}>{negative ? `+${formatCash(-total.netExpenseCents)} refunds` : formatCash(total.netExpenseCents)}</strong>
                </span>
                <span className="category-bar-track" aria-hidden="true">
                  <span className={negative ? 'refund' : undefined} style={{ width: `${Math.max(2, Math.round(Math.abs(total.netExpenseCents) / largest * 100))}%` }} />
                </span>
                <span className="category-bar-prior">Previous month {formatSigned(prior)}</span>
              </button>
            </li>;
          })}
        </ul>}
    </section>

    {usableTags.length > 0 && <section aria-labelledby="tag-filter-title">
      <h2 id="tag-filter-title">Filter by tag</h2>
      <fieldset className="tag-filter">
        <legend>Show entries tagged</legend>
        {usableTags.map((tag) => <label key={tag.id} className="check-label">
          <input type="checkbox" checked={filter.tagIds.includes(tag.id)} onChange={(event) => update({
            tagIds: event.target.checked ? [...filter.tagIds, tag.id] : filter.tagIds.filter((id) => id !== tag.id),
            excludeTagIds: filter.excludeTagIds.filter((id) => id !== tag.id),
          })} />
          <span>{tag.name}{tag.archived ? ' (archived)' : ''}</span>
        </label>)}
      </fieldset>
      {filter.tagIds.length > 1 && <fieldset className="tag-filter">
        <legend>Match</legend>
        <label className="check-label"><input type="radio" name="tag-mode" checked={filter.tagMode === 'any'}
          onChange={() => update({ tagMode: 'any' })} /><span>Any selected tag</span></label>
        <label className="check-label"><input type="radio" name="tag-mode" checked={filter.tagMode === 'all'}
          onChange={() => update({ tagMode: 'all' })} /><span>All selected tags</span></label>
      </fieldset>}
      <fieldset className="tag-filter">
        <legend>Leave out</legend>
        {usableTags.map((tag) => <label key={tag.id} className="check-label">
          <input type="checkbox" checked={filter.excludeTagIds.includes(tag.id)} onChange={(event) => update({
            excludeTagIds: event.target.checked ? [...filter.excludeTagIds, tag.id] : filter.excludeTagIds.filter((id) => id !== tag.id),
            tagIds: filter.tagIds.filter((id) => id !== tag.id),
          })} />
          <span>{tag.name}</span>
        </label>)}
      </fieldset>
      {filter.excludeTagIds.length > 0 && <p className="ledger-status">Left out of this view: {formatSigned(excluded)} in net expenses for {formatMonth(month)}.</p>}
    </section>}

    <section aria-labelledby="trips-title">
      <h2 id="trips-title">Trips</h2>
      {trips.length === 0 ? <p className="field-help">Create a Trip tag to total travel spending across categories.</p> : <>
        <p className="field-help">Trip totals include every date, so bookings made before travel still count.</p>
        <dl className="trip-totals">
          {trips.map((total) => <div key={total.tag.id}>
            <dt>{total.tag.name}</dt>
            <dd>{formatSigned(total.allDatesCents)} all dates<span>{formatSigned(total.periodCents)} in {formatMonth(month)}</span></dd>
          </div>)}
        </dl>
      </>}
      {activeTrip && activeTripTag ? <div className="trip-mode" role="group" aria-label="Trip mode">
        <p><strong>Trip mode: {activeTripTag.name}</strong>{activeTrip.endDate ? ` through ${activeTrip.endDate}` : ''}. New entries dated within it get this tag; you can untick it on any entry.</p>
        <button type="button" className="secondary" disabled={busy} onClick={onEndTrip}>End trip mode</button>
      </div> : activeTrips.length > 0 && <form className="trip-mode" onSubmit={(event) => {
        event.preventDefault();
        const tagId = tripChoice || activeTrips[0].id;
        onStartTrip({ tagId, ...(tripEnd ? { endDate: tripEnd } : {}) });
      }}>
        <label htmlFor="trip-mode-tag">Tag new entries with
          <select id="trip-mode-tag" value={tripChoice || activeTrips[0].id} disabled={busy} onChange={(event) => setTripChoice(event.target.value)}>
            {activeTrips.map((tag) => <option key={tag.id} value={tag.id}>{tag.name}</option>)}
          </select>
        </label>
        <label htmlFor="trip-mode-end">Until (optional)
          <input id="trip-mode-end" type="date" min={today} value={tripEnd} disabled={busy} onChange={(event) => setTripEnd(event.target.value)} />
        </label>
        <button type="submit" className="secondary" disabled={busy}>Start trip mode</button>
      </form>}
      {tagCreator}
    </section>
  </aside>;
}

function hasTagFilter(filter: ReviewFilter) {
  return filter.tagIds.length > 0 || filter.excludeTagIds.length > 0;
}
