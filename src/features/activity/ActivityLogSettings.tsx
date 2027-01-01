import { useEffect, useId, useState, type Ref } from 'react';
import { RETENTION_CHOICES, isRetention, type RetentionDays } from '../../storage/activityLog';
import { retentionLabel, useActivityLog } from './activityContext';

/** The Backup & settings entry point: how long to keep the log, and a link to the log page. */
export function ActivityLogSettings({ onView, buttonRef }: { onView: () => void; buttonRef?: Ref<HTMLButtonElement> }) {
  const log = useActivityLog();
  const id = useId();
  const [days, setDays] = useState<RetentionDays>();
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    void log.retention().then((value) => { if (!cancelled) setDays(value); });
    return () => { cancelled = true; };
  }, [log]);

  async function change(value: string) {
    const next = Number(value);
    if (!isRetention(next)) return;
    setStatus('');
    setError('');
    try {
      await log.setRetention(next);
      setDays(next);
      if (next > 0) log.action('log.retention', { days: next });
      setStatus(next === 0 ? 'Activity log turned off. Earlier activity was deleted.' : `Activity is now kept for ${retentionLabel(next)}. Older days were deleted.`);
    } catch {
      setError('Could not change the activity log setting. It is unchanged.');
    }
  }

  return <section className="activity-settings" aria-labelledby={`${id}-title`}>
    <h2 id={`${id}-title`}>Activity log</h2>
    <p className="field-help">A private record of what you did and what went wrong, to help troubleshoot. It stays on this device, is not included in backups,
      and holds no amounts, names or notes.</p>
    <div className="activity-settings-row">
      <div>
        <label htmlFor={`${id}-days`}>Keep activity for</label>
        <select id={`${id}-days`} value={days ?? ''} disabled={days === undefined} onChange={(event) => void change(event.target.value)}>
          {days === undefined && <option value="">Loading…</option>}
          {RETENTION_CHOICES.map((choice) => <option key={choice} value={choice}>{retentionLabel(choice)}</option>)}
        </select>
      </div>
      <button type="button" className="secondary" ref={buttonRef} onClick={onView}>View activity log</button>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {status && <p className="field-help" role="status">{status}</p>}
  </section>;
}
