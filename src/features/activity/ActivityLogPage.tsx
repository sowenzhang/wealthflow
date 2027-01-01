import { useEffect, useMemo, useRef, useState } from 'react';
import { formatLogFile, type ActivityEntry, type RetentionDays } from '../../storage/activityLog';
import { exportTextFile } from '../../platform/backupFiles';
import { eventLabel, retentionLabel, useActivityLog } from './activityContext';

type Filter = 'all' | 'problems' | 'actions';
const LEVEL_LABELS = { action: 'Action', warning: 'Refused', error: 'Error' } as const;

function dayHeading(day: string) {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}

const time = (at: string) => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' });
const words = (text: string) => text.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]/g, ' ').toLowerCase();
const place = (value: string | number | boolean) => { const text = words(String(value)); return text.charAt(0).toUpperCase() + text.slice(1); };
const value = (item: string | number | boolean) => typeof item === 'boolean' ? (item ? 'yes' : 'no') : String(item);

/** Plain-language details: navigation reads "Planning → Bookkeeping"; other keys become words. */
function detailText(entry: ActivityEntry) {
  const { to, from, ...rest } = entry.detail ?? {};
  const parts: string[] = [];
  if (to !== undefined) parts.push(from !== undefined ? `${place(from)} → ${place(to)}` : `To ${place(to)}`);
  else if (from !== undefined) rest.from = from;
  for (const [key, item] of Object.entries(rest)) parts.push(`${words(key)}: ${value(item)}`);
  return parts.join(' · ');
}

/** The third-level log viewer, opened from Backup & settings. */
export function ActivityLogPage({ onReturn }: { onReturn: () => void }) {
  const log = useActivityLog();
  const heading = useRef<HTMLHeadingElement>(null);
  const [entries, setEntries] = useState<ActivityEntry[]>();
  const [days, setDays] = useState<RetentionDays>();
  const [filter, setFilter] = useState<Filter>('all');
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    heading.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await log.flush();
      const [list, retention] = await Promise.all([log.list(), log.retention()]);
      if (!cancelled) { setEntries(list); setDays(retention); }
    })().catch(() => { if (!cancelled) { setEntries([]); setError('Could not read the activity log on this device.'); } });
    return () => { cancelled = true; };
  }, [log, revision]);

  const problems = entries?.filter((entry) => entry.level !== 'action').length ?? 0;
  const visible = useMemo(() => entries?.filter((entry) => filter === 'all' ||
    (filter === 'problems' ? entry.level !== 'action' : entry.level === 'action')) ?? [], [entries, filter]);
  const byDay = useMemo(() => {
    const groups = new Map<string, ActivityEntry[]>();
    for (const entry of visible) {
      const group = groups.get(entry.day);
      if (group) group.push(entry);
      else groups.set(entry.day, [entry]);
    }
    return [...groups];
  }, [visible]);

  async function download() {
    if (!entries) return;
    setStatus('');
    setError('');
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      const result = await exportTextFile(formatLogFile(entries), `wealthflow-activity-${stamp}.log`, {
        title: 'Save Wealthflow activity log', mime: 'text/plain',
        filters: [{ name: 'Log file', extensions: import.meta.env.TAURI_ENV_PLATFORM === 'android' ? ['text/plain'] : ['log'] }],
      });
      if (result !== 'cancelled') log.action('log.download', { entries: entries.length });
      setStatus(result === 'saved' ? 'Activity log saved.' : result === 'cancelled' ? 'Download cancelled.' : 'Activity log download requested.');
    } catch {
      setError('Could not save the activity log file.');
    }
  }

  async function clear() {
    setStatus('');
    setError('');
    try {
      await log.clear();
      setConfirmingClear(false);
      setStatus('Activity log cleared.');
      setRevision((value) => value + 1);
    } catch {
      setError('Could not clear the activity log.');
    }
  }

  return <article className="activity-page" aria-labelledby="activity-title">
    <button type="button" className="text-button" onClick={onReturn}>Back to Backup &amp; settings</button>
    <h1 id="activity-title" ref={heading} tabIndex={-1}>Activity log</h1>
    <p className="field-help">
      {days === undefined ? 'Reading the log…' : days === 0 ? 'The activity log is off. Turn it on in Backup & settings.'
        : `Kept on this device for ${retentionLabel(days)}, one day at a time. No amounts, names or notes are recorded; amounts in errors show only their sign.`}
    </p>
    <div className="activity-toolbar">
      <div className="view-switch" role="group" aria-label="Show">
        <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All</button>
        <button type="button" aria-pressed={filter === 'problems'} onClick={() => setFilter('problems')}>Problems{problems ? ` (${problems})` : ''}</button>
        <button type="button" aria-pressed={filter === 'actions'} onClick={() => setFilter('actions')}>Actions</button>
      </div>
      <div className="actions">
        <button type="button" className="secondary" disabled={!entries?.length} onClick={() => void download()}>Download log file</button>
        <button type="button" className="text-button" disabled={!entries?.length} onClick={() => setConfirmingClear(true)}>Clear log</button>
      </div>
    </div>
    {confirmingClear && <div className="confirmation" role="group" aria-label="Confirm clearing the activity log">
      <p>Delete every activity entry on this device? Your records and plan are not affected.</p>
      <div className="actions">
        <button type="button" onClick={() => void clear()}>Clear activity log</button>
        <button type="button" className="secondary" onClick={() => setConfirmingClear(false)}>Keep it</button>
      </div>
    </div>}
    {error && <p className="error" role="alert">{error}</p>}
    {status && <p className="field-help" role="status">{status}</p>}
    {entries === undefined ? <p>Loading…</p> : byDay.length === 0
      ? <p className="activity-empty">{entries.length ? 'Nothing matches this filter.' : 'No activity recorded yet.'}</p>
      : byDay.map(([day, items]) => <section key={day} className="activity-day" aria-labelledby={`activity-${day}`}>
        <h2 id={`activity-${day}`}>{dayHeading(day)} <span className="activity-count">{items.length} {items.length === 1 ? 'event' : 'events'}</span></h2>
        <ol className="activity-list">
          {items.map((entry) => <li key={entry.seq ?? entry.at} className={`activity-entry level-${entry.level}`}>
            <time dateTime={entry.at}>{time(entry.at)}</time>
            <span className="activity-level">{LEVEL_LABELS[entry.level]}</span>
            <div className="activity-body">
              <strong>{eventLabel(entry.event)}</strong>
              {entry.detail && <span className="activity-detail">{detailText(entry)}</span>}
              {entry.error && <span className="activity-reason">{entry.error.name}{entry.error.message ? `: ${entry.error.message}` : ''}</span>}
              {entry.error?.stack && <details><summary>Technical details</summary><pre>{entry.error.stack}</pre></details>}
            </div>
          </li>)}
        </ol>
      </section>)}
  </article>;
}
