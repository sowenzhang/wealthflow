import { useEffect, useRef, useState, type FormEvent } from 'react';
import { upsertAccount, upsertAsset } from '../domain/changes';
import { cashInput, formatCash, parseCash, PlanInputError } from '../domain/money';
import type { AssetReference, Plan } from '../domain/plan';
import { formatDate, parsePercentage, saveError, type SavePlan } from './shared';

function AssetForm({ plan, asset, busy, save, close }: {
  plan: Plan; asset: AssetReference | null; busy: boolean; save: SavePlan; close: () => void;
}) {
  const [identifier, setIdentifier] = useState(asset?.identifier ?? '');
  const [name, setName] = useState(asset?.name ?? '');
  const [price, setPrice] = useState(asset ? cashInput(asset.referencePriceCents) : '');
  const [date, setDate] = useState(asset?.referenceDate ?? plan.asOfDate);
  const [annualReturn, setAnnualReturn] = useState(String(asset?.annualPriceReturnPercent ?? 0));
  const [precision, setPrecision] = useState(String(asset?.sharePrecision ?? 12));
  const [error, setError] = useState('');
  const identifierInput = useRef<HTMLInputElement>(null);
  useEffect(() => { identifierInput.current?.focus(); }, []);
  const invalid = { 'aria-invalid': Boolean(error), 'aria-describedby': error ? 'asset-error' : undefined };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    try {
      if (!/^\d+$/.test(precision)) throw new PlanInputError('Share precision must be a whole number from 0 to 12.');
      await save(upsertAsset(plan, {
        assetId: asset?.assetId ?? crypto.randomUUID(), identifier, name: name.trim() || identifier,
        referencePriceCents: parseCash(price), referenceDate: date,
        annualPriceReturnPercent: parsePercentage(annualReturn), sharePrecision: Number(precision),
      }), 'Asset reference saved. Forecast updated.');
      close();
    } catch (cause) { setError(saveError(cause)); }
  }

  return <form className="editor" aria-labelledby="asset-form-title" onSubmit={(event) => void submit(event)}>
    <h3 id="asset-form-title">{asset ? 'Edit' : 'Add'} asset reference</h3>
    <fieldset disabled={busy}>
      <div className="form-grid">
        <div><label htmlFor="asset-identifier">Asset ticker or name</label>
          <input id="asset-identifier" ref={identifierInput} required maxLength={120} value={identifier}
            onChange={(event) => setIdentifier(event.target.value)} {...invalid} /></div>
        <div><label htmlFor="asset-price">Manual price per unit (USD)</label>
          <input id="asset-price" required inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} {...invalid} /></div>
        <div><label htmlFor="asset-date">Reference price date</label>
          <input id="asset-date" type="date" required min="0001-01-01" max="9999-12-31" value={date}
            onChange={(event) => setDate(event.target.value)} {...invalid} /></div>
      </div>
      <details className="advanced-options"><summary>Name, hypothetical return & precision</summary>
        <div className="form-grid">
          <div><label htmlFor="asset-name">Display name (optional)</label>
            <input id="asset-name" maxLength={120} value={name} onChange={(event) => setName(event.target.value)} {...invalid} /></div>
          <div><label htmlFor="asset-return">Hypothetical annual price return (%)</label>
            <input id="asset-return" inputMode="decimal" required value={annualReturn} onChange={(event) => setAnnualReturn(event.target.value)} {...invalid} /></div>
          <div><label htmlFor="asset-precision">Fractional-unit decimal places (0-12)</label>
            <input id="asset-precision" type="number" min={0} max={12} step={1} required value={precision}
              onChange={(event) => setPrecision(event.target.value)} {...invalid} /></div>
        </div>
      </details>
      <p className="field-help">Manual assumptions, not live quotes. Returns are ignored in contribution-only mode. No fees, taxes, or dividends.</p>
      {error && <p id="asset-error" role="alert" className="error">{error}</p>}
      <div className="actions"><button type="submit">Save asset reference</button>
        <button type="button" className="secondary" onClick={close}>Cancel</button></div>
    </fieldset>
  </form>;
}

function HoldingForm({ plan, busy, save, close }: { plan: Plan; busy: boolean; save: SavePlan; close: () => void }) {
  const [accountId, setAccountId] = useState(plan.accounts.find((account) => account.kind !== 'spendable')?.accountId ?? '');
  const [assetId, setAssetId] = useState(plan.assetReferences[0]?.assetId ?? '');
  const existing = (account: string, asset: string) => plan.accounts.find((entry) => entry.accountId === account)
    ?.startingHoldings.find((entry) => entry.assetId === asset)?.units ?? '0';
  const [units, setUnits] = useState(existing(accountId, assetId));
  const [error, setError] = useState('');
  const unitInput = useRef<HTMLInputElement>(null);
  useEffect(() => { unitInput.current?.focus(); }, []);
  const invalid = { 'aria-invalid': Boolean(error), 'aria-describedby': error ? 'holding-error' : undefined };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    try {
      const account = plan.accounts.find((entry) => entry.accountId === accountId);
      if (!account) throw new PlanInputError('Choose an existing savings or investment account.');
      await save(upsertAccount(plan, {
        ...account, startingHoldings: [
          ...account.startingHoldings.filter((entry) => entry.assetId !== assetId),
          { assetId, units: units.trim() },
        ],
      }), 'Starting position saved. Forecast updated.');
      close();
    } catch (cause) { setError(saveError(cause)); }
  }

  return <form className="editor" aria-labelledby="holding-title" onSubmit={(event) => void submit(event)}>
    <h3 id="holding-title">Starting investment position</h3>
    <p className="field-help">Units owned at the beginning of {formatDate(plan.asOfDate)}, before that day's scheduled purchases.</p>
    <fieldset disabled={busy}>
      <div className="form-grid">
        <div><label htmlFor="holding-account">Holding account</label><select id="holding-account" value={accountId} {...invalid}
          onChange={(event) => { setAccountId(event.target.value); setUnits(existing(event.target.value, assetId)); }}>
          {plan.accounts.filter((account) => account.kind !== 'spendable').map((account) => <option key={account.accountId} value={account.accountId}>{account.name}</option>)}
        </select></div>
        <div><label htmlFor="holding-asset">Held asset</label><select id="holding-asset" value={assetId} {...invalid}
          onChange={(event) => { setAssetId(event.target.value); setUnits(existing(accountId, event.target.value)); }}>
          {plan.assetReferences.map((asset) => <option key={asset.assetId} value={asset.assetId}>{asset.identifier}</option>)}
        </select></div>
        <div><label htmlFor="holding-units">Starting units</label><input id="holding-units" ref={unitInput} required inputMode="decimal"
          value={units} onChange={(event) => setUnits(event.target.value)} {...invalid} /></div>
      </div>
      {error && <p id="holding-error" role="alert" className="error">{error}</p>}
      <div className="actions"><button type="submit">Save starting position</button>
        <button type="button" className="secondary" onClick={close}>Cancel</button></div>
    </fieldset>
  </form>;
}

export function Assets({ plan, busy, save, requestAdd = 0, onDraftChange }: {
  plan: Plan; busy: boolean; save: SavePlan; requestAdd?: number; onDraftChange?: (active: boolean) => void;
}) {
  const [editing, setEditing] = useState<AssetReference | null | undefined>();
  const [holding, setHolding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  useEffect(() => { onDraftChange?.(editing !== undefined || holding); }, [editing, holding, onDraftChange]);
  useEffect(() => { if (requestAdd) { setHolding(false); setEditing(null); } }, [requestAdd]);
  useEffect(() => {
    if (restoreFocus.current && editing === undefined && !holding && !busy) {
      addButton.current?.focus();
      restoreFocus.current = false;
    }
  }, [editing, holding, busy]);
  const close = () => { restoreFocus.current = true; setEditing(undefined); setHolding(false); };
  return <section className="asset-references" aria-labelledby="assets-title">
    <div className="section-heading"><h3 id="assets-title">Reference prices & existing positions</h3>
      <div className="actions" hidden={editing !== undefined || holding}><button type="button" className="secondary" ref={addButton} disabled={busy || editing !== undefined || holding}
        onClick={() => setEditing(null)}>Add asset reference</button>
        {plan.assetReferences.length > 0 && plan.accounts.some((account) => account.kind !== 'spendable') &&
          <button type="button" className="secondary" disabled={busy || editing !== undefined || holding}
            onClick={() => setHolding(true)}>Set starting position</button>}</div>
    </div>
    {editing !== undefined && <AssetForm key={editing?.assetId ?? 'new'} plan={plan} asset={editing} busy={busy} save={save} close={close} />}
    {holding && <HoldingForm plan={plan} busy={busy} save={save} close={close} />}
    {plan.assetReferences.length > 0 && <ul className="reference-list">{plan.assetReferences.map((asset) => <li key={asset.assetId}>
      <div><strong>{asset.identifier}</strong><span>Manual {formatCash(asset.referencePriceCents)} per unit · {formatDate(asset.referenceDate)}</span>
        {asset.referenceDate < plan.asOfDate && <span>Reference predates the plan start; update it if no longer appropriate.</span>}</div>
      <button type="button" className="text-button" disabled={busy || editing !== undefined || holding} aria-label={`Edit asset ${asset.identifier}`} onClick={() => setEditing(asset)}>Edit</button>
    </li>)}</ul>}
  </section>;
}
