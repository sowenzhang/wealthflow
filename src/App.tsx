import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { calculateMonthTotals, parseOccurrenceLink, type LedgerCategory, type LedgerDataset, type LedgerExpectation, type LedgerTag, type LedgerTransaction } from './domain/ledger';
import { encodeOutlookSettings, monthOutlook, outlookKey, type OutlookOccurrence, type OutlookSettings } from './domain/outlook';
import {
  ACTIVE_TRIP_KEY, encodeActiveTrip, filterTransactions, frequentCategories, isAmountExpression, parseAmountExpression,
  initialSplitParts, readActiveTrip, summarizeTransactions, tripAppliesTo, type ActiveTrip, type SplitPartInput,
} from './domain/ledgerReview';
import { formatCash, parseCash } from './domain/money';
import { addDays, shiftMonth } from './domain/calendar';
import { Help } from './features/Help';
import { OfflineSupport } from './features/OfflineSupport';
import { formatDay, formatMonth, formatSigned, signFor, transactionLabel } from './features/bookkeeping/format';
import { LedgerCalendar } from './features/bookkeeping/LedgerCalendar';
import { LedgerManagement } from './features/bookkeeping/LedgerManagement';
import { emptyReviewFilter, hasActiveFilter, type ReviewFilter } from './features/bookkeeping/filters';
import { LedgerReviewPanel } from './features/bookkeeping/LedgerReviewPanel';
import { LedgerOutlook } from './features/bookkeeping/LedgerOutlook';
import { LedgerYear } from './features/bookkeeping/LedgerYear';
import { SplitEditor } from './features/bookkeeping/SplitEditor';
import { PlanningWorkspace } from './PlanningWorkspace';
import { FlowWorkspace } from './features/flow/FlowWorkspace';
import { captureBackupRevision, parseBackupDocument, readPersistedSnapshot, restoreParsedBackupDocument, serializeBackupV2 } from './storage/backup';
import { createLedgerRepository, type LedgerRepository } from './storage/ledgerRepository';
import { createPlanRepository, type PlanRepository } from './storage/repository';
import { exportBackupFile, selectNativeBackup } from './platform/backupFiles';
import { backupHistoryKey, readBackupHistory, writeBackupHistory, type BackupHistory, type BackupHistoryRecords } from './platform/backupHistory';
import { amountSign, createActivityLog, type ActivityLog } from './storage/activityLog';
import { ActivityLogContext } from './features/activity/activityContext';
import { ActivityLogPage } from './features/activity/ActivityLogPage';
import { ActivityLogSettings } from './features/activity/ActivityLogSettings';
import { ErrorBoundary } from './features/activity/ErrorBoundary';

type Workspace = 'bookkeeping' | 'planning' | 'flow';
type LedgerView = 'ledger' | 'calendar' | 'outlook' | 'year';
type SplitUndo = { original: LedgerTransaction; added: LedgerTransaction[] };
type BackupDocument = ReturnType<typeof parseBackupDocument>;
type PendingImport = { document: BackupDocument; revision: Awaited<ReturnType<typeof captureBackupRevision>>; filename?: string };

function localDate() {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
}

/** The sign of a typed amount or sum, for failure details; the amount itself is never logged. */
function signOf(text: string) {
  try { return amountSign(parseAmountExpression(text)); } catch { return amountSign(text); }
}

function lastWorkspace(): Workspace {
  try {
    const saved = window.localStorage.getItem('wealthflow.last-workspace.v2');
    return saved === 'planning' || saved === 'bookkeeping' || saved === 'flow' ? saved : 'bookkeeping';
  } catch { return 'bookkeeping'; }
}

export function App({
  repository,
  ledgerRepository: providedLedgerRepository,
  databaseName = 'wealthflow',
  today = localDate(),
  initialWorkspace,
  activityLog,
}: {
  repository?: PlanRepository;
  ledgerRepository?: LedgerRepository;
  databaseName?: string;
  today?: string;
  initialWorkspace?: Workspace;
  activityLog?: ActivityLog;
}) {
  const [planRepository] = useState(() => repository ?? createPlanRepository(databaseName));
  const [ledgerRepository] = useState(() => providedLedgerRepository ?? createLedgerRepository(databaseName));
  const [activity] = useState(() => activityLog ?? createActivityLog(databaseName));
  // Flow reads and copies reserve settings through its own connection so Planning's save check still sees outside changes.
  const [flowPlanRepository] = useState(() => repository ?? createPlanRepository(databaseName));
  const [bookkeepingRequested] = useState(() => new URLSearchParams(window.location.search).get('workspace') === 'bookkeeping');
  const [workspace, setWorkspace] = useState<Workspace>(initialWorkspace ?? (bookkeepingRequested ? 'bookkeeping' : repository ? 'planning' : lastWorkspace()));
  const [planningOpened, setPlanningOpened] = useState(workspace === 'planning');
  const [flowOpened, setFlowOpened] = useState(workspace === 'flow');
  const [planEpoch, setPlanEpoch] = useState(0);
  const [ledgerEpoch, setLedgerEpoch] = useState(0);
  const [planHasDrafts, setPlanHasDrafts] = useState(false);
  const [outlookHasDrafts, setOutlookHasDrafts] = useState(false);
  const [managementHasDrafts, setManagementHasDrafts] = useState(false);
  const [tripHasDrafts, setTripHasDrafts] = useState(false);
  const [flowHasDrafts, setFlowHasDrafts] = useState(false);
  const [flowBusy, setFlowBusy] = useState(false);
  const [updateHeader, setUpdateHeader] = useState<HTMLElement | null>(null);
  const [planBusy, setPlanBusy] = useState(false);
  const [planningReady, setPlanningReady] = useState(false);
  const [ledger, setLedger] = useState<LedgerDataset>();
  const [ledgerLoading, setLedgerLoading] = useState(true);
  const [ledgerError, setLedgerError] = useState('');
  const [ledgerStatus, setLedgerStatus] = useState('');
  const [backupHistory, setBackupHistory] = useState<BackupHistoryRecords>({});
  const [backupHistoryError, setBackupHistoryError] = useState('');
  const [ledgerBusy, setLedgerBusy] = useState(false);
  const [ledgerHasDraft, setLedgerHasDraft] = useState(false);
  const [installRequested] = useState(() => new URLSearchParams(window.location.search).get('install') === '1');
  const [page, setPage] = useState<'workspace' | 'settings' | 'help' | 'activity'>(installRequested ? 'settings' : 'workspace');
  const [helpReturnPage, setHelpReturnPage] = useState<'workspace' | 'settings' | 'activity'>('workspace');
  const [settingsScope, setSettingsScope] = useState<'bookkeeping' | 'planning'>(workspace === 'planning' ? 'planning' : 'bookkeeping');
  const [selectedMonth, setSelectedMonth] = useState(today.slice(0, 7));
  const [entryType, setEntryType] = useState<'income' | 'expense' | 'refund' | 'transfer'>('expense');
  const [incomeBatch, setIncomeBatch] = useState(false);
  const [entryAmount, setEntryAmount] = useState('');
  const [entryDate, setEntryDate] = useState(today);
  const [entryCategory, setEntryCategory] = useState('');
  const [entryNote, setEntryNote] = useState('');
  const [entryTags, setEntryTags] = useState<string[]>([]);
  const [editing, setEditing] = useState<LedgerTransaction>();
  const [tagName, setTagName] = useState('');
  const [tagError, setTagError] = useState('');
  const [tagKind, setTagKind] = useState<'trip' | 'general'>('general');
  const [tagStartDate, setTagStartDate] = useState('');
  const [tagEndDate, setTagEndDate] = useState('');
  const [showTripDates, setShowTripDates] = useState(false);
  const [pendingUndo, setPendingUndo] = useState<LedgerTransaction>();
  const [zeroIncomeConfirmed, setZeroIncomeConfirmed] = useState(false);
  const [savedMonthLink, setSavedMonthLink] = useState('');
  const [pendingImport, setPendingImport] = useState<PendingImport>();
  const [fileInputKey, setFileInputKey] = useState(0);
  const [ledgerView, setLedgerView] = useState<LedgerView>('ledger');
  // Views stay mounted after their first opening so unfinished editors survive switching away.
  const [bookkeepingOpened, setBookkeepingOpened] = useState(workspace === 'bookkeeping');
  const [outlookOpened, setOutlookOpened] = useState(false);
  if (workspace === 'bookkeeping' && !bookkeepingOpened) setBookkeepingOpened(true);
  if (ledgerView === 'outlook' && !outlookOpened) setOutlookOpened(true);
  const [managementOpened, setManagementOpened] = useState(false);
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>(emptyReviewFilter);
  const [splitting, setSplitting] = useState<LedgerTransaction>();
  const [splitParts, setSplitParts] = useState<SplitPartInput[]>([]);
  const [pendingSplitUndo, setPendingSplitUndo] = useState<SplitUndo>();
  const [pendingRecordUndo, setPendingRecordUndo] = useState<LedgerTransaction>();
  const [tripOptOut, setTripOptOut] = useState(false);
  const entriesHeading = useRef<HTMLHeadingElement>(null);
  const amountInput = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);
  const importingBackup = useRef(false);
  const importRequest = useRef(0);
  const helpButton = useRef<HTMLButtonElement>(null);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const settingsHeading = useRef<HTMLHeadingElement>(null);
  const activityButton = useRef<HTMLButtonElement>(null);
  const restoreActivityFocus = useRef(false);
  const appOpenLogged = useRef(false);
  const restoreHeading = useRef<HTMLHeadingElement>(null);
  const ledgerFileInput = useRef<HTMLInputElement>(null);
  const ledgerImportButton = useRef<HTMLButtonElement>(null);
  const restoreLedgerImportFocus = useRef(false);
  const restoreHelpFocus = useRef(false);
  const restoreSettingsFocus = useRef(false);
  const focusEntries = useRef(false);
  // While Flow writes to the saved plan, navigation waits so no Planning draft can start and then be remounted away.
  const flowWriting = useRef(false);
  const settingsScroll = useRef(0);
  const helpScroll = useRef(0);
  const tagHasDraft = Boolean(tagName || tagStartDate || tagEndDate);
  const hasUnsavedWork = ledgerHasDraft || Boolean(splitting) || tagHasDraft || planHasDrafts || outlookHasDrafts ||
    managementHasDrafts || tripHasDrafts || flowHasDrafts;
  useEffect(() => {
    if (!hasUnsavedWork && !ledgerBusy && !planBusy && !flowBusy) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasUnsavedWork, ledgerBusy, planBusy, flowBusy]);
  const helpOpen = page === 'help';
  const settingsOpen = page === 'settings';
  if (settingsOpen && settingsScope === 'bookkeeping' && !managementOpened) setManagementOpened(true);

  useEffect(() => {
    function refreshHistory() {
      try {
        setBackupHistory(readBackupHistory(databaseName));
        setBackupHistoryError('');
      } catch {
        setBackupHistoryError('Backup history is unavailable in this browser. Check your saved files directly.');
      }
    }
    function onStorage(event: StorageEvent) {
      if (event.key === null || event.key === backupHistoryKey(databaseName)) refreshHistory();
    }
    refreshHistory();
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [databaseName, settingsOpen]);

  function rememberBackup(scope: BackupHistory['scope'], result: 'saved' | 'download' | 'cancelled') {
    if (result === 'cancelled') return;
    const record = { at: new Date().toISOString(), scope, result };
    try {
      writeBackupHistory(databaseName, record);
      setBackupHistory(readBackupHistory(databaseName));
      setBackupHistoryError('');
    } catch {
      setBackupHistoryError('The export was requested, but its history could not be saved. Check your saved files directly.');
    }
  }

  useEffect(() => {
    let cancelled = false;
    async function openLedger() {
      try {
        const dataset = await ledgerRepository.load();
        if (cancelled) return;
        setLedger(dataset);
        const upgradedPlan = bookkeepingRequested ? false : await ledgerRepository.takeLegacyPlanLanding();
        if (!cancelled && upgradedPlan && !repository && !initialWorkspace) {
          setWorkspace('planning');
          setPlanningOpened(true);
          try { window.localStorage.setItem('wealthflow.last-workspace.v2', 'planning'); }
          catch { setLedgerStatus('Savings Plan is ready. This browser could not remember your last workspace.'); }
        }
      } catch (cause) {
        activity.failure('ledger.load', cause);
        if (!cancelled) setLedgerError('Could not open the local ledger. Existing records were not replaced. Close other Wealthflow tabs, check browser storage permissions, or restore a valid backup.');
      } finally { if (!cancelled) setLedgerLoading(false); }
    }
    void openLedger();
    return () => { cancelled = true; };
  }, [ledgerRepository, repository, initialWorkspace, bookkeepingRequested, activity]);

  useEffect(() => {
    if (!appOpenLogged.current) {
      appOpenLogged.current = true;
      activity.action('app.open', { workspace, ...(isTauri() ? { app: 'installed' } : {}) });
    }
    const onError = (event: ErrorEvent) => activity.failure('app.exception', event.error ?? event.message);
    const onRejection = (event: PromiseRejectionEvent) => activity.failure('app.unhandled-rejection', event.reason);
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
    // The opening workspace is logged once; later switches are logged as navigation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activity]);

  useEffect(() => {
    const key = `income-confirmed-zero:${selectedMonth}`;
    setZeroIncomeConfirmed(Boolean(ledger?.preferences.some((preference) => preference.key === key && preference.value === 'true')));
  }, [ledger, selectedMonth]);

  useEffect(() => {
    setReviewFilter((current) => current.day && !current.day.startsWith(`${selectedMonth}-`) ? { ...current, day: undefined } : current);
  }, [selectedMonth]);

  useEffect(() => {
    if (!ledger || entryType === 'transfer') return;
    const kind = entryType === 'income' ? 'income' : 'expense';
    const options = ledger.categories.filter((category) => category.kind === kind &&
      (!category.archived || (editing && editing.categoryId === category.id)));
    if (!options.some((category) => category.id === entryCategory)) setEntryCategory(options[0]?.id ?? '');
  }, [ledger, entryType, entryCategory, editing]);

  useEffect(() => {
    if (!pendingUndo) return;
    const timeout = window.setTimeout(() => setPendingUndo(undefined), 10000);
    return () => window.clearTimeout(timeout);
  }, [pendingUndo]);
  useEffect(() => {
    if (!pendingRecordUndo) return;
    const timeout = window.setTimeout(() => setPendingRecordUndo(undefined), 10000);
    return () => window.clearTimeout(timeout);
  }, [pendingRecordUndo]);
  useEffect(() => {
    if (!pendingSplitUndo) return;
    const timeout = window.setTimeout(() => setPendingSplitUndo(undefined), 10000);
    return () => window.clearTimeout(timeout);
  }, [pendingSplitUndo]);
  useEffect(() => {
    if (page !== 'help' && restoreHelpFocus.current) {
      window.scrollTo({ top: helpScroll.current, left: 0, behavior: 'auto' });
      helpButton.current?.focus({ preventScroll: true });
      restoreHelpFocus.current = false;
      restoreSettingsFocus.current = false;
      return;
    }
    if (settingsOpen && restoreActivityFocus.current) {
      restoreActivityFocus.current = false;
      activityButton.current?.scrollIntoView?.({ block: 'center' });
      activityButton.current?.focus({ preventScroll: true });
    } else if (settingsOpen) {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      settingsHeading.current?.focus({ preventScroll: true });
      if (installRequested) requestAnimationFrame(() => {
        const installation = document.getElementById('offline-title');
        installation?.scrollIntoView?.({ block: 'center' });
        installation?.focus({ preventScroll: true });
      });
    } else if (restoreSettingsFocus.current) {
      window.scrollTo({ top: settingsScroll.current, left: 0, behavior: 'auto' });
      settingsButton.current?.focus({ preventScroll: true });
      restoreSettingsFocus.current = false;
    }
  }, [page, settingsOpen, installRequested]);
  useEffect(() => {
    if (settingsOpen && settingsScope === 'bookkeeping' && pendingImport && !ledgerBusy) restoreHeading.current?.focus();
    if (settingsOpen && settingsScope === 'bookkeeping' && !pendingImport && !ledgerBusy && restoreLedgerImportFocus.current) {
      (ledgerImportButton.current ?? ledgerFileInput.current)?.focus();
      restoreLedgerImportFocus.current = false;
    }
  }, [pendingImport, settingsOpen, settingsScope, ledgerBusy]);

  const totalsResult = useMemo(() => {
    if (!ledger) return { totals: undefined, error: '' };
    try { return { totals: calculateMonthTotals(ledger, selectedMonth), error: '' }; }
    catch (cause) {
      return {
        totals: undefined,
        error: cause instanceof Error ? cause.message : 'Could not calculate the selected month.',
      };
    }
  }, [ledger, selectedMonth]);
  const totals = totalsResult.totals;
  const outlook = useMemo(() => {
    if (!ledger || !totals) return undefined;
    try { return monthOutlook(ledger, selectedMonth, today); }
    catch { return undefined; }
  }, [ledger, selectedMonth, today, totals]);
  const monthTransactions = useMemo(() => ledger?.transactions
    .filter((transaction) => transaction.localDate.startsWith(`${selectedMonth}-`))
    .sort((first, second) => second.localDate.localeCompare(first.localDate) || second.createdAt.localeCompare(first.createdAt)) ?? [],
  [ledger, selectedMonth]);
  const incomeRecorded = monthTransactions.some((transaction) => transaction.type === 'income');
  const needsIncomeConfirmation = monthTransactions.length > 0 && !incomeRecorded && !zeroIncomeConfirmed;
  const filterActive = hasActiveFilter(reviewFilter);
  const visibleTransactions = useMemo(() => filterTransactions(monthTransactions, {
    ...(reviewFilter.day ? { period: reviewFilter.day } : {}),
    ...(reviewFilter.categoryId ? { categoryId: reviewFilter.categoryId } : {}),
    tagIds: reviewFilter.tagIds,
    tagMode: reviewFilter.tagMode,
    excludeTagIds: reviewFilter.excludeTagIds,
  }), [monthTransactions, reviewFilter]);
  const visibleSummary = summarizeTransactions(visibleTransactions);
  const activeTrip = ledger ? readActiveTrip(ledger) : undefined;
  const tripTag = activeTrip && ledger?.tags.find((tag) => tag.id === activeTrip.tagId);
  const tripTagApplies = Boolean(tripTag && !editing && entryType !== 'transfer' && !tripOptOut && tripAppliesTo(activeTrip, entryDate));
  const effectiveTags = tripTagApplies && tripTag && !entryTags.includes(tripTag.id) ? [...entryTags, tripTag.id] : entryTags;
  const amountTotal = (() => {
    if (!isAmountExpression(entryAmount)) return '';
    try { return parseAmountExpression(entryAmount); } catch { return ''; }
  })();

  function rememberWorkspace(next: Workspace) {
    if (flowWriting.current) return;
    if (next !== workspace || page !== 'workspace') activity.action('navigate.workspace', { to: next, from: page === 'workspace' ? workspace : page });
    setPage('workspace');
    setWorkspace(next);
    if (next === 'planning') setPlanningOpened(true);
    if (next === 'flow') setFlowOpened(true);
    try { window.localStorage.setItem('wealthflow.last-workspace.v2', next); }
    catch { setLedgerStatus('Workspace changed, but this browser could not remember your last workspace.'); }
  }

  useEffect(() => {
    if (!focusEntries.current || workspace !== 'bookkeeping' || ledgerView !== 'ledger') return;
    focusEntries.current = false;
    entriesHeading.current?.focus();
  }, [workspace, ledgerView, reviewFilter]);

  function openLedgerFromFlow(month: string, categoryId?: string) {
    focusEntries.current = true;
    setSelectedMonth(month);
    setReviewFilter({ ...emptyReviewFilter, ...(categoryId ? { categoryId } : {}) });
    setLedgerView('ledger');
    rememberWorkspace('bookkeeping');
  }

  function markLedgerDraft() {
    setLedgerHasDraft(true);
    setLedgerStatus('');
    setSavedMonthLink('');
  }

  function clearEntry() {
    setEditing(undefined);
    setEntryAmount('');
    setEntryNote('');
    setEntryTags([]);
    setTripOptOut(false);
    setLedgerHasDraft(false);
    setPendingUndo(undefined);
    setLedgerStatus('');
    setSavedMonthLink('');
    dismissEntryError();
  }

  function dismissEntryError() {
    if (ledger) setLedgerError('');
  }

  function entryDetail() {
    return {
      type: entryType, amount: signOf(entryAmount), ...(isAmountExpression(entryAmount) ? { addedAmounts: true } : {}),
      category: entryType === 'transfer' ? 'none needed' : entryCategory ? 'chosen' : 'missing', date: entryDate ? 'chosen' : 'missing',
      ...(editing ? { revision: editing.revision } : {}),
    };
  }

  async function saveEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ledger || busyRef.current || !entryDate) return;
    busyRef.current = true;
    setLedgerBusy(true);
    setLedgerError('');
    setLedgerStatus('');
    try {
      const amount = parseAmountExpression(entryAmount);
      const now = new Date().toISOString();
      // Keep imported metadata the editor does not show; drop a refund link only when the type no longer allows it.
      const hidden = editing ? {
        ...(editing.accountId ? { accountId: editing.accountId } : {}),
        ...(editing.occurrenceId ? { occurrenceId: editing.occurrenceId } : {}),
        ...(editing.splitGroupId ? { splitGroupId: editing.splitGroupId } : {}),
        ...(editing.originalExpenseId && entryType === 'refund' ? { originalExpenseId: editing.originalExpenseId } : {}),
      } : {};
      const values = {
        ...hidden,
        id: editing?.id ?? crypto.randomUUID(),
        localDate: entryDate,
        type: entryType,
        amount,
        ...(entryType === 'transfer' ? {} : { categoryId: entryCategory }),
        // Transfers do not show tag choices, so an edited transfer keeps the tags it already had.
        tagIds: entryType === 'transfer' ? (editing?.type === 'transfer' ? editing.tagIds : []) : effectiveTags,
        createdAt: editing?.createdAt ?? now,
        updatedAt: now,
        ...(entryNote.trim() ? { note: entryNote.trim() } : {}),
      } as const;
      const saved = editing
        ? await ledgerRepository.updateTransaction({ ...values, revision: editing.revision })
        : await ledgerRepository.createTransaction(values);
      setLedger((current) => current && ({
        ...current,
        transactions: [...current.transactions.filter((transaction) => transaction.id !== saved.id), saved],
      }));
      activity.action(editing ? 'entry.edit' : 'entry.add', {
        type: saved.type, tags: saved.tagIds.length, ...(isAmountExpression(entryAmount) ? { addedAmounts: true } : {}),
        ...(saved.localDate.slice(0, 7) !== selectedMonth ? { otherMonth: true } : {}),
      });
      setEditing(undefined);
      if (saved.type === 'income' && !incomeBatch) setEntryType('expense');
      setEntryAmount('');
      setEntryNote('');
      setEntryTags([]);
      setTripOptOut(false);
      setLedgerHasDraft(false);
      setLedgerStatus(editing ? 'Entry updated and saved.' : `Entry saved${amountTotal ? ` as ${formatCash(parseCash(amount))}` : ''}.`);
      if (saved.localDate.slice(0, 7) !== selectedMonth) {
        setSavedMonthLink(saved.localDate.slice(0, 7));
        setLedgerStatus('Entry saved to its selected date. Choose its month to view it.');
      }
      requestAnimationFrame(() => amountInput.current?.focus());
    } catch (cause) {
      activity.failure(editing ? 'entry.edit' : 'entry.add', cause, entryDetail());
      setLedgerError(cause instanceof Error ? cause.message : 'Could not save this entry. The draft is still available.');
    } finally {
      busyRef.current = false;
      setLedgerBusy(false);
    }
  }

  async function deleteEntry(transaction: LedgerTransaction) {
    if (busyRef.current) return;
    busyRef.current = true;
    setLedgerBusy(true);
    setLedgerError('');
    try {
      const deleted = await ledgerRepository.deleteTransaction(transaction.id, transaction.revision);
      setLedger((current) => current && ({
        ...current,
        transactions: current.transactions.filter((entry) => entry.id !== deleted.id),
      }));
      setPendingUndo(deleted);
      activity.action('entry.delete', { type: deleted.type, ...(deleted.splitGroupId ? { split: true } : {}) });
      setLedgerStatus('Entry deleted. Undo is available for 10 seconds.');
    } catch (cause) {
      activity.failure('entry.delete', cause, { type: transaction.type, amount: amountSign(transaction.amount), revision: transaction.revision });
      setLedgerError(cause instanceof Error ? cause.message : 'Could not delete this entry.');
    } finally {
      busyRef.current = false;
      setLedgerBusy(false);
    }
  }

  async function undoDelete() {
    if (!pendingUndo || busyRef.current) return;
    busyRef.current = true;
    setLedgerBusy(true);
    setLedgerError('');
    try {
      const restored = await ledgerRepository.restoreTransaction(pendingUndo);
      setLedger((current) => current && ({ ...current, transactions: [...current.transactions, restored] }));
      setPendingUndo(undefined);
      activity.action('entry.restore', { type: restored.type });
      setLedgerStatus('Entry restored.');
    } catch (cause) {
      activity.failure('entry.restore', cause, { type: pendingUndo.type });
      setLedgerError(cause instanceof Error ? cause.message : 'Could not undo deletion.');
    } finally {
      busyRef.current = false;
      setLedgerBusy(false);
    }
  }

  function editEntry(transaction: LedgerTransaction) {
    setEditing(transaction);
    setEntryType(transaction.type);
    setEntryAmount(transaction.amount);
    setEntryDate(transaction.localDate);
    setEntryCategory(transaction.categoryId ?? '');
    setEntryNote(transaction.note ?? '');
    setEntryTags(transaction.tagIds);
    setLedgerHasDraft(true);
    setLedgerError('');
    requestAnimationFrame(() => amountInput.current?.focus());
  }

  function repeatEntry(transaction: LedgerTransaction) {
    setEditing(undefined);
    setSplitting(undefined);
    setEntryType(transaction.type);
    setEntryAmount(transaction.amount);
    setEntryCategory(transaction.categoryId ?? '');
    setEntryNote(transaction.note ?? '');
    setEntryTags(transaction.tagIds.filter((id) => !ledger?.tags.find((tag) => tag.id === id)?.archived));
    setLedgerHasDraft(true);
    setLedgerError('');
    setSavedMonthLink('');
    setLedgerStatus(`Repeating ${transactionLabel(transaction, ledger!)} on ${entryDate}. Check the amount and date, then save.`);
    requestAnimationFrame(() => amountInput.current?.focus());
  }

  /** `committed` lets an action log success as soon as its write is stored, before any refresh that could still fail. */
  async function runLedgerAction(action: (committed: () => void) => Promise<void>, failure: string, event: string, detail?: Record<string, string | number | boolean>): Promise<boolean> {
    if (busyRef.current) return false;
    busyRef.current = true;
    setLedgerBusy(true);
    setLedgerError('');
    let stored = false;
    const committed = () => { if (!stored) { stored = true; activity.action(event, detail); } };
    try {
      await action(committed);
      committed();
      return true;
    } catch (cause) {
      activity.failure(event, cause, stored ? { ...detail, stage: 'refresh after the change was saved' } : detail);
      setLedgerError(cause instanceof Error ? cause.message : failure);
      return false;
    } finally {
      busyRef.current = false;
      setLedgerBusy(false);
    }
  }

  function saveSplit(original: LedgerTransaction, parts: SplitPartInput[], amounts: string[]) {
    void runLedgerAction(async () => {
      const now = new Date().toISOString();
      const splitGroupId = original.splitGroupId ?? crypto.randomUUID();
      const additions = parts.map((part, index) => ({
        id: crypto.randomUUID(),
        localDate: original.localDate,
        type: original.type,
        amount: amounts[index],
        categoryId: part.categoryId,
        tagIds: part.tagIds,
        splitGroupId,
        createdAt: now,
        updatedAt: now,
        ...(part.note?.trim() ? { note: part.note.trim() } : {}),
        ...(original.accountId ? { accountId: original.accountId } : {}),
        ...(original.originalExpenseId ? { originalExpenseId: original.originalExpenseId } : {}),
        // The plan occurrence link stays on the first part so the recorded occurrence is not orphaned.
        ...(index === 0 && original.occurrenceId ? { occurrenceId: original.occurrenceId } : {}),
      }));
      const { added } = await ledgerRepository.replaceTransactions([{ id: original.id, revision: original.revision }], additions);
      setLedger((current) => current && ({
        ...current,
        transactions: [...current.transactions.filter((entry) => entry.id !== original.id), ...added],
      }));
      setSplitting(undefined);
      setPendingUndo(undefined);
      setPendingSplitUndo({ original, added });
      setLedgerStatus(`Entry split into ${added.length} parts. Undo is available for 10 seconds.`);
      requestAnimationFrame(() => entriesHeading.current?.focus());
    }, 'Could not split this entry. Nothing was changed.', 'entry.split', { type: original.type, parts: parts.length, partAmounts: amounts.map((amount) => signOf(amount)).join(', ') });
  }

  function undoSplit() {
    if (!pendingSplitUndo) return;
    const { original, added } = pendingSplitUndo;
    void runLedgerAction(async () => {
      const { added: restored } = await ledgerRepository.replaceTransactions(
        added.map((entry) => ({ id: entry.id, revision: entry.revision })), [original], { restoring: true });
      const removedIds = new Set(added.map((entry) => entry.id));
      setLedger((current) => current && ({
        ...current,
        transactions: [...current.transactions.filter((entry) => !removedIds.has(entry.id)), ...restored],
      }));
      setPendingSplitUndo(undefined);
      setLedgerStatus('Split undone. The original entry is restored.');
    }, 'Could not undo the split.', 'entry.split-undo', { parts: added.length });
  }

  function saveCategory(category: LedgerCategory) {
    return runLedgerAction(async () => {
      const saved = await ledgerRepository.saveCategory(category);
      setLedger((current) => current && ({
        ...current,
        categories: current.categories.some((entry) => entry.id === saved.id)
          ? current.categories.map((entry) => entry.id === saved.id ? saved : entry)
          : [...current.categories, saved].sort((first, second) => first.kind === second.kind
            ? first.displayOrder - second.displayOrder : first.kind === 'income' ? -1 : 1),
      }));
      setLedgerStatus(`Category ${saved.name} saved.`);
    }, 'Could not save this category.', 'category.save', { kind: category.kind, archived: category.archived, isNew: !ledger?.categories.some((entry) => entry.id === category.id) });
  }

  function saveTag(tag: LedgerTag) {
    return runLedgerAction(async () => {
      const saved = await ledgerRepository.saveTag(tag);
      setLedger((current) => current && ({ ...current, tags: current.tags.map((entry) => entry.id === saved.id ? saved : entry) }));
      if (saved.archived) {
        // Archiving only hides a tag from new choices; an entry being edited keeps it.
        setEntryTags((current) => current.filter((id) => id !== saved.id || Boolean(editing?.tagIds.includes(id))));
        setReviewFilter((current) => ({
          ...current,
          tagIds: current.tagIds.filter((id) => id !== saved.id),
          excludeTagIds: current.excludeTagIds.filter((id) => id !== saved.id),
        }));
      }
      setLedgerStatus(`Tag ${saved.name} saved.`);
    }, 'Could not save this tag.', 'tag.save', { kind: tag.kind, archived: tag.archived });
  }

  function deleteTag(tag: LedgerTag) {
    return runLedgerAction(async (committed) => {
      const { untaggedEntries } = await ledgerRepository.deleteTag(tag.id);
      committed();
      setEntryTags((current) => current.filter((id) => id !== tag.id));
      setReviewFilter((current) => ({
        ...current,
        tagIds: current.tagIds.filter((id) => id !== tag.id),
        excludeTagIds: current.excludeTagIds.filter((id) => id !== tag.id),
      }));
      // Undo snapshots may reference the deleted tag or stale revisions.
      setPendingUndo(undefined);
      setPendingSplitUndo(undefined);
      setPendingRecordUndo(undefined);
      const reloaded = await ledgerRepository.load();
      setLedger(reloaded);
      refreshDrafts(reloaded);
      setSplitParts((current) => current.map((part) => ({ ...part, tagIds: part.tagIds.filter((id) => id !== tag.id) })));
      setLedgerStatus(`Tag ${tag.name} deleted${untaggedEntries ? ` and removed from ${untaggedEntries} ${untaggedEntries === 1 ? 'entry' : 'entries'}` : ''}.`);
    }, 'Could not delete this tag.', 'tag.delete', { kind: tag.kind });
  }

  function setActiveTrip(trip: ActiveTrip | undefined) {
    void runLedgerAction(async () => {
      const preference = { key: ACTIVE_TRIP_KEY, value: encodeActiveTrip(trip) };
      await ledgerRepository.savePreference(preference);
      setLedger((current) => current && ({
        ...current,
        preferences: [...current.preferences.filter((item) => item.key !== ACTIVE_TRIP_KEY), preference],
      }));
      setTripOptOut(false);
      const name = trip && ledger?.tags.find((tag) => tag.id === trip.tagId)?.name;
      setLedgerStatus(name ? `Trip mode on. New entries will be tagged ${name}.` : 'Trip mode ended. New entries are no longer tagged automatically.');
    }, 'Could not change trip mode.', 'trip.change', { on: Boolean(trip) });
  }

  function replaceTransaction(saved: LedgerTransaction) {
    setLedger((current) => current && ({
      ...current,
      transactions: [...current.transactions.filter((entry) => entry.id !== saved.id), saved],
    }));
    // An open editor for this entry keeps its draft but saves against the new revision and link.
    setEditing((current) => current?.id === saved.id ? saved : current);
  }

  function replaceExpectation(saved: LedgerExpectation) {
    setLedger((current) => current && ({
      ...current,
      expectations: [...(current.expectations ?? []).filter((entry) => entry.id !== saved.id), saved],
    }));
  }

  /** Keeps open entry and split drafts but points them at reloaded revisions, so unsaved edits are not lost. */
  function refreshDrafts(reloaded: LedgerDataset) {
    setEditing((current) => current && reloaded.transactions.find((entry) => entry.id === current.id));
    setSplitting((current) => current && reloaded.transactions.find((entry) => entry.id === current.id));
  }

  function saveOutlookSettings(settings: OutlookSettings) {
    return runLedgerAction(async () => {
      const preference = { key: outlookKey(selectedMonth), value: encodeOutlookSettings(settings) };
      const stored = ledger?.preferences.find((item) => item.key === preference.key)?.value ?? null;
      await ledgerRepository.savePreference(preference, stored);
      setLedger((current) => current && ({
        ...current,
        preferences: [...current.preferences.filter((item) => item.key !== preference.key), preference],
      }));
      setLedgerStatus(`${formatMonth(selectedMonth)} monthly forecast inputs saved.`);
    }, 'Could not save these monthly forecast inputs.', 'outlook.save', {
      incomeConfirmed: settings.incomeConfirmed, billsConfirmed: settings.billsConfirmed,
      allowance: settings.allowance ? `${settings.allowance.mode}, ${signOf(settings.allowance.amount)}` : 'none',
    });
  }

  function recordOccurrence(occurrence: OutlookOccurrence, amountText: string, date: string) {
    return runLedgerAction(async () => {
      const amount = parseAmountExpression(amountText);
      const now = new Date().toISOString();
      const saved = await ledgerRepository.createTransaction({
        id: crypto.randomUUID(),
        localDate: date,
        type: occurrence.expectation.type,
        amount,
        categoryId: occurrence.expectation.categoryId,
        tagIds: [],
        note: occurrence.expectation.name,
        occurrenceId: occurrence.id,
        createdAt: now,
        updatedAt: now,
      });
      setLedger((current) => current && ({ ...current, transactions: [...current.transactions, saved] }));
      setPendingRecordUndo(saved);
      const elsewhere = saved.localDate.slice(0, 7) !== selectedMonth ? ` in ${formatMonth(saved.localDate.slice(0, 7))}` : '';
      setLedgerStatus(`Recorded ${occurrence.expectation.name} as ${formatCash(parseCash(amount))}${elsewhere}. Undo is available for 10 seconds.`);
    }, 'Could not record this entry.', 'occurrence.record', { type: occurrence.expectation.type, amount: signOf(amountText), otherMonth: date.slice(0, 7) !== selectedMonth });
  }

  function undoRecord() {
    if (!pendingRecordUndo) return;
    const recorded = pendingRecordUndo;
    void runLedgerAction(async () => {
      await ledgerRepository.deleteTransaction(recorded.id, recorded.revision);
      setLedger((current) => current && ({ ...current, transactions: current.transactions.filter((entry) => entry.id !== recorded.id) }));
      setEditing((current) => current?.id === recorded.id ? undefined : current);
      setPendingRecordUndo(undefined);
      setLedgerStatus(`Recording undone. ${recorded.note ?? 'The item'} is expected again.`);
    }, 'Could not undo this recording.', 'occurrence.record-undo');
  }

  function linkOccurrence(occurrence: OutlookOccurrence, transaction: LedgerTransaction) {
    return runLedgerAction(async () => {
      replaceTransaction(await ledgerRepository.linkTransaction(transaction.id, transaction.revision, occurrence.id));
      setLedgerStatus(`Matched ${occurrence.expectation.name} to ${transactionLabel(transaction, ledger!)} on ${formatDay(transaction.localDate)}.`);
    }, 'Could not match this entry.', 'occurrence.link', { type: transaction.type, revision: transaction.revision });
  }

  function unlinkTransaction(transaction: LedgerTransaction) {
    return runLedgerAction(async () => {
      replaceTransaction(await ledgerRepository.linkTransaction(transaction.id, transaction.revision, undefined));
      if (pendingRecordUndo?.id === transaction.id) setPendingRecordUndo(undefined);
      setLedgerStatus(`Unlinked. The entry stays in the ledger and the expected item counts again.`);
    }, 'Could not unlink this entry.', 'occurrence.unlink', { type: transaction.type, revision: transaction.revision });
  }

  function setOccurrenceSkipped(occurrence: OutlookOccurrence, skipped: boolean) {
    const { expectation } = occurrence;
    return runLedgerAction(async () => {
      const skippedDates = expectation.skippedDates.filter((date) => date !== occurrence.nominalDate);
      replaceExpectation(await ledgerRepository.saveExpectation({
        ...expectation,
        skippedDates: skipped ? [...skippedDates, occurrence.nominalDate].sort() : skippedDates,
      }, 'update'));
      setLedgerStatus(skipped ? `${expectation.name} on ${formatDay(occurrence.effectiveDate)} skipped.` : `${expectation.name} on ${formatDay(occurrence.effectiveDate)} is expected again.`);
    }, 'Could not change this expected item.', 'occurrence.skip', { skipped, revision: expectation.revision });
  }

  function saveExpectation(expectation: LedgerExpectation, mode: 'create' | 'update') {
    return runLedgerAction(async () => {
      const saved = await ledgerRepository.saveExpectation(expectation, mode);
      replaceExpectation(saved);
      setLedgerStatus(`Expected ${saved.type === 'income' ? 'income' : 'bill'} ${saved.name} saved.`);
    }, 'Could not save this expected item.', 'expectation.save', { mode, type: expectation.type, amount: signOf(expectation.amount), recurrence: expectation.recurrence.type, revision: expectation.revision });
  }

  function deleteExpectation(expectation: LedgerExpectation) {
    return runLedgerAction(async (committed) => {
      const { unlinkedEntries } = await ledgerRepository.deleteExpectation(expectation.id, expectation.revision);
      committed();
      // Unlinking bumps entry revisions, so older undo snapshots may be stale.
      setPendingUndo(undefined);
      setPendingSplitUndo(undefined);
      setPendingRecordUndo(undefined);
      const reloaded = await ledgerRepository.load();
      setLedger(reloaded);
      refreshDrafts(reloaded);
      setLedgerStatus(`${expectation.name} deleted${unlinkedEntries ? `; ${unlinkedEntries} recorded ${unlinkedEntries === 1 ? 'entry stays' : 'entries stay'} in the ledger` : ''}.`);
    }, 'Could not delete this expected item.', 'expectation.delete', { type: expectation.type, revision: expectation.revision });
  }

  function openDay(day: string, categoryId?: string) {
    setReviewFilter((current) => ({ ...current, day, categoryId }));
    setLedgerView('ledger');
    requestAnimationFrame(() => entriesHeading.current?.focus());
  }

  async function createTag(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyRef.current || !tagName.trim()) return;
    busyRef.current = true;
    setLedgerBusy(true);
    setTagError('');
    try {
      const tag: LedgerTag = {
        id: crypto.randomUUID(),
        name: tagName.trim(),
        kind: tagKind,
        archived: false,
        ...(tagKind === 'trip' && showTripDates && tagStartDate ? { startDate: tagStartDate } : {}),
        ...(tagKind === 'trip' && showTripDates && tagEndDate ? { endDate: tagEndDate } : {}),
      };
      const created = await ledgerRepository.createTag(tag);
      setLedger((current) => current && ({ ...current, tags: [...current.tags, created] }));
      setTagName('');
      setTagError('');
      setTagStartDate('');
      setTagEndDate('');
      setShowTripDates(false);
      activity.action('tag.create', { kind: created.kind, ...(created.startDate || created.endDate ? { tripDates: true } : {}) });
      setLedgerStatus('Tag created. Select it under Tags to add it to an entry.');
    } catch (cause) {
      activity.failure('tag.create', cause, { kind: tagKind });
      setTagError(cause instanceof Error ? cause.message : 'Could not create this tag.');
    } finally {
      busyRef.current = false;
      setLedgerBusy(false);
    }
  }

  async function confirmNoIncome() {
    if (busyRef.current) return;
    busyRef.current = true;
    setLedgerBusy(true);
    setLedgerError('');
    const preference = { key: `income-confirmed-zero:${selectedMonth}`, value: 'true' };
    try {
      await ledgerRepository.savePreference(preference);
      setLedger((current) => current && ({
        ...current,
        preferences: [...current.preferences.filter((item) => item.key !== preference.key), preference],
      }));
      setZeroIncomeConfirmed(true);
      activity.action('income.confirm-zero');
      setLedgerStatus(`Income confirmed as zero for ${formatMonth(selectedMonth)}.`);
    } catch (cause) {
      activity.failure('income.confirm-zero', cause);
      setLedgerError(cause instanceof Error ? cause.message : 'Could not save this confirmation.');
    } finally {
      busyRef.current = false;
      setLedgerBusy(false);
    }
  }

  async function exportLedger(mode: 'ledger' | 'combined' | 'available') {
    if (!ledger || busyRef.current) return;
    busyRef.current = true;
    setLedgerBusy(true);
    setLedgerError('');
    setLedgerStatus('');
    try {
      const snapshot = await readPersistedSnapshot(databaseName);
      if (mode === 'combined' && !snapshot.plan) {
        throw new Error(snapshot.planUnreadable
          ? 'Saved Savings Plan data could not be read, so it was not exported. Use the ledger-only export instead.'
          : 'There is no saved Savings Plan data to include. Use the ledger-only export instead.');
      }
      const plan = mode === 'ledger' ? undefined : snapshot.plan;
      const text = serializeBackupV2({ ledger: snapshot.ledger, ...(plan ? { plan } : {}) }, new Date().toISOString());
      const result = await exportBackupFile(text, `wealthflow-${today}.json`);
      rememberBackup(plan ? 'combined' : 'ledger', result);
      activity.action('backup.export', { mode, result, plan: Boolean(plan) });
      const scope = mode === 'available' && !plan ? ' Only the ledger was included because no readable saved plan exists.' : '';
      setLedgerStatus((result === 'saved' ? 'Private JSON backup saved.' :
        result === 'cancelled' ? 'Export cancelled. Saved records are unchanged.' : 'Backup download requested. Keep the unencrypted file private.') +
        (result === 'cancelled' ? '' : scope));
    } catch (cause) {
      activity.failure('backup.export', cause, { mode });
      setLedgerError(cause instanceof RangeError ? 'This device could not prepare the backup with the available memory. Saved records are unchanged.'
        : cause instanceof Error ? cause.message : 'Could not export a backup. Saved records are unchanged.');
    } finally {
      busyRef.current = false;
      setLedgerBusy(false);
    }
  }

  async function inspectBackup(read: () => Promise<{ text: string; filename?: string } | null>) {
    if (busyRef.current && !importingBackup.current) return;
    importingBackup.current = true;
    busyRef.current = true;
    const request = ++importRequest.current;
    setLedgerBusy(true);
    setLedgerError('');
    setLedgerStatus('');
    setPendingImport(undefined);
    try {
      const file = await read();
      if (request !== importRequest.current) return;
      if (!file) {
        setLedgerStatus('Import cancelled. Saved records are unchanged.');
        return;
      }
      const { text, filename } = file;
      const document = parseBackupDocument(text);
      const sections = document.backupVersion === 1 ? ['plan'] as const : document.includedSections;
      const revision = await captureBackupRevision([...sections], databaseName);
      if (request !== importRequest.current) return;
      setPendingImport({ document, revision, filename });
      activity.action('backup.inspect', { version: document.backupVersion, sections: sections.join(', ') });
    } catch (cause) {
      if (request !== importRequest.current) return;
      activity.failure('backup.inspect', cause);
      setLedgerError(cause instanceof Error ? cause.message : 'Could not read this backup. Saved records are unchanged.');
    } finally {
      if (request === importRequest.current) {
        importingBackup.current = false;
        busyRef.current = false;
        setLedgerBusy(false);
        setFileInputKey((key) => key + 1);
      }
    }
  }

  async function inspectWebFile(file: File | undefined) {
    if (!file) return;
    await inspectBackup(async () => ({ text: await file.text(), filename: file.name }));
  }

  async function inspectNativeFile() {
    await inspectBackup(async () => {
      const text = await selectNativeBackup();
      return text === null ? null : { text };
    });
  }

  async function exportBeforeRestore() {
    await exportLedger('available').catch((cause: unknown) => {
      setLedgerError(cause instanceof Error ? cause.message : 'Could not export current data before restore.');
    });
  }

  async function confirmRestore() {
    if (!pendingImport || busyRef.current) return;
    let restoredStored = false;
    busyRef.current = true;
    setLedgerBusy(true);
    setLedgerError('');
    setLedgerStatus('');
    try {
      const restored = await restoreParsedBackupDocument(pendingImport.document, {
        plan: planRepository,
        ledger: ledgerRepository,
      }, pendingImport.revision, databaseName);
      restoredStored = true;
      activity.action('backup.restore', { version: restored.backupVersion, sections: restored.backupVersion === 1 ? 'plan' : restored.includedSections.join(', ') });
      if (restored.backupVersion === 2 && restored.includedSections.includes('ledger')) {
        setLedger(await ledgerRepository.load());
        setLedgerEpoch((epoch) => epoch + 1);
        clearEntry();
        setSplitting(undefined);
        setPendingSplitUndo(undefined);
        setPendingRecordUndo(undefined);
        setReviewFilter(emptyReviewFilter);
        setEntryCategory('');
        setEntryType('expense');
        setEntryDate(today);
        setTagName('');
        setTagStartDate('');
        setTagEndDate('');
        setShowTripDates(false);
      }
      if (restored.backupVersion === 1 || restored.includedSections.includes('plan')) setPlanEpoch((epoch) => epoch + 1);
      restoreLedgerImportFocus.current = true;
      setPendingImport(undefined);
      setLedgerStatus('Backup restored after explicit confirmation. No records were merged.');
    } catch (cause) {
      activity.failure('backup.restore', cause, restoredStored ? { stage: 'refresh after the restore was saved' } : undefined);
      setLedgerError(cause instanceof Error ? cause.message : 'Could not restore the backup. Existing records were not replaced.');
    } finally {
      busyRef.current = false;
      setLedgerBusy(false);
    }
  }

  const filteredCategories = ledger?.categories.filter((category) => category.kind === (entryType === 'income' ? 'income' : 'expense') &&
    (!category.archived || (editing && category.id === editing.categoryId))) ?? [];
  const quickCategories = ledger && entryType !== 'transfer'
    ? frequentCategories(ledger, entryType === 'income' ? 'income' : 'expense').filter((category) => filteredCategories.includes(category))
    : [];
  const filterParts = ledger ? [
    reviewFilter.day && formatDay(reviewFilter.day),
    reviewFilter.categoryId && ledger.categories.find((category) => category.id === reviewFilter.categoryId)?.name,
    reviewFilter.tagIds.length > 0 && `tagged ${reviewFilter.tagIds.map((id) => ledger.tags.find((tag) => tag.id === id)?.name).join(reviewFilter.tagMode === 'all' ? ' and ' : ' or ')}`,
    reviewFilter.excludeTagIds.length > 0 && `without ${reviewFilter.excludeTagIds.map((id) => ledger.tags.find((tag) => tag.id === id)?.name).join(', ')}`,
  ].filter(Boolean) : [];
  const yearMode = ledgerView === 'year';
  const viewLabels = { ledger: 'Ledger', calendar: 'Calendar', outlook: 'Monthly Forecast', year: 'Yearly Review' } as const;
  const expectedName = (transaction: LedgerTransaction) => {
    if (!transaction.occurrenceId || !ledger?.expectations) return undefined;
    const link = parseOccurrenceLink(transaction.occurrenceId);
    return link && ledger.expectations.find((expectation) => expectation.id === link.expectationId)?.name;
  };
  const tagCreator = <details className="tag-creator">
    <summary>Create a tag</summary>
    <form className="tag-form" onSubmit={(event) => void createTag(event)}>
      <label htmlFor="tag-name">Tag name
        <input id="tag-name" maxLength={80} required value={tagName} disabled={ledgerBusy}
          onChange={(event) => setTagName(event.target.value)} />
      </label>
      <label htmlFor="tag-kind">Kind
        <select id="tag-kind" value={tagKind} disabled={ledgerBusy} aria-describedby="tag-kind-help" onChange={(event) => {
          const next = event.target.value === 'trip' ? 'trip' : 'general';
          setTagKind(next);
          if (next === 'general') { setShowTripDates(false); setTagStartDate(''); setTagEndDate(''); }
        }}>
          <option value="general">General</option><option value="trip">Trip</option>
        </select>
      </label>
      <p className="field-help tag-kind-help" id="tag-kind-help">Tags add context across categories, such as a project or vehicle. Choose Trip to group travel spending; a trip can also record when you traveled.</p>
      {tagKind === 'trip' && <fieldset className="trip-date-options">
        <legend className="visually-hidden">Trip dates</legend>
        <label className="check-label"><input type="checkbox" checked={showTripDates} disabled={ledgerBusy}
          aria-describedby="trip-date-help" onChange={(event) => {
            setShowTripDates(event.target.checked);
            if (!event.target.checked) { setTagStartDate(''); setTagEndDate(''); }
          }} /> Add trip dates (optional)</label>
        <p className="field-help" id="trip-date-help">Dates are a reminder of when you traveled. They do not limit which entries you can tag: a flight booked before the trip can still use this tag.</p>
        {showTripDates && <div className="trip-date-fields">
          <label htmlFor="tag-start">Start date<input id="tag-start" type="date" disabled={ledgerBusy} value={tagStartDate} aria-describedby="trip-date-help" onChange={(event) => setTagStartDate(event.target.value)} /></label>
          <label htmlFor="tag-end">End date<input id="tag-end" type="date" disabled={ledgerBusy} value={tagEndDate} min={tagStartDate || undefined} aria-describedby="trip-date-help" onChange={(event) => setTagEndDate(event.target.value)} /></label>
        </div>}
      </fieldset>}
      {tagError && <p className="error tag-error" role="alert">{tagError}</p>}
      <button type="submit" disabled={ledgerBusy || !tagName.trim()}>Create tag</button>
    </form>
  </details>;
  const workspaceContent = bookkeepingOpened && (
      <section className="bookkeeping" hidden={page !== 'workspace' || workspace !== 'bookkeeping'} aria-labelledby="bookkeeping-title">
        <div className="ledger-heading">
          <div>
            <h1 id="bookkeeping-title">Bookkeeping</h1>
            <p>Record purchases and income manually; no accounts or bank connection required. Data stays in {isTauri() ? 'this app' : 'this browser profile'} and can be lost if its data is cleared. Keep a protected backup.</p>
          </div>
        </div>
        <div className="ledger-toolbar">
          {yearMode ? <div className="month-navigation" role="group" aria-label="Ledger year">
            <button type="button" className="secondary" aria-label="Previous year" onClick={() => setSelectedMonth((month) => shiftMonth(month, -12))}>‹</button>
            <strong className="year-label">{selectedMonth.slice(0, 4)}</strong>
            <button type="button" className="secondary" aria-label="Next year" onClick={() => setSelectedMonth((month) => shiftMonth(month, 12))}>›</button>
          </div> : <div className="month-navigation" role="group" aria-label="Ledger month">
            <button type="button" className="secondary" aria-label="Previous month" onClick={() => setSelectedMonth((month) => shiftMonth(month, -1))}>‹</button>
            <label htmlFor="ledger-month" className="visually-hidden">Month</label>
            <input id="ledger-month" type="month" value={selectedMonth} onChange={(event) => {
              if (/^\d{4}-(0[1-9]|1[0-2])$/.test(event.target.value)) setSelectedMonth(event.target.value);
            }} />
            <button type="button" className="secondary" aria-label="Next month" onClick={() => setSelectedMonth((month) => shiftMonth(month, 1))}>›</button>
          </div>}
          <div className="view-switch" role="group" aria-label="Bookkeeping view">
            {(['ledger', 'calendar', 'outlook', 'year'] as const).map((view) => <button key={view} type="button" aria-pressed={ledgerView === view}
              onClick={() => { if (view !== ledgerView) { setLedgerView(view); setLedgerStatus(''); dismissEntryError(); activity.action('navigate.ledger-view', { to: view }); } }}>{viewLabels[view]}</button>)}
          </div>
        </div>
        {totals && ledger && !yearMode && <dl className={`ledger-totals${outlook?.complete ? ' with-projection' : ''}`} aria-label={`${formatMonth(selectedMonth)} recorded totals`}>
          <div><dt>Recorded income</dt><dd>{formatCash(totals.incomeCents)}</dd></div>
          <div><dt>Net expenses</dt><dd>{formatSigned(totals.netExpenseCents)}</dd></div>
          <div className={totals.recordedNetCents < 0 ? 'negative' : undefined}><dt>Recorded net</dt><dd>{formatSigned(totals.recordedNetCents)}</dd></div>
          {outlook?.complete && <div className={`projected-total${outlook.projectedNetCents < 0 ? ' negative' : ''}`}><dt>Projected month</dt><dd>{formatSigned(outlook.projectedNetCents)}</dd></div>}
        </dl>}
        {needsIncomeConfirmation && !yearMode && <div className="ledger-notice">
          <p>Income unconfirmed for {formatMonth(selectedMonth)}. Recorded outflows are not an estimate of safe spending.</p>
          <button type="button" className="secondary" disabled={ledgerBusy} onClick={() => void confirmNoIncome()}>Confirm zero income this month</button>
        </div>}
        {zeroIncomeConfirmed && monthTransactions.length > 0 && !incomeRecorded && !yearMode && <p className="field-help">Income confirmed as zero for this month.</p>}
        {ledgerStatus && <p role="status" className="ledger-status">{ledgerStatus}</p>}
        {(ledgerError || totalsResult.error) && <p role="alert" className="error">{ledgerError || totalsResult.error}</p>}
        {ledgerLoading ? <p role="status">Opening your local ledger…</p> : ledgerError && !ledger ? <section className="ledger-recovery">
          <h2>Ledger unavailable</h2>
          <p>Do not enter replacement data while saved records cannot be read. Use Backup &amp; settings to inspect a backup, or close other tabs and retry.</p>
        </section> : ledger && <>
          {ledgerView === 'year' && <LedgerYear ledger={ledger} year={selectedMonth.slice(0, 4)} today={today} onOpenMonth={(month) => {
            setSelectedMonth(month);
            setReviewFilter((current) => ({ ...current, day: undefined }));
            setLedgerView('ledger');
            requestAnimationFrame(() => entriesHeading.current?.focus());
          }} />}
          {outlookOpened && <div hidden={ledgerView !== 'outlook'}>
            {pendingRecordUndo && <p className="ledger-status">Entry recorded. <button type="button" className="text-button" disabled={ledgerBusy}
              onClick={undoRecord}>Undo</button></p>}
            <LedgerOutlook key={ledgerEpoch} ledger={ledger} month={selectedMonth} today={today} busy={ledgerBusy}
              onDraftChange={setOutlookHasDrafts}
              onSaveSettings={saveOutlookSettings} onRecord={recordOccurrence} onLink={linkOccurrence} onUnlink={unlinkTransaction}
              onSetSkipped={setOccurrenceSkipped} onSaveExpectation={saveExpectation} onDeleteExpectation={deleteExpectation} />
          </div>}
          {ledgerView !== 'year' && ledgerView !== 'outlook' && <div className={`ledger-layout${ledgerView === 'ledger' ? ' ledger-layout-capture' : ''}`}>
            <div className="ledger-main">
            {ledgerView === 'calendar' ? <LedgerCalendar ledger={ledger} month={selectedMonth}
              tagFilter={{ tagIds: reviewFilter.tagIds, tagMode: reviewFilter.tagMode, excludeTagIds: reviewFilter.excludeTagIds }}
              onOpenDay={openDay} /> : <>
            {splitting ? <SplitEditor key={splitting.id} ledger={ledger} original={splitting} parts={splitParts} busy={ledgerBusy} onPartsChange={setSplitParts}
              onCancel={() => { setSplitting(undefined); requestAnimationFrame(() => entriesHeading.current?.focus()); }}
              onSave={(parts, amounts) => saveSplit(splitting, parts, amounts)} /> :
            <section className="ledger-capture" aria-labelledby="capture-title">
              <h2 id="capture-title">{editing ? 'Edit entry' : 'New entry'}</h2>
              {tripTag && !editing && tripAppliesTo(activeTrip, entryDate) && entryType !== 'transfer' && <p className="trip-banner">
                Trip mode: {tripTagApplies ? `this entry will be tagged ${tripTag.name}.` : `${tripTag.name} is unticked for this entry.`}
              </p>}
              <form className="ledger-form" onSubmit={(event) => void saveEntry(event)}>
                <label htmlFor="entry-amount">Amount (USD)
                  <input id="entry-amount" ref={amountInput} inputMode="decimal" autoComplete="off" required
                    value={entryAmount} onChange={(event) => { setEntryAmount(event.target.value); markLedgerDraft(); }}
                    aria-describedby="entry-amount-help entry-amount-total" disabled={ledgerBusy} />
                  <span id="entry-amount-total" className="amount-total" aria-live="polite">{amountTotal ? `Total ${formatCash(parseCash(amountTotal))}` : ''}</span>
                </label>
                <label htmlFor="entry-type">Type
                  <select id="entry-type" value={entryType} disabled={ledgerBusy} onChange={(event) => {
                    setEntryType(event.target.value as typeof entryType);
                    setEntryCategory('');
                    markLedgerDraft();
                  }}>
                    <option value="expense">Expense</option>
                    <option value="income">Income</option>
                    <option value="refund">Refund</option>
                    <option value="transfer">Transfer</option>
                  </select>
                </label>
                {entryType === 'income' && !editing && <label className="check-label income-batch">
                  <input type="checkbox" checked={incomeBatch} disabled={ledgerBusy}
                    onChange={(event) => setIncomeBatch(event.target.checked)} />
                  Keep income selected for batch entry
                </label>}
                {entryType !== 'transfer' && <label htmlFor="entry-category">Category
                  <select id="entry-category" required value={entryCategory} disabled={ledgerBusy}
                    onChange={(event) => { setEntryCategory(event.target.value); markLedgerDraft(); }}>
                    {filteredCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                  </select>
                </label>}
                <label htmlFor="entry-date">Date
                  <input id="entry-date" type="date" required value={entryDate} disabled={ledgerBusy}
                    onChange={(event) => { setEntryDate(event.target.value); markLedgerDraft(); }} />
                </label>
                <div className="date-shortcuts" role="group" aria-label="Entry date">
                  {([['Today', today], ['Yesterday', addDays(today, -1)]] as const).map(([label, date]) => <button key={label} type="button" className="chip"
                    disabled={ledgerBusy} aria-pressed={entryDate === date} onClick={() => { setEntryDate(date); markLedgerDraft(); }}>{label}</button>)}
                  {entryDate !== today && <span className="date-cue">Not today: {formatDay(entryDate)}</span>}
                </div>
                {quickCategories.length > 1 && <div className="quick-categories" role="group" aria-label="Frequent categories">
                  {quickCategories.map((category) => <button key={category.id} type="button" className="chip" disabled={ledgerBusy}
                    aria-pressed={entryCategory === category.id} onClick={() => { setEntryCategory(category.id); markLedgerDraft(); }}>{category.name}</button>)}
                </div>}
                <label htmlFor="entry-note">Description (optional)
                  <input id="entry-note" maxLength={200} value={entryNote} disabled={ledgerBusy}
                    onChange={(event) => { setEntryNote(event.target.value); markLedgerDraft(); }} />
                </label>
                {entryType !== 'transfer' && ledger.tags.filter((tag) => !tag.archived || entryTags.includes(tag.id)).length > 0 && <fieldset className="ledger-tags">
                  <legend>Tags (optional)</legend>
                  {ledger.tags.filter((tag) => !tag.archived || entryTags.includes(tag.id)).map((tag) => <label key={tag.id} className="check-label">
                    <input type="checkbox" checked={effectiveTags.includes(tag.id)} disabled={ledgerBusy}
                      onChange={(event) => {
                        if (tripTag?.id === tag.id && !editing) setTripOptOut(!event.target.checked);
                        setEntryTags((current) => event.target.checked
                          ? [...current, tag.id] : current.filter((id) => id !== tag.id));
                        markLedgerDraft();
                      }} />
                    <span>{tag.name}</span>
                  </label>)}
                </fieldset>}
                <details className="entry-help"><summary>Entry help</summary>
                  <p className="field-help" id="entry-amount-help">Enter a positive amount, or add several with +, for example 12.50+8.75. Cents are recorded exactly. Transfers do not change spending totals. A combined daily total cannot later show a trip portion unless you split it.</p>
                </details>
                <div className="actions">
                  <button type="submit" disabled={ledgerBusy || !entryAmount || (entryType !== 'transfer' && !entryCategory)}>
                    {ledgerBusy ? 'Saving…' : editing ? 'Save changes' : 'Save entry'}
                  </button>
                  {editing ? <button type="button" className="secondary" disabled={ledgerBusy} onClick={clearEntry}>Cancel edit</button> :
                    ledgerHasDraft && <button type="button" className="secondary" disabled={ledgerBusy} onClick={() => {
                      clearEntry();
                      setEntryDate(today);
                      amountInput.current?.focus();
                    }}>Clear draft</button>}
                </div>
              </form>
            </section>}
            <section className="ledger-entries" aria-labelledby="entries-title">
              <h2 id="entries-title" ref={entriesHeading} tabIndex={-1}>{reviewFilter.day ? `${formatDay(reviewFilter.day)} entries` : `${formatMonth(selectedMonth)} entries`}</h2>
              {filterActive && <div className="filter-summary" role="status">
                <p>Showing {visibleTransactions.length} of {monthTransactions.length} entries · {filterParts.join(' · ')}.
                  {' '}Filtered net expenses <strong>{formatSigned(visibleSummary.netExpenseCents)}</strong>
                  {visibleSummary.incomeCents > 0 && <>, income <strong>{formatCash(visibleSummary.incomeCents)}</strong></>}. Month totals above are unchanged.</p>
                <button type="button" className="text-button" onClick={() => setReviewFilter(emptyReviewFilter)}>Clear filters</button>
              </div>}
              {savedMonthLink && <p className="ledger-status">Saved to another month. <button type="button" className="text-button"
                onClick={() => { setSelectedMonth(savedMonthLink); setSavedMonthLink(''); }}>View {formatMonth(savedMonthLink)}</button></p>}
              {pendingUndo && <p className="ledger-status">Entry deleted. <button type="button" className="text-button" disabled={ledgerBusy}
                onClick={() => void undoDelete()}>Undo</button></p>}
              {pendingSplitUndo && <p className="ledger-status">Entry split. <button type="button" className="text-button" disabled={ledgerBusy}
                onClick={undoSplit}>Undo split</button></p>}
              {visibleTransactions.length === 0 ? <p className="empty-state">{filterActive ? 'No entries match these filters.' : 'No records for this month.'}</p> : <ul className="ledger-list" aria-labelledby="entries-title">
                {visibleTransactions.map((transaction) => {
                  const label = transactionLabel(transaction, ledger);
                  const category = ledger.categories.find((item) => item.id === transaction.categoryId);
                  const tags = transaction.tagIds.map((id) => ledger.tags.find((tag) => tag.id === id)?.name).filter(Boolean);
                  return <li className="ledger-row" key={transaction.id}>
                    <time dateTime={transaction.localDate}>{transaction.localDate.slice(5)}</time>
                    <div className="ledger-description">
                      <strong>{label}</strong>
                      <span>{category?.name ?? (transaction.type === 'transfer' ? 'Transfer' : '')}{tags.length ? ` · ${tags.join(', ')}` : ''}{transaction.splitGroupId ? ' · Split' : ''}{expectedName(transaction) ? ` · Expected: ${expectedName(transaction)}` : ''}</span>
                    </div>
                    <strong className={`ledger-amount${transaction.type === 'income' || transaction.type === 'refund' ? ' positive' : ''}`}>
                      {signFor(transaction)}{formatCash(parseCash(transaction.amount))}
                    </strong>
                    <div className="row-actions">
                      <button type="button" className="secondary" disabled={ledgerBusy} aria-label={`Edit ${label}`}
                        onClick={() => { setSplitting(undefined); editEntry(transaction); }}>Edit</button>
                      <button type="button" className="secondary" disabled={ledgerBusy} aria-label={`Repeat ${label}`}
                        onClick={() => repeatEntry(transaction)}>Repeat</button>
                      {transaction.type !== 'transfer' && <button type="button" className="secondary" disabled={ledgerBusy} aria-label={`Split ${label}`}
                        onClick={() => {
                          if (expectedName(transaction)) {
                            setLedgerError('');
                            setLedgerStatus(`${label} replaces expected ${expectedName(transaction)}. Unlink it in Monthly Forecast before splitting it.`);
                            return;
                          }
                          clearEntry(); setSplitParts(initialSplitParts(transaction)); setSplitting(transaction);
                        }}>Split</button>}
                      <button type="button" className="secondary" disabled={ledgerBusy} aria-label={`Delete ${label}`}
                        onClick={() => void deleteEntry(transaction)}>Delete</button>
                    </div>
                  </li>;
                })}
              </ul>}
            </section>
            </>}
            </div>
            <LedgerReviewPanel key={ledgerEpoch} ledger={ledger} month={selectedMonth} today={today} filter={reviewFilter} busy={ledgerBusy}
              activeTrip={activeTrip} onFilterChange={setReviewFilter} onStartTrip={setActiveTrip} onEndTrip={() => setActiveTrip(undefined)}
              tagCreator={tagCreator} onDraftChange={setTripHasDrafts} />
          </div>}
          {ledgerView !== 'outlook' && ledgerView !== 'year' && <p className="field-help">Recorded net is income minus expenses after refunds. It is not a bank balance or a prediction.</p>}
        </>}
      </section>
  );

  const importedDocument = pendingImport?.document;
  const importSummary = importedDocument?.backupVersion === 1
    ? `Plan only · ${importedDocument.plan.accounts.length} accounts · ${importedDocument.plan.incomeSchedules.length + importedDocument.plan.transferSchedules.length + importedDocument.plan.purchaseSchedules.length} schedules`
    : importedDocument?.backupVersion === 2
      ? importedDocument.includedSections.map((section) => section === 'ledger'
        ? `Ledger · ${importedDocument.ledger?.transactions.length ?? 0} transactions, ${importedDocument.ledger?.categories.length ?? 0} categories, ${importedDocument.ledger?.tags.length ?? 0} tags, ${importedDocument.ledger?.expectations?.length ?? 0} expected items`
        : `Savings Plan · ${importedDocument.plan?.accounts.length ?? 0} accounts, ${importedDocument.plan?.incomeSchedules.length ?? 0} income schedules`).join(' · ')
      : '';
  const emptyLedgerReplacement = pendingImport?.document.backupVersion === 2 &&
    pendingImport.document.ledger !== undefined && pendingImport.document.ledger.transactions.length === 0;

  return <ActivityLogContext.Provider value={activity}>
    <a className="skip-link" href="#app-main">Skip to content</a>
    <header className="site-header app-shell-header">
      <div className="brand">
        <a className="wordmark" href="/" aria-label="Wealthflow home" title="Back to the Wealthflow website">wealthflow<span aria-hidden="true">.</span></a>
        <button type="button" className="help-button" ref={helpButton} aria-label="Help about Wealthflow" title="Help about Wealthflow"
          aria-current={helpOpen ? 'page' : undefined} onClick={() => {
            if (helpOpen) {
              restoreHelpFocus.current = true;
              setPage(helpReturnPage);
            } else {
              helpScroll.current = window.scrollY;
              setHelpReturnPage(page === 'activity' ? 'activity' : settingsOpen ? 'settings' : 'workspace');
              activity.action('navigate.page', { to: 'help' });
              setPage('help');
            }
          }}>?</button>
      </div>
      <nav className="app-workspaces" aria-label="Workspaces">
        <button type="button" aria-current={page === 'workspace' && workspace === 'bookkeeping' ? 'page' : undefined} onClick={() => {
          if (page === 'workspace' && workspace === 'bookkeeping' && ledgerView !== 'ledger') {
            setLedgerView('ledger');
            activity.action('navigate.ledger-view', { to: 'ledger' });
            requestAnimationFrame(() => amountInput.current?.focus());
            return;
          }
          rememberWorkspace('bookkeeping');
        }}>Bookkeeping</button>
        <button type="button" aria-current={page === 'workspace' && workspace === 'planning' ? 'page' : undefined} onClick={() => rememberWorkspace('planning')}>Savings Plan</button>
        <button type="button" aria-current={page === 'workspace' && workspace === 'flow' ? 'page' : undefined} onClick={() => rememberWorkspace('flow')}>Wealth Flow</button>
      </nav>
      <div className="actions">
        <button type="button" className="text-button" ref={settingsButton} aria-current={settingsOpen || page === 'activity' ? 'page' : undefined}
          disabled={workspace === 'planning' && !planningReady && !settingsOpen} onClick={() => {
          if (settingsOpen || flowWriting.current) return;
          if (!helpOpen) settingsScroll.current = window.scrollY;
          setLedgerStatus('');
          dismissEntryError();
          if (page !== 'activity') setSettingsScope(workspace === 'planning' ? 'planning' : 'bookkeeping');
          activity.action('navigate.page', { to: 'settings' });
          setPage('settings');
        }}>Backup &amp; settings</button>
      </div>
      <div className="header-update-container" ref={setUpdateHeader} />
    </header>
    <main id="app-main" tabIndex={-1} aria-busy={ledgerLoading || ledgerBusy}>
      <ErrorBoundary resetKey={`${page}:${workspace}`} onError={(error) => activity.failure('app.crash', error, { page, workspace })}>
      {workspaceContent}
      {flowOpened && <FlowWorkspace ledger={ledger} ledgerLoading={ledgerLoading} ledgerError={ledgerError} month={selectedMonth} today={today}
        visible={page === 'workspace' && workspace === 'flow'} planRepository={flowPlanRepository} planEpoch={planEpoch} planHasDrafts={planHasDrafts}
        onMonthChange={setSelectedMonth} onPlanChanged={() => setPlanEpoch((epoch) => epoch + 1)} onOpenLedger={openLedgerFromFlow}
        onOpenPlanning={() => rememberWorkspace('planning')} onBusyChange={(busy) => { flowWriting.current = busy; setFlowBusy(busy); }}
        onDraftChange={setFlowHasDrafts} />}
      {page === 'activity' && <ActivityLogPage onReturn={() => {
        restoreActivityFocus.current = true;
        setPage('settings');
      }} />}
      {helpOpen && <Help returnLabel={helpReturnPage === 'settings' ? 'Back to Backup & settings' : helpReturnPage === 'activity' ? 'Back to Activity log' : 'Back to your workspace'} onReturn={() => {
        restoreHelpFocus.current = true;
        setPage(helpReturnPage);
      }} />}
      <div className="settings-page" hidden={!settingsOpen}>
        <button type="button" className="text-button settings-return" onClick={() => {
          restoreSettingsFocus.current = true;
          setLedgerStatus('');
          setPage('workspace');
        }}>Back to {workspace === 'planning' ? 'Savings Plan' : workspace === 'flow' ? 'Wealth Flow' : 'Bookkeeping'}</button>
        <h1 ref={settingsHeading} tabIndex={-1}>Backup &amp; settings</h1>
        {backupHistoryError ? <p className="error" role="status">{backupHistoryError}</p> : <div className="field-help">
          <p>{backupHistory.saved ? `Last confirmed file save: ${new Date(backupHistory.saved.at).toLocaleString()} (${backupHistory.saved.scope}).` : 'No confirmed file save recorded on this device.'}</p>
          <p>{backupHistory.download ? `Last browser download requested: ${new Date(backupHistory.download.at).toLocaleString()} (${backupHistory.download.scope}).` : 'No browser download recorded on this device.'} Browsers cannot confirm a download was saved; check your downloads and verify the backup can be restored.</p>
        </div>}
        <label className="settings-scope">Settings section
          <select value={settingsScope} onChange={(event) => {
            const next = event.target.value === 'planning' ? 'planning' : 'bookkeeping';
            setSettingsScope(next);
            if (next === 'planning') setPlanningOpened(true);
          }}>
            <option value="bookkeeping">Ledger &amp; combined backups</option>
            <option value="planning">Savings Plan settings &amp; backups</option>
          </select>
        </label>
      </div>
      {planningOpened && <div key={planEpoch} className={settingsOpen ? 'settings-page' : 'planning-workspace'}>
        <PlanningWorkspace repository={planRepository} today={today}
          onBackup={rememberBackup}
          view={settingsOpen && settingsScope === 'planning' ? 'settings' :
            page === 'workspace' && workspace === 'planning' ? 'workspace' : 'hidden'}
          onUnsavedWorkChange={setPlanHasDrafts} onReadyChange={setPlanningReady} onBusyChange={setPlanBusy} />
      </div>}
      {settingsOpen && settingsScope === 'bookkeeping' && <section className="settings-page" aria-labelledby="ledger-backup-title">
        <h2 id="ledger-backup-title">Ledger &amp; combined backups</h2>
        {ledgerError && <p role="alert" className="error">{ledgerError}</p>}
        {ledgerStatus && <p role="status" className="ledger-status">{ledgerStatus}</p>}
        <div className="actions">
          <button type="button" disabled={!ledger || ledgerBusy}           onClick={() => void exportLedger('ledger')}>Export ledger JSON</button>
                    <button type="button" className="secondary" disabled={!ledger || ledgerBusy} onClick={() => void exportLedger('combined')}>Export combined JSON</button>
        </div>
        <p className="field-help">Backups are plain, unencrypted JSON and may contain private household records. Keep a separate protected copy.</p>
        <p className="field-help">Large backups may require substantial device memory and free storage. Verify a backup by restoring it in a separate profile.</p>
        {isTauri() ? <button type="button" ref={ledgerImportButton} className="secondary" disabled={ledgerBusy} onClick={() => void inspectNativeFile()}>Import ledger, combined or plan JSON</button> : <>
          <label htmlFor={`ledger-backup-file-${fileInputKey}`}>Import ledger, combined or plan JSON</label>
          <input key={fileInputKey} ref={ledgerFileInput} id={`ledger-backup-file-${fileInputKey}`} type="file" accept=".json,application/json"
            disabled={ledgerBusy} onChange={(event) => void inspectWebFile(event.target.files?.[0])} />
        </>}
        <p className="field-help">Version 1 plan-only backups remain readable. Version 2 backups explicitly show which sections they replace.</p>
        {pendingImport && <section className="confirmation" aria-labelledby="ledger-restore-title">
          <h3 id="ledger-restore-title" ref={restoreHeading} tabIndex={-1}>Review backup replacement</h3>
          {pendingImport.filename && <p>Selected file: {pendingImport.filename}</p>}
          <p>{importSummary}</p>
          <p>This replaces the saved data and drafts in the listed sections only. Other sections are left untouched; no records are merged.</p>
          {emptyLedgerReplacement && <p className="error">This backup contains an empty ledger section and will delete all current ledger records.</p>}
          <div className="actions">
            <button type="button" disabled={ledgerBusy} onClick={() => void exportBeforeRestore()}>Export current data first</button>
            <button type="button" disabled={ledgerBusy} onClick={() => void confirmRestore()}>Replace listed data</button>
            <button type="button" className="secondary" disabled={ledgerBusy} onClick={() => {
              restoreLedgerImportFocus.current = true;
              setPendingImport(undefined);
            }}>Cancel import</button>
          </div>
        </section>}
      </section>}
      <div className="settings-page" hidden={!settingsOpen}>
        <OfflineSupport busy={ledgerLoading || ledgerBusy || planBusy || flowBusy} hasUnsavedWork={hasUnsavedWork} headerTarget={updateHeader} />
        <ActivityLogSettings buttonRef={activityButton} onView={() => {
          activity.action('navigate.page', { to: 'activity' });
          setPage('activity');
        }} />
        <details className="privacy-note"><summary>Privacy and recovery</summary>
          <p>{isTauri()
            ? 'Your records stay in this app’s local storage on this device. Anyone using your device account may see them. Export a backup before uninstalling, clearing app data or moving devices. Browser and app installations do not share data.'
            : 'Your records stay in this browser profile. Anyone using the profile may see them. Export a backup before clearing site data, moving devices or changing browsers. Local storage does not isolate shared browser profiles.'}</p>
        </details>
      </div>
      {ledger && managementOpened && <div className="settings-page" hidden={!settingsOpen || settingsScope !== 'bookkeeping'}>
        <LedgerManagement key={ledgerEpoch} ledger={ledger} busy={ledgerBusy} onSaveCategory={saveCategory} onSaveTag={saveTag} onDeleteTag={deleteTag} onDraftChange={setManagementHasDrafts} />
      </div>}
      </ErrorBoundary>
    </main>
    {(workspace !== 'planning' ? !ledgerLoading : planningReady) && <footer>
      <span>Stored on this device · Manual records and projections are not financial advice</span>
      <a href="/">Back to website</a>
    </footer>}
  </ActivityLogContext.Provider>;
}
