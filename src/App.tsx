import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createEmptyPlan, planSchema, type Plan } from './domain/plan';
import { nextPaycheck, type IncomeOccurrence } from './domain/income';
import { planForecast } from './domain/forecast';
import { formatCash, PlanInputError } from './domain/money';
import { Accounts } from './features/Accounts';
import { Income } from './features/Income';
import { Assets } from './features/Assets';
import { Automations } from './features/Automations';
import { ForecastContext, ForecastSummary, type ForecastResult } from './features/ForecastSummary';
import { Settings } from './features/Settings';
import { Scenarios } from './features/Scenarios';
import { OfflineSupport } from './features/OfflineSupport';
import { SetupGuide } from './features/SetupGuide';
import { Help } from './features/Help';
import { formatDate, horizonLabel, projectionHorizons, saveError } from './features/shared';
import { MAX_BACKUP_BYTES, parseBackup, restoreBackup, serializeBackup } from './storage/backup';
import { StorageError, type PlanRepository } from './storage/repository';
import { isTauri } from '@tauri-apps/api/core';
import { exportBackupFile, selectNativeBackup } from './platform/backupFiles';

type Section = 'accounts' | 'income' | 'transfers' | 'purchases';
type WorkspaceTab = 'projection' | Section;

function initialTab(plan: Plan): WorkspaceTab {
  if (!plan.accounts.some((account) => account.kind === 'spendable')) return 'accounts';
  return plan.incomeSchedules.length === 0 ? 'income' : 'projection';
}

function localDate() {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
}

export function App({ repository, today = localDate() }: { repository: PlanRepository; today?: string }) {
  const [initialPlan] = useState(() => createEmptyPlan(today, crypto.randomUUID()));
  const [plan, setPlan] = useState<Plan>();
  const [planEpoch, setPlanEpoch] = useState(0);
  const [settingsRevision, setSettingsRevision] = useState(0);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('projection');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const helpButton = useRef<HTMLButtonElement>(null);
  const workspaceScroll = useRef(0);
  const restoreHelpFocus = useRef(false);
  const [assetRequest, setAssetRequest] = useState(0);
  const [scenarioRequest, setScenarioRequest] = useState(0);
  const [projectionError, setProjectionError] = useState('');
  const [selectedPaycheck, setSelectedPaycheck] = useState<IncomeOccurrence>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState<{ text: string; plan: Plan }>();
  const [drafts, setDrafts] = useState<Record<string, boolean>>({});
  const [scenarioPending, setScenarioPending] = useState(false);
  const [resetConfirming, setResetConfirming] = useState(false);
  const [resetPhrase, setResetPhrase] = useState('');
  const resetHeading = useRef<HTMLHeadingElement>(null);
  const resetButton = useRef<HTMLButtonElement>(null);
  const restoreResetFocus = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const importButton = useRef<HTMLButtonElement>(null);
  const restoreFileFocus = useRef(false);
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const tabs = useRef<Partial<Record<WorkspaceTab, HTMLButtonElement>>>({});
  const settings = useRef<HTMLDetailsElement>(null);
  const markDraft = useCallback((key: string, active: boolean) => {
    setDrafts((current) => Boolean(current[key]) === active ? current : { ...current, [key]: active });
  }, []);
  const draftHandlers = useMemo(() => ({
    accounts: (active: boolean) => markDraft('accounts', active),
    income: (active: boolean) => markDraft('income', active),
    transfers: (active: boolean) => markDraft('transfers', active),
    purchases: (active: boolean) => markDraft('purchases', active),
    assets: (active: boolean) => markDraft('assets', active),
    settings: (active: boolean) => markDraft('settings', active),
  }), [markDraft]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const saved = await repository.load();
        const next = saved ?? initialPlan;
        if (cancelled) return;
        if (!saved) await repository.save(next);
        if (!cancelled) {
          setPlan(next);
          setActiveTab(initialTab(next));
        }
      } catch (cause) {
        if (!cancelled) setError(cause instanceof StorageError ? cause.message :
          'Could not open local storage. Existing data has not been deliberately erased. Check browser storage permissions, reload, or restore a valid backup.');
      } finally { if (!cancelled) setLoading(false); }
    }
    void load();
    return () => { cancelled = true; };
  }, [repository, initialPlan]);

  useEffect(() => { if (pending) previewHeading.current?.focus(); }, [pending]);
  useEffect(() => {
    if (!helpOpen && restoreHelpFocus.current) {
      window.scrollTo({ top: workspaceScroll.current, left: 0, behavior: 'auto' });
      helpButton.current?.focus({ preventScroll: true });
      restoreHelpFocus.current = false;
    }
  }, [helpOpen]);
  useEffect(() => {
    if (restoreFileFocus.current && !pending && !busy) {
      (importButton.current ?? fileInput.current)?.focus();
      restoreFileFocus.current = false;
    }
  }, [pending, busy]);
  useEffect(() => { if (resetConfirming) resetHeading.current?.focus(); }, [resetConfirming]);
  useEffect(() => {
    if (restoreResetFocus.current && !resetConfirming && !busy) {
      resetButton.current?.focus();
      restoreResetFocus.current = false;
    }
  }, [resetConfirming, busy]);
  const hasUnsavedWork = Object.values(drafts).some(Boolean) || scenarioPending;
  useEffect(() => {
    if (!hasUnsavedWork && !busy) return;
    const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnBeforeLeaving);
    return () => window.removeEventListener('beforeunload', warnBeforeLeaving);
  }, [hasUnsavedWork, busy]);

  function selectTab(tab: WorkspaceTab) {
    setActiveTab(tab);
    if (window.innerWidth <= 760) window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }

  function returnFromHelp() {
    restoreHelpFocus.current = true;
    setHelpOpen(false);
  }

  function open(group: Section) {
    selectTab(group);
  }

  async function savePlan(next: Plan, message: string) {
    if (saving.current) throw new PlanInputError('A save is already in progress. Wait for it to finish.');
    const result = planSchema.safeParse(next);
    if (!result.success) throw new PlanInputError(result.error.issues[0].message);
    saving.current = true;
    setBusy(true);
    setStatus('');
    setError('');
    try {
      await repository.save(result.data);
      setPlan(result.data);
      setPending(undefined);
      setStatus(message);
    } finally { saving.current = false; setBusy(false); }
  }

  async function applyScenarioPlan(next: Plan, message: string) {
    await savePlan(next, message);
    setSettingsRevision((revision) => revision + 1);
  }

  async function changeProjectionHorizon(value: string) {
    setProjectionError('');
    try {
      if (!plan) throw new PlanInputError('Wait for your local plan to open.');
      if (drafts.settings) throw new PlanInputError('Save or discard settings changes before changing the projection horizon.');
      const months = projectionHorizons.find((item) => String(item) === value);
      if (!months) throw new PlanInputError('Choose a supported projection horizon.');
      await savePlan({ ...plan, settings: { ...plan.settings, projectionMonths: months } }, 'Projection horizon saved. Forecast updated.');
      setSettingsRevision((revision) => revision + 1);
    } catch (cause) { setProjectionError(saveError(cause)); }
  }

  async function exportPlan() {
    if (!plan) return;
    setError('');
    setStatus('');
    setBusy(true);
    try {
      const text = serializeBackup(plan, new Date().toISOString());
      const result = await exportBackupFile(text, `wealthflow-${plan.asOfDate}.json`);
      setStatus(result === 'saved' ? 'Backup saved to your selected file. Keep it private.' :
        result === 'cancelled' ? 'Export cancelled. Your saved plan has not changed.' :
          'Backup download requested. Check your downloads and keep the file private.');
    } catch {
      setError('Could not export this plan. Check file access and that the plan is valid and smaller than 5 MB. Your saved plan has not changed.');
    } finally { setBusy(false); }
  }

  async function inspectNativeFile() {
    setPending(undefined);
    setError(''); setStatus(''); setBusy(true);
    try {
      const text = await selectNativeBackup();
      if (text === null) {
        setStatus('Import cancelled. Your current plan has not changed.');
        return;
      }
      setPending({ text, plan: parseBackup(text) });
    } catch {
      setError('Could not read this backup. Choose a valid Wealthflow JSON file smaller than 5 MB and check file access. Your current plan has not changed.');
    } finally { setBusy(false); }
  }

  async function inspectFile(file: File | undefined) {
    if (!file) return;
    setPending(undefined);
    setError('');
    setStatus('');
    setBusy(true);
    try {
      if (file.size > MAX_BACKUP_BYTES) throw new Error('Choose a Wealthflow JSON backup smaller than 5 MB.');
      const text = await file.text();
      setPending({ text, plan: parseBackup(text) });
    } catch (cause) {
      setError(cause instanceof Error && !(cause instanceof DOMException)
        ? cause.message : 'Could not read this file. Your current plan has not changed.');
    } finally { setBusy(false); if (fileInput.current) fileInput.current.value = ''; }
  }

  async function confirmImport() {
    if (!pending || saving.current) return;
    saving.current = true;
    setError('');
    setStatus('');
    setBusy(true);
    try {
      const restored = await restoreBackup(pending.text, repository);
      setPlan(restored);
      setActiveTab(initialTab(restored));
      setSelectedPaycheck(undefined);
      setAssetRequest(0);
      setScenarioRequest(0);
      setProjectionError('');
      setDrafts({});
      setScenarioPending(false);
      setResetConfirming(false);
      setResetPhrase('');
      setPlanEpoch((epoch) => epoch + 1);
      restoreFileFocus.current = true;
      setPending(undefined);
      setStatus('Backup restored and saved on this device. It replaced the previous plan.');
    } catch {
      setError('Could not restore the backup. Your last saved plan has not been replaced. Check browser storage and try again.');
    } finally { saving.current = false; setBusy(false); }
  }

  async function resetPlan() {
    if (resetPhrase !== 'RESET' || saving.current) return;
    saving.current = true;
    setBusy(true); setError(''); setStatus('');
    try {
      const empty = createEmptyPlan(today, crypto.randomUUID());
      await repository.replace(empty);
      setPlan(empty);
      setDrafts({});
      setScenarioPending(false);
      setSelectedPaycheck(undefined);
      setAssetRequest(0);
      setScenarioRequest(0);
      setProjectionError('');
      setPending(undefined);
      setPlanEpoch((epoch) => epoch + 1);
      setActiveTab('accounts');
      restoreResetFocus.current = true;
      setResetConfirming(false);
      setResetPhrase('');
      setStatus('Local plan reset to empty. Downloaded backups and offline app assets were not deleted.');
    } catch {
      setError('Could not reset local data. Saved data has not been replaced. Check browser storage permissions and retry.');
    } finally { saving.current = false; setBusy(false); }
  }

  const forecast = useMemo<ForecastResult | undefined>(() => {
    if (!plan) return undefined;
    try { return { ok: true, value: planForecast(plan) }; }
    catch (cause) {
      return { ok: false, error: cause instanceof Error ? cause.message : 'Cannot calculate the forecast. Check plan inputs.' };
    }
  }, [plan]);
  const upcoming = useMemo(() => {
    if (!plan) return undefined;
    try { return { occurrence: nextPaycheck(plan, plan.asOfDate > today ? plan.asOfDate : today) }; }
    catch { return { error: 'Cannot determine the next paycheck. Check income schedule dates.' }; }
  }, [plan, today]);
  const hasSpendable = plan?.accounts.some((account) => account.kind === 'spendable');
  const hasAccounts = Boolean(plan?.accounts.length);
  const hasDestination = plan?.accounts.some((account) => account.kind !== 'spendable');
  const setupStep = !hasSpendable ? 1 : !plan?.incomeSchedules.length ? 2 :
    !hasDestination || (!plan.transferSchedules.length && !plan.purchaseSchedules.length) ? 3 : undefined;
  const setupAction = !hasSpendable
    ? { tab: 'accounts' as const, label: 'Set up accounts', text: 'Add the spendable account that receives your pay.' }
    : !plan?.incomeSchedules.length
      ? { tab: 'income' as const, label: 'Set up income', text: 'Add your usual take-home pay and paydays.' }
      : !hasDestination
        ? { tab: 'accounts' as const, label: 'Add a savings destination', text: 'Choose where your savings will accumulate.' }
        : { tab: 'transfers' as const, label: 'Set up a transfer', text: 'Plan how much to move into savings and how often.' };
  const setupEmptyState = <section className="setup-empty" aria-labelledby="setup-empty-title">
    <span className="setup-step-label">Step 1 of 3</span>
    <h2 id="setup-empty-title">Start with the account that receives your pay</h2>
    <p>Add a checking or spendable account first. Then add your income and a savings destination to build a useful projection.</p>
    <button type="button" onClick={() => { open('accounts'); tabs.current.accounts?.focus(); }}>Go to Accounts</button>
    <p className="field-help">Manual entry only. No bank connection or sign-up.</p>
  </section>;
  const groups = [
    { key: 'projection', name: 'Projection', count: 0 },
    { key: 'accounts', name: 'Accounts', count: plan?.accounts.length ?? 0 },
    { key: 'income', name: 'Income', count: plan?.incomeSchedules.length ?? 0 },
    { key: 'transfers', name: 'Transfers', count: plan?.transferSchedules.length ?? 0 },
    { key: 'purchases', name: 'Purchases', count: plan?.purchaseSchedules.length ?? 0 },
  ] as const;
  const nextAction = plan && <div className="next-action">
    {setupStep ? <><div className="setup-prompt"><strong>Step {setupStep} of 3: {setupStep === 1 ? 'Set up accounts' : setupStep === 2 ? 'Add income' : 'Plan your savings'}</strong>
      <span>{setupAction.text}</span></div>
      <button type="button" onClick={() => { open(setupAction.tab); tabs.current[setupAction.tab]?.focus(); }}>{setupAction.label}</button>
      {setupStep === 3 && upcoming?.occurrence && <div className="setup-paycheck">
        <span>Next paycheck: {formatDate(upcoming.occurrence.effectiveDate)} · {formatCash(upcoming.occurrence.amountCents)}</span>
        <button type="button" className="secondary" disabled={busy || drafts.income}
          onClick={() => { setSelectedPaycheck(upcoming.occurrence); open('income'); }}>Record paycheck</button>
        {drafts.income && <span className="field-help">Finish or cancel the open income editor first.</span>}
      </div>}
      {setupStep === 3 && upcoming?.error && <span className="error" role="alert">{upcoming.error}</span>}</> :
        upcoming?.occurrence ? <><span>Next paycheck: {formatDate(upcoming.occurrence.effectiveDate)} · {formatCash(upcoming.occurrence.amountCents)}</span>
          {drafts.income && <span className="field-help">Finish or cancel the open income editor first.</span>}
          <button type="button" disabled={busy || drafts.income} onClick={() => { setSelectedPaycheck(upcoming.occurrence); open('income'); }}>Record paycheck</button></> :
          <span>{upcoming?.error ?? 'No unrecorded paycheck in the next 13 calendar months. Choose a month under Income to edit actuals.'}</span>}
  </div>;

  return <>
    <a className="skip-link" href="#main">Skip to content</a>
    <header className="site-header"><div className="brand">
      <span className="wordmark">wealthflow<span aria-hidden="true">.</span></span>
      <button type="button" className="help-button" ref={helpButton} aria-label="Help about Wealthflow"
        title="Help about Wealthflow" disabled={busy || loading} onClick={() => {
          if (helpOpen) { returnFromHelp(); return; }
          workspaceScroll.current = window.scrollY;
          setHelpOpen(true);
        }}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
          <circle cx="12" cy="12" r="10" />
          <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3m.08 4h.01" />
        </svg>
      </button>
      </div>
      <div className="actions" hidden={helpOpen}>
      {plan && !loading && <SetupGuide key={plan.planId} firstRun={!hasAccounts} selectTab={selectTab} active={!helpOpen} />}
      <button type="button" className="text-button" disabled={busy || loading} onClick={() => {
        setSettingsOpen(true); settings.current?.scrollIntoView?.({ block: 'start' });
      }}>Backup & settings</button>
      </div>
    </header>
    <main id="main" tabIndex={-1} aria-busy={loading || busy}>
      {helpOpen && <Help onReturn={returnFromHelp} />}
      <div hidden={helpOpen}>
      {loading ? <p role="status">Opening your local plan...</p> : <>
      <div className="page-heading"><div><h1>Your plan</h1><p>Income, savings, and recurring buys in one place.</p></div>{nextAction}</div>
      <div className="feedback">
        {status && <p role="status">{status}</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      {plan && forecast && <>
        <div className={`workspace${activeTab === 'projection' ? '' : ' is-editing'}`} key={planEpoch}>
            <div className="workspace-tabs" role="tablist" aria-label="Plan workspace">
              {groups.map((group, index) => <button type="button" role="tab" key={group.key}
                id={`tab-${group.key}`} aria-controls={`panel-${group.key}`} aria-selected={activeTab === group.key}
                aria-label={group.name}
                aria-describedby={(drafts[group.key] || (group.key === 'purchases' && drafts.assets)) ? `draft-${group.key}` : undefined}
                tabIndex={activeTab === group.key ? 0 : -1}
                ref={(element) => { if (element) tabs.current[group.key] = element; }}
                onClick={() => selectTab(group.key)}
                onKeyDown={(event) => {
                  const next = event.key === 'ArrowRight' ? (index + 1) % groups.length :
                    event.key === 'ArrowLeft' ? (index + groups.length - 1) % groups.length :
                      event.key === 'Home' ? 0 : event.key === 'End' ? groups.length - 1 : undefined;
                  if (next === undefined) return;
                  event.preventDefault();
                  selectTab(groups[next].key);
                  tabs.current[groups[next].key]?.focus();
                }}>
                <span>{group.name}</span>
                {group.key !== 'projection' && <span className="tab-count">{group.count}</span>}
                {(drafts[group.key] || (group.key === 'purchases' && drafts.assets)) && <>
                  <span id={`draft-${group.key}`} className="draft-badge">draft kept</span>
                  <span className="tab-mobile-draft" aria-hidden="true">Draft</span>
                </>}
              </button>)}
            </div>
            {hasAccounts && activeTab !== 'projection' && <ForecastContext result={forecast} hasDrafts={Object.values(drafts).some(Boolean)} />}
            <div className="plan-inputs" hidden={activeTab === 'projection'}>
            {groups.filter((group) => group.key !== 'projection').map((group) => <div className="section-body" key={group.key}
              role="tabpanel" id={`panel-${group.key}`} aria-labelledby={`tab-${group.key}`}
              hidden={activeTab !== group.key} tabIndex={0}>
                {!hasAccounts && group.key !== 'accounts' && activeTab === group.key && setupEmptyState}
                <div hidden={!hasAccounts && group.key !== 'accounts'}>
                {group.key === 'accounts' && <Accounts embedded plan={plan} busy={busy} save={savePlan} onDraftChange={draftHandlers.accounts} />}
                {group.key === 'income' && <Income embedded plan={plan} busy={busy} save={savePlan}
                  initialOccurrence={selectedPaycheck} goToAccounts={() => open('accounts')} onDraftChange={draftHandlers.income}
                  onActualClose={() => setSelectedPaycheck(undefined)} />}
                {group.key === 'transfers' && <Automations kind="transfer" plan={plan} busy={busy} save={savePlan} openAccounts={() => open('accounts')}
                  onDraftChange={draftHandlers.transfers} />}
                {group.key === 'purchases' && <>
                  <Automations kind="purchase" plan={plan} busy={busy} save={savePlan} openAccounts={() => open('accounts')}
                    openAssets={() => setAssetRequest((request) => request + 1)} onDraftChange={draftHandlers.purchases} />
                  <Assets plan={plan} busy={busy} save={savePlan} requestAdd={assetRequest} onDraftChange={draftHandlers.assets} />
                </>}
                </div>
            </div>)}
          </div>
          <div id="panel-projection" hidden={!hasAccounts && activeTab !== 'projection'} className={forecast.ok ? 'saved-projection' : 'projection-error-state'}
            role={activeTab === 'projection' ? 'tabpanel' : undefined}
            aria-labelledby={activeTab === 'projection' ? 'tab-projection' : undefined} tabIndex={activeTab === 'projection' ? 0 : undefined}>
            {!hasAccounts ? activeTab === 'projection' && setupEmptyState : <ForecastSummary plan={plan} result={forecast} hasDrafts={Object.values(drafts).some(Boolean)}
              onExploreScenario={() => setScenarioRequest((request) => request + 1)}
              projectionControls={<div className="horizon-control">
                <label htmlFor="projection-horizon">Projection horizon</label>
                <select id="projection-horizon" value={plan.settings.projectionMonths} disabled={busy || drafts.settings}
                  aria-invalid={Boolean(projectionError)} aria-describedby={projectionError ? 'projection-error' : drafts.settings ? 'projection-horizon-help' : undefined}
                  onChange={(event) => void changeProjectionHorizon(event.target.value)}>
                  {projectionHorizons.map((months) => <option key={months} value={months}>{horizonLabel(months)}</option>)}
                </select>
                {projectionError && <p id="projection-error" className="error" role="alert">{projectionError}</p>}
                {drafts.settings && <p id="projection-horizon-help" className="field-help">Save or discard settings changes to change the horizon.</p>}
              </div>} />}
          </div>
          <div hidden={!hasAccounts}>
            <Scenarios baseline={plan} busy={busy} hasBaselineDrafts={Object.values(drafts).some(Boolean)} save={applyScenarioPlan}
              onPendingChange={setScenarioPending} openRequest={scenarioRequest} />
          </div>
        </div>
      </>}
      <details id="settings" className="settings-disclosure" ref={settings} open={settingsOpen}
        onToggle={(event) => setSettingsOpen(event.currentTarget.open)}>
        <summary aria-label="Backup and settings">Backup & settings{drafts.settings && <span className="draft-badge"> · draft kept</span>}</summary>
        <div className="settings-content">
          {plan && <details className="plan-settings"><summary>Plan details & confidence settings</summary>
            <Settings key={`${planEpoch}-${settingsRevision}`} plan={plan} busy={busy} save={savePlan} onDraftChange={draftHandlers.settings} /></details>}
          <section className="backup-actions" aria-labelledby="backup-title">
            <h2 id="backup-title">Backup & restore</h2>
            <button type="button" onClick={() => void exportPlan()} disabled={!plan || busy || loading} aria-describedby="export-help">Export JSON backup</button>
            <p id="export-help" className="field-help">Saved plan only, not drafts. Files are unencrypted and may contain private financial information. Browser storage can be cleared; keep your own backup.</p>
            {isTauri() ? <button type="button" ref={importButton} className="secondary" disabled={busy || loading}
              aria-describedby="import-help" onClick={() => void inspectNativeFile()}>Import a Wealthflow backup</button> : <>
            <label htmlFor="backup-file">Import a Wealthflow backup</label>
            <input id="backup-file" ref={fileInput} type="file" accept=".json,application/json" disabled={busy || loading}
              aria-describedby="import-help" onChange={(event) => void inspectFile(event.target.files?.[0])} /></>}
            <p id="import-help" className="field-help">JSON, up to 5 MB. Preview first; incompatible versions are rejected.</p>
            {pending && <section className="confirmation" aria-labelledby="preview-title">
              <h3 id="preview-title" ref={previewHeading} tabIndex={-1}>Replace your current plan?</h3>
              <p>Replaces all saved data and unsaved drafts; does not merge. Export first to keep your current plan.</p>
              <dl><div><dt>Incoming plan</dt><dd>{pending.plan.displayName}</dd></div>
                <div><dt>Start date</dt><dd>{pending.plan.asOfDate}</dd></div>
                <div><dt>Accounts</dt><dd>{pending.plan.accounts.length}</dd></div>
                <div><dt>Schedules</dt><dd>{pending.plan.incomeSchedules.length + pending.plan.transferSchedules.length + pending.plan.purchaseSchedules.length}</dd></div></dl>
              <div className="actions"><button type="button" disabled={busy} onClick={() => void confirmImport()}>Replace plan with backup</button>
                <button type="button" className="secondary" disabled={busy} onClick={() => {
                  setPending(undefined); setStatus('Import cancelled. Your current plan has not changed.'); (importButton.current ?? fileInput.current)?.focus();
                }}>Cancel import</button></div>
            </section>}
            <div className="reset-local-data">
              <h3>Start over on this {isTauri() ? 'app' : 'browser'}</h3>
              <p className="field-help">Export a backup first. Reset clears saved accounts, schedules, actuals and assumptions, plus this tab's drafts. Other tabs must reload before saving.</p>
              <button type="button" className="secondary" ref={resetButton} disabled={busy || loading}
                onClick={() => { setResetConfirming(true); setResetPhrase(''); }}>Reset local plan</button>
              {resetConfirming && <section className="confirmation" aria-labelledby="reset-title">
                <h3 id="reset-title" ref={resetHeading} tabIndex={-1}>Reset all local plan data?</h3>
                <p>This cannot be undone without a file backup. Downloaded backups and offline app files are not removed.</p>
                <label htmlFor="reset-confirmation">Type RESET to confirm</label>
                <input id="reset-confirmation" autoComplete="off" value={resetPhrase} disabled={busy}
                  onChange={(event) => setResetPhrase(event.target.value)} aria-describedby="reset-help" />
                <p id="reset-help" className="field-help">The confirmation button stays disabled until RESET is entered exactly.</p>
                <div className="actions"><button type="button" disabled={busy || resetPhrase !== 'RESET'} onClick={() => void resetPlan()}>Confirm reset local plan</button>
                  <button type="button" className="secondary" disabled={busy} onClick={() => {
                    setResetConfirming(false); setResetPhrase(''); resetButton.current?.focus();
                  }}>Keep local plan</button></div>
              </section>}
            </div>
          </section>
          <OfflineSupport busy={busy} hasUnsavedWork={hasUnsavedWork} />
          <details className="privacy-note"><summary>Privacy & offline limitations</summary>
            <p>No login, analytics, bank links, financial uploads, or trading. Local storage and backups are not encrypted by Wealthflow. {isTauri()
              ? 'The installed native app bundles its assets and can reopen and calculate offline from first launch. Browser and native plans are separate; export/import to move a plan. Uninstalling or clearing app data can remove it.'
              : 'The production PWA caches static assets after an online visit on HTTPS or localhost; it can then reopen and calculate offline. Development builds are not offline-installed. Browser cleanup or changing origin/profile can make data unavailable.'} Device loss can remove data; keep file backups.</p>
          </details>
        </div>
      </details>
      </>}
      </div>
    </main>
    {!loading && <footer>Stored on this device · Personal planning, not financial advice</footer>}
  </>;
}
