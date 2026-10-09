import { useRef, useState, type FormEvent } from 'react';
import { validatePlan } from '../domain/changes';
import { cashInput, parseCash, PlanInputError } from '../domain/money';
import type { Plan } from '../domain/plan';
import { dayChoice, horizonLabel, parsePercentage, projectionHorizons, saveError, type SavePlan } from './shared';

export function Settings({ plan, busy, save, onDraftChange }: {
  plan: Plan; busy: boolean; save: SavePlan; onDraftChange?: (active: boolean) => void;
}) {
  const [name, setName] = useState(plan.displayName);
  const [date, setDate] = useState(plan.asOfDate);
  const [months, setMonths] = useState(plan.settings.projectionMonths);
  const [target, setTarget] = useState(plan.settings.desiredSavingsRatePercent === undefined ? '' : String(plan.settings.desiredSavingsRatePercent));
  const [buffer, setBuffer] = useState(plan.settings.minimumSpendableBufferCents === undefined ? '' : cashInput(plan.settings.minimumSpendableBufferCents));
  const [reserve, setReserve] = useState(plan.settings.monthlyEssentialReserveCents === undefined ? '' : cashInput(plan.settings.monthlyEssentialReserveCents));
  const [reserveDay, setReserveDay] = useState(String(plan.settings.reserveDay ?? 1));
  const [reserveAccount, setReserveAccount] = useState(plan.settings.reserveAccountId ??
    plan.accounts.find((account) => account.kind === 'spendable')?.accountId ?? '');
  const [growth, setGrowth] = useState(plan.settings.useHypotheticalReturns ?? false);
  const [error, setError] = useState('');
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState('');
  const nameInput = useRef<HTMLInputElement>(null);
  const invalid = { 'aria-invalid': Boolean(error), 'aria-describedby': error ? 'settings-error' : undefined };

  function discard() {
    setName(plan.displayName);
    setDate(plan.asOfDate);
    setMonths(plan.settings.projectionMonths);
    setTarget(plan.settings.desiredSavingsRatePercent === undefined ? '' : String(plan.settings.desiredSavingsRatePercent));
    setBuffer(plan.settings.minimumSpendableBufferCents === undefined ? '' : cashInput(plan.settings.minimumSpendableBufferCents));
    setReserve(plan.settings.monthlyEssentialReserveCents === undefined ? '' : cashInput(plan.settings.monthlyEssentialReserveCents));
    setReserveDay(String(plan.settings.reserveDay ?? 1));
    setReserveAccount(plan.settings.reserveAccountId ?? plan.accounts.find((account) => account.kind === 'spendable')?.accountId ?? '');
    setGrowth(plan.settings.useHypotheticalReturns ?? false);
    setError('');
    setDirty(false);
    setMessage('Settings changes discarded. The saved plan is unchanged.');
    onDraftChange?.(false);
    nameInput.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      const source = reserveAccount || plan.accounts.find((account) => account.kind === 'spendable')?.accountId;
      if (reserve.trim() && !source) throw new PlanInputError('Add a spendable account before setting an essential reserve.');
      const settings: Plan['settings'] = {
        projectionMonths: months, useHypotheticalReturns: growth,
        ...(target.trim() ? { desiredSavingsRatePercent: parsePercentage(target) } : {}),
        ...(buffer.trim() ? { minimumSpendableBufferCents: parseCash(buffer) } : {}),
        ...(reserve.trim() ? { monthlyEssentialReserveCents: parseCash(reserve), reserveDay: dayChoice(reserveDay), reserveAccountId: source } : {}),
      };
      await save(validatePlan({ ...plan, displayName: name, asOfDate: date, settings }), 'Plan settings saved. Forecast updated.');
      setDirty(false);
      onDraftChange?.(false);
    } catch (cause) { setError(saveError(cause)); }
  }

  return <form className="settings-form" onChange={() => {
    setDirty(true); setMessage(''); onDraftChange?.(true);
  }} onSubmit={(event) => void submit(event)}>
    <fieldset disabled={busy}><legend>Plan details</legend>
      <div className="form-grid">
        <div><label htmlFor="plan-name">Plan name</label><input id="plan-name" ref={nameInput} required maxLength={120} value={name} {...invalid}
          onChange={(event) => setName(event.target.value)} /></div>
        <div><label htmlFor="start-date">Projection start date</label><input id="start-date" type="date" required min="0001-01-01" max="9999-12-31" value={date} {...invalid}
          onChange={(event) => setDate(event.target.value)} /></div>
        <div><label htmlFor="forecast-months">Forecast length</label><select id="forecast-months" value={months} {...invalid}
          onChange={(event) => { const selected = projectionHorizons.find((item) => String(item) === event.target.value); if (selected) setMonths(selected); }}>
          {projectionHorizons.map((item) => <option key={item} value={item}>{horizonLabel(item)}</option>)}
        </select></div>
      </div>
      <p className="field-help">Starting cash and existing units must describe the beginning of this date. Changing it does not change account snapshots.</p>
    </fieldset>
    <fieldset disabled={busy}><legend>Your confidence settings (optional)</legend>
      <div className="form-grid">
        <div><label htmlFor="saving-target">Contribution target (%)</label><input id="saving-target" inputMode="decimal" value={target} {...invalid}
          onChange={(event) => setTarget(event.target.value)} /></div>
        <div><label htmlFor="cash-buffer">Minimum cash per spendable account (USD)</label><input id="cash-buffer" inputMode="decimal" value={buffer} {...invalid}
          onChange={(event) => setBuffer(event.target.value)} /></div>
      </div>
      <p className="field-help">No target is assumed. A buffer is a balance threshold, not a monthly expense.</p>
    </fieldset>
    <fieldset disabled={busy}><legend>Essential reserve (optional planning allowance)</legend>
      <div className="form-grid">
        <div><label htmlFor="essential-reserve">Monthly essential reserve (USD)</label><input id="essential-reserve" inputMode="decimal" value={reserve} {...invalid}
          onChange={(event) => setReserve(event.target.value)} /></div>
        <div><label htmlFor="reserve-account">Reserve funding account</label><select id="reserve-account" value={reserveAccount || plan.accounts.find((account) => account.kind === 'spendable')?.accountId || ''} {...invalid}
          onChange={(event) => setReserveAccount(event.target.value)}>
          <option value="" disabled>Choose a spendable account</option>
          {plan.accounts.filter((account) => account.kind === 'spendable').map((account) => <option key={account.accountId} value={account.accountId}>{account.name}</option>)}
        </select></div>
        <div><label htmlFor="reserve-day">Reserve day of month</label><select id="reserve-day" value={reserveDay} {...invalid}
          onChange={(event) => setReserveDay(event.target.value)}>
          {Array.from({ length: 31 }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}</option>)}
          <option value="last-day">Last day</option>
        </select></div>
      </div>
      <p className="field-help">Not expense tracking. Clear the amount to remove it. Partial months post only on the chosen day, without prorating.</p>
    </fieldset>
    <fieldset disabled={busy}><legend>Price assumptions</legend>
      <label className="check-label"><input type="checkbox" checked={growth} onChange={(event) => setGrowth(event.target.checked)} />
        Use my hypothetical asset returns</label>
      <p className="field-help">Off by default: manual prices stay fixed. On: prices compound from each reference date using 365.25 days per year, rounded to cents. Returns change purchase prices and ending values. No taxes, fees, distributions, or dividends.</p>
    </fieldset>
    {error && <p id="settings-error" className="error" role="alert">{error}</p>}
    {message && <p className="field-help" aria-live="polite">{message}</p>}
    <div className="actions"><button type="submit" disabled={busy}>Save plan settings</button>
      {dirty && <button type="button" className="secondary" disabled={busy} onClick={discard}>Discard settings changes</button>}</div>
  </form>;
}
