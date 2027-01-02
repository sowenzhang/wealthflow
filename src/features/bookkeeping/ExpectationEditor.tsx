import { useEffect, useRef, useState, type FormEvent } from 'react';
import { expectationSchema, normalizeLedgerAmount, type LedgerDataset, type LedgerExpectation } from '../../domain/ledger';
import type { CalendarRecurrence } from '../../domain/calendar';

type Repeat = CalendarRecurrence['type'];
const repeatLabels: Record<Repeat, string> = {
  once: 'Once',
  weekly: 'Every week',
  biweekly: 'Every two weeks',
  monthly: 'Every month',
  semimonthly: 'Twice a month',
};

const dateHelp: Record<Repeat, string> = {
  once: 'The day this is expected.',
  weekly: 'Repeats every 7 days from this date.',
  biweekly: 'Repeats every 14 days from this date.',
  monthly: 'Repeats on this day each month; shorter months use their last day.',
  semimonthly: 'The first of the two days each month; shorter months use their last day.',
};

function secondDayOf(expectation?: LedgerExpectation): string {
  return expectation?.recurrence.type === 'semimonthly' ? String(expectation.recurrence.days[1]) : 'last-day';
}

/** Adds or edits an expected income or bill. Saving never records an entry; it only changes projections. */
export function ExpectationEditor({ ledger, initial, defaultDate, busy, onSave, onCancel, onDraftChange }: {
  ledger: LedgerDataset;
  initial?: LedgerExpectation;
  defaultDate: string;
  busy: boolean;
  onSave: (expectation: LedgerExpectation, mode: 'create' | 'update') => Promise<boolean>;
  onCancel?: () => void;
  onDraftChange: (dirty: boolean) => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [type, setType] = useState<'income' | 'expense'>(initial?.type ?? 'expense');
  const [amount, setAmount] = useState(initial?.amount ?? '');
  const [categoryId, setCategoryId] = useState(initial?.categoryId ?? '');
  const [repeat, setRepeat] = useState<Repeat>(initial?.recurrence.type ?? 'monthly');
  const [date, setDate] = useState(initial?.recurrence.anchorDate ?? defaultDate);
  const [secondDay, setSecondDay] = useState(secondDayOf(initial));
  const [weekendPolicy, setWeekendPolicy] = useState<CalendarRecurrence['weekendPolicy']>(initial?.recurrence.weekendPolicy ?? 'none');
  const [endDate, setEndDate] = useState(initial?.endDate ?? '');
  const [error, setError] = useState('');
  const [errorField, setErrorField] = useState<'amount' | 'second' | 'end' | 'form'>();
  const baseline = useRef({ name, type, amount, categoryId, repeat, date, secondDay, weekendPolicy, endDate });
  const categories = ledger.categories.filter((category) => category.kind === type && (!category.archived || category.id === initial?.categoryId));
  const selectedCategory = categories.some((category) => category.id === categoryId) ? categoryId : categories[0]?.id ?? '';
  const baselineCategory = categories.some((category) => category.id === baseline.current.categoryId)
    ? baseline.current.categoryId : categories[0]?.id ?? '';
  const dirty = name !== baseline.current.name || type !== baseline.current.type || amount !== baseline.current.amount ||
    selectedCategory !== baselineCategory || repeat !== baseline.current.repeat || date !== baseline.current.date ||
    secondDay !== baseline.current.secondDay || weekendPolicy !== baseline.current.weekendPolicy || endDate !== baseline.current.endDate;
  useEffect(() => { onDraftChange(dirty); }, [dirty, onDraftChange]);
  useEffect(() => () => onDraftChange(false), [onDraftChange]);
  const prefix = initial ? `expectation-${initial.id}` : 'expectation-new';
  const invalid = (field: typeof errorField, help?: string) => errorField === field
    ? { 'aria-invalid': true, 'aria-describedby': [help, `${prefix}-error`].filter(Boolean).join(' ') }
    : help ? { 'aria-describedby': help } : {};

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError('');
    setErrorField(undefined);
    let normalized: string;
    try { normalized = normalizeLedgerAmount(amount); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Enter a positive amount.'); setErrorField('amount'); return; }
    const anchorDay = Number(date.slice(8));
    const base = { anchorDate: date, weekendPolicy };
    const recurrence = repeat === 'monthly' ? { type: repeat, ...base, day: anchorDay }
      : repeat === 'semimonthly' ? { type: repeat, ...base, days: [anchorDay, secondDay === 'last-day' ? 'last-day' : Number(secondDay)] }
        : { type: repeat, ...base };
    const stamp = new Date().toISOString();
    const candidate = {
      id: initial?.id ?? crypto.randomUUID(),
      name: name.trim(),
      type,
      amount: normalized,
      categoryId: selectedCategory,
      recurrence,
      ...(repeat !== 'once' && endDate ? { endDate } : {}),
      skippedDates: initial?.skippedDates ?? [],
      revision: initial?.revision ?? 1,
      createdAt: initial?.createdAt ?? stamp,
      updatedAt: stamp,
    };
    const parsed = expectationSchema.safeParse(candidate);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      setErrorField(issue?.path.includes('days') ? 'second' : issue?.path.includes('endDate') ? 'end' : 'form');
      setError(issue?.path.includes('days') ? 'Choose a second day that differs from the first and cannot coincide with it in February.'
        : issue?.path.includes('endDate') ? 'The end date must be on or after the first date.'
          : 'Check the name, amount, category and dates.');
      return;
    }
    if (await onSave(parsed.data, initial ? 'update' : 'create') && !initial) {
      baseline.current = { name: '', type, amount: '', categoryId, repeat, date, secondDay, weekendPolicy, endDate: '' };
      setName('');
      setAmount('');
      setEndDate('');
    }
  }

  return <form className="expectation-form" aria-label={initial ? `Edit ${initial.name}` : 'Add expected item'} onSubmit={(event) => void submit(event)}
    onKeyDown={(event) => { if (event.key === 'Escape' && onCancel) { event.stopPropagation(); onCancel(); } }}>
    <label htmlFor={`${prefix}-name`}>Name
      <input id={`${prefix}-name`} maxLength={80} required value={name} readOnly={busy} autoFocus={Boolean(initial)} onChange={(event) => setName(event.target.value)} />
    </label>
    <label htmlFor={`${prefix}-type`}>Type
      <select id={`${prefix}-type`} value={type} disabled={busy || Boolean(initial)} onChange={(event) => setType(event.target.value === 'income' ? 'income' : 'expense')}>
        <option value="expense">Bill or expense</option><option value="income">Income</option>
      </select>
    </label>
    <label htmlFor={`${prefix}-amount`}>Amount (USD)
      <input id={`${prefix}-amount`} inputMode="decimal" autoComplete="off" required value={amount} readOnly={busy} {...invalid('amount')} onChange={(event) => setAmount(event.target.value)} />
    </label>
    <label htmlFor={`${prefix}-category`}>Category
      <select id={`${prefix}-category`} value={selectedCategory} disabled={busy} onChange={(event) => setCategoryId(event.target.value)}>
        {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
      </select>
    </label>
    <label htmlFor={`${prefix}-repeat`}>Repeats
      <select id={`${prefix}-repeat`} value={repeat} disabled={busy} onChange={(event) => setRepeat(event.target.value as Repeat)}>
        {(Object.keys(repeatLabels) as Repeat[]).map((value) => <option key={value} value={value}>{repeatLabels[value]}</option>)}
      </select>
    </label>
    <div className="field">
    <label htmlFor={`${prefix}-date`}>{repeat === 'once' ? 'Date' : 'First date'}
      <input id={`${prefix}-date`} type="date" required value={date} readOnly={busy} aria-describedby={`${prefix}-date-help`} onChange={(event) => setDate(event.target.value)} />
    </label>
    <p className="field-help" id={`${prefix}-date-help`}>{dateHelp[repeat]}</p>
    </div>
    {repeat === 'semimonthly' && <label htmlFor={`${prefix}-second`}>Second day each month
      <select id={`${prefix}-second`} value={secondDay} disabled={busy} {...invalid('second')} onChange={(event) => setSecondDay(event.target.value)}>
        {Array.from({ length: 28 }, (_, index) => String(index + 1)).map((day) => <option key={day} value={day}>{day}</option>)}
        <option value="last-day">Last day</option>
      </select>
    </label>}
    <div className="field">
    <label htmlFor={`${prefix}-weekend`}>On a weekend
      <select id={`${prefix}-weekend`} value={weekendPolicy} disabled={busy} aria-describedby={`${prefix}-weekend-help`} onChange={(event) => setWeekendPolicy(event.target.value as typeof weekendPolicy)}>
        <option value="none">Keep the date</option>
        <option value="previous-weekday">Move to the Friday before</option>
        <option value="next-weekday">Move to the Monday after</option>
      </select>
    </label>
    <p className="field-help" id={`${prefix}-weekend-help`}>Applies when a scheduled date falls on a Saturday or Sunday; the item then counts in the month of the moved date.</p>
    </div>
    {repeat !== 'once' && <div className="field">
    <label htmlFor={`${prefix}-end`}>Last date (optional)
      <input id={`${prefix}-end`} type="date" value={endDate} min={date} readOnly={busy} {...invalid('end', `${prefix}-end-help`)} onChange={(event) => setEndDate(event.target.value)} />
    </label>
    <p className="field-help" id={`${prefix}-end-help`}>Leave blank to keep repeating.</p>
    </div>}
    {error && <p className="error" id={`${prefix}-error`} role="alert">{error}</p>}
    <div className="row-actions">
      <button type="submit" aria-disabled={busy || undefined} disabled={!name.trim() || !amount.trim() || !selectedCategory || !date}>{initial ? 'Save expected item' : 'Add expected item'}</button>
      {onCancel && <button type="button" className="secondary" aria-disabled={busy || undefined} onClick={() => { if (!busy) onCancel(); }}>Cancel</button>}
    </div>
  </form>;
}
