import type { IncomeSchedule, Recurrence } from '../domain/plan';
import { dayChoice, describeRecurrence, type Timing } from './shared';
export type { Timing } from './shared';

const frequencies = [
  { value: 'semimonthly', label: 'Twice monthly' },
  { value: 'biweekly', label: 'Every two weeks' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'once', label: 'One time' },
  { value: 'per-paycheck', label: 'Every paycheck' },
] as const;
const policies = [
  { value: 'none', label: 'No adjustment' },
  { value: 'previous-weekday', label: 'Previous weekday' },
  { value: 'next-weekday', label: 'Next weekday' },
] as const;

export function RecurrenceFields({ prefix, value, onChange, incomes, allowLinked = false, errorId }: {
  prefix: string; value: Timing; onChange: (timing: Timing) => void; incomes: IncomeSchedule[];
  allowLinked?: boolean; errorId?: string;
}) {
  const recurrence = value.recurrence;
  const invalid = { 'aria-invalid': Boolean(errorId), 'aria-describedby': errorId };
  const base = recurrence.type === 'per-paycheck'
    ? { anchorDate: value.startDate, weekendPolicy: 'none' as const }
    : { anchorDate: recurrence.anchorDate, weekendPolicy: recurrence.weekendPolicy };
  const updateRecurrence = (next: Recurrence) => onChange({ ...value, recurrence: next });
  const daySelect = (id: string, label: string, selected: number | 'last-day', change: (day: number | 'last-day') => void) =>
    <div><label htmlFor={`${prefix}-${id}`}>{label}</label>
      <select id={`${prefix}-${id}`} value={selected} {...invalid} onChange={(event) => change(dayChoice(event.target.value))}>
        {Array.from({ length: 31 }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}</option>)}
        <option value="last-day">Last day</option>
      </select></div>;
  return <fieldset className="timing-fields">
    <legend>When</legend>
    <div className="form-grid">
      <div><label htmlFor={`${prefix}-frequency`}>Frequency</label>
        <select id={`${prefix}-frequency`} value={recurrence.type} {...invalid} onChange={(event) => {
          const choice = frequencies.find((entry) => entry.value === event.target.value);
          if (!choice) return;
          switch (choice.value) {
            case 'semimonthly': updateRecurrence({ ...base, type: choice.value, days: [15, 'last-day'] }); break;
            case 'monthly': updateRecurrence({ ...base, type: choice.value, day: 1 }); break;
            case 'per-paycheck': updateRecurrence({ type: choice.value, incomeScheduleId: incomes[0]?.scheduleId ?? '' }); break;
            default: updateRecurrence({ ...base, type: choice.value });
          }
        }}>
          {frequencies.filter((choice) => allowLinked || choice.value !== 'per-paycheck').map((choice) =>
            <option key={choice.value} value={choice.value} disabled={choice.value === 'per-paycheck' && incomes.length === 0}>{choice.label}</option>)}
        </select></div>
      <div><label htmlFor={`${prefix}-start`}>Schedule starts</label>
        <input id={`${prefix}-start`} type="date" required value={value.startDate} min="0001-01-01" max="9999-12-31" {...invalid}
          onChange={(event) => {
            const startDate = event.target.value;
            const next = recurrence.type === 'per-paycheck' ? recurrence : {
              ...recurrence, anchorDate: recurrence.anchorDate === value.startDate || recurrence.type === 'monthly' ||
                recurrence.type === 'semimonthly' ? startDate : recurrence.anchorDate,
            };
            onChange({ ...value, startDate, recurrence: next });
          }} /></div>
      {recurrence.type === 'monthly' && daySelect('day', 'Day of month', recurrence.day,
        (day) => updateRecurrence({ ...recurrence, day }))}
      {recurrence.type === 'semimonthly' && <>
        {daySelect('first-day', 'First monthly day', recurrence.days[0], (day) => updateRecurrence({ ...recurrence, days: [day, recurrence.days[1]] }))}
        {daySelect('second-day', 'Second monthly day', recurrence.days[1], (day) => updateRecurrence({ ...recurrence, days: [recurrence.days[0], day] }))}
      </>}
      {recurrence.type === 'per-paycheck' && <div><label htmlFor={`${prefix}-linked`}>Linked income</label>
        <select id={`${prefix}-linked`} required value={recurrence.incomeScheduleId} {...invalid}
          onChange={(event) => updateRecurrence({ ...recurrence, incomeScheduleId: event.target.value })}>
          {incomes.map((income) => <option key={income.scheduleId} value={income.scheduleId}>
            {income.label ?? 'Income'} · {describeRecurrence(income.recurrence)}{income.active ? '' : ' (paused)'}
          </option>)}
        </select></div>}
    </div>
    <details className="advanced-options"><summary>Date rules & optional end date</summary>
      <div className="form-grid">
        {recurrence.type !== 'per-paycheck' && <div><label htmlFor={`${prefix}-weekend`}>Weekend handling</label>
          <select id={`${prefix}-weekend`} value={recurrence.weekendPolicy} {...invalid} onChange={(event) => {
            const policy = policies.find((entry) => entry.value === event.target.value);
            if (policy) updateRecurrence({ ...recurrence, weekendPolicy: policy.value });
          }}>{policies.map((policy) => <option key={policy.value} value={policy.value}>{policy.label}</option>)}</select></div>}
        {(recurrence.type === 'weekly' || recurrence.type === 'biweekly' || recurrence.type === 'once') &&
          <div><label htmlFor={`${prefix}-anchor`}>{recurrence.type === 'once' ? 'Paycheck / execution date' : 'Repeat anchor date'}</label>
            <input id={`${prefix}-anchor`} type="date" required value={recurrence.anchorDate} min="0001-01-01" max="9999-12-31" {...invalid}
              onChange={(event) => updateRecurrence({ ...recurrence, anchorDate: event.target.value })} /></div>}
        <div><label htmlFor={`${prefix}-end`}>Schedule ends (optional)</label>
          <input id={`${prefix}-end`} type="date" value={value.endDate ?? ''} min="0001-01-01" max="9999-12-31" {...invalid}
            onChange={(event) => onChange({ ...value, endDate: event.target.value || undefined })} /></div>
      </div>
    </details>
    <p className="field-help">{recurrence.type === 'per-paycheck'
      ? 'Uses the linked paycheck dates, including recorded deposit-date changes.'
      : 'Short months use their last day. Bank holidays are not adjusted. Weekly dates follow the anchor weekday.'}</p>
  </fieldset>;
}
