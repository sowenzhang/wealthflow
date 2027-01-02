import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { isTauri } from '@tauri-apps/api/core';

type InstallPrompt = Event & {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};
const UPDATE_INTERVAL = 6 * 60 * 60 * 1000;
const LAST_UPDATE_CHECK = 'wealthflow.last-update-check';
function parseCheckTime(value: string): number {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp) || timestamp > Date.now()) throw new Error('Invalid update check time');
  return timestamp;
}
function isInstallPrompt(event: Event): event is InstallPrompt {
  return 'prompt' in event && typeof event.prompt === 'function' &&
    'userChoice' in event && event.userChoice instanceof Promise;
}

function activate(worker: ServiceWorker): Promise<void> {
  return new Promise((resolve, reject) => {
    const finish = () => {
      worker.removeEventListener('statechange', changed);
      window.clearTimeout(timeout);
    };
    const changed = () => {
      if (worker.state === 'activated') { finish(); resolve(); }
      else if (worker.state === 'redundant') { finish(); reject(new Error('The app update could not be activated.')); }
    };
    const timeout = window.setTimeout(() => { finish(); reject(new Error('The app update did not finish. Keep this tab open and retry.')); }, 15000);
    worker.addEventListener('statechange', changed);
    if (worker.state === 'activated') { finish(); resolve(); }
    else worker.postMessage({ type: 'SKIP_WAITING' });
  });
}

export function OfflineSupport(props: { busy: boolean; hasUnsavedWork: boolean; enabled?: boolean; headerTarget?: HTMLElement | null }) {
  if (isTauri()) return <section className="offline-support" aria-labelledby="offline-title">
    <h2 id="offline-title" tabIndex={-1}>Offline & installation</h2>
    <p className="offline-state">{import.meta.env.DEV
      ? 'Native development session. The Vite server must stay running; install a packaged build for offline use.'
      : 'Installed Wealthflow app. App assets are bundled for offline use.'}</p>
    <p className="field-help">Your records and plan stay in this app's local storage. Packaged builds need no browser installation or online visit.
      Install updates through your original download source or store; save work and export a backup first.
      Uninstalling, clearing app data, or losing the device can remove your saved data. Browser and native installations do not share data; use a JSON backup to move it.</p>
  </section>;
  return <WebOfflineSupport {...props} />;
}

function WebOfflineSupport({ busy, hasUnsavedWork, headerTarget, enabled = import.meta.env.PROD }: {
  busy: boolean; hasUnsavedWork: boolean; enabled?: boolean; headerTarget?: HTMLElement | null;
}) {
  const [status, setStatus] = useState<'development' | 'preparing' | 'unsupported' | 'ready' | 'error'>(enabled ? 'preparing' : 'development');
  const [online, setOnline] = useState(navigator.onLine);
  const [registration, setRegistration] = useState<ServiceWorkerRegistration>();
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<InstallPrompt>();
  const [installed, setInstalled] = useState(() => window.matchMedia?.('(display-mode: standalone)').matches ??
    ('standalone' in navigator && navigator.standalone === true));
  const [working, setWorking] = useState(false);
  const [checking, setChecking] = useState(false);
  const [lastCheck, setLastCheck] = useState<number>();
  const [historyError, setHistoryError] = useState('');
  const [checkError, setCheckError] = useState('');
  const [checkMessage, setCheckMessage] = useState('');
  const [storageStatus, setStorageStatus] = useState<'checking' | 'persistent' | 'best-effort' | 'unavailable' | 'error'>('checking');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const returnTo = useRef<HTMLButtonElement>(null);
  const safety = useRef({ busy, hasUnsavedWork });
  const readyUpdate = useRef(false);
  const storageRequest = useRef(0);
  const lastAttempt = useRef<number | undefined>(undefined);
  const checkingRef = useRef(false);
  const scheduleCheck = useRef<() => void>(() => {});

  useLayoutEffect(() => { safety.current = { busy, hasUnsavedWork }; }, [busy, hasUnsavedWork]);
  useLayoutEffect(() => { readyUpdate.current = updateAvailable; }, [updateAvailable]);
  useEffect(() => { if (confirming) heading.current?.focus(); }, [confirming]);
  useEffect(() => { if (updateAvailable) setCheckMessage(''); }, [updateAvailable]);
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(LAST_UPDATE_CHECK);
      if (saved !== null) {
        const timestamp = parseCheckTime(saved);
        setLastCheck(timestamp);
        lastAttempt.current = timestamp;
      }
    } catch { setHistoryError('Update-check history is unavailable in this browser.'); }
    const historyChanged = (event: StorageEvent) => {
      if (event.key !== LAST_UPDATE_CHECK && event.key !== null) return;
      try {
        const timestamp = event.newValue === null ? undefined : parseCheckTime(event.newValue);
        setLastCheck(timestamp);
        if (timestamp !== undefined) lastAttempt.current = Math.max(lastAttempt.current ?? 0, timestamp);
        setHistoryError('');
        scheduleCheck.current();
      } catch { setHistoryError('Update-check history is unavailable in this browser.'); }
    };
    window.addEventListener('storage', historyChanged);
    let cancelled = false;
    const request = ++storageRequest.current;
    if (!navigator.storage?.persisted) setStorageStatus('unavailable');
    else void navigator.storage.persisted().then(
      (persistent) => { if (!cancelled && storageRequest.current === request) setStorageStatus(persistent ? 'persistent' : 'best-effort'); },
      () => { if (!cancelled && storageRequest.current === request) setStorageStatus('error'); },
    );
    return () => { cancelled = true; window.removeEventListener('storage', historyChanged); };
  }, []);
  useEffect(() => {
    const network = () => setOnline(navigator.onLine);
    window.addEventListener('online', network);
    window.addEventListener('offline', network);
    return () => { window.removeEventListener('online', network); window.removeEventListener('offline', network); };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    if (!window.isSecureContext || !('serviceWorker' in navigator)) {
      setStatus('unsupported');
      return;
    }
    let cancelled = false;
    const serviceWorker = navigator.serviceWorker;
    const cleanup: (() => void)[] = [];
    const safeReady = () => { if (!cancelled) setStatus('ready'); };
    const watch = (worker: ServiceWorker, current: ServiceWorkerRegistration) => {
      const stateChanged = () => {
        if (cancelled) return;
        if (worker.state === 'installed' && current.active) setUpdateAvailable(true);
        if (worker.state === 'activated') safeReady();
        if (worker.state === 'redundant' && !current.active) {
          setStatus('error');
          setError('Offline assets could not be installed. Stay online and reload to retry; saved data is unchanged.');
        }
      };
      worker.addEventListener('statechange', stateChanged);
      cleanup.push(() => worker.removeEventListener('statechange', stateChanged));
      stateChanged();
    };
    const install = (event: Event) => {
      if (!isInstallPrompt(event)) return;
      event.preventDefault();
      setInstallPrompt(event);
    };
    const appInstalled = () => { setInstalled(true); setInstallPrompt(undefined); };
    const controllerChanged = () => { if (!cancelled) setUpdateAvailable(true); };
    window.addEventListener('beforeinstallprompt', install);
    window.addEventListener('appinstalled', appInstalled);
    serviceWorker.addEventListener('controllerchange', controllerChanged);
    cleanup.push(() => window.removeEventListener('beforeinstallprompt', install));
    cleanup.push(() => window.removeEventListener('appinstalled', appInstalled));
    cleanup.push(() => serviceWorker.removeEventListener('controllerchange', controllerChanged));
    async function prepare() {
      try {
        const workerUrl = new URL('sw.js', document.baseURI).href;
        const scope = new URL('./', document.baseURI).href;
        const existing = await serviceWorker.getRegistration(scope);
        const current = existing?.active?.scriptURL === workerUrl ? existing :
          await serviceWorker.register(workerUrl, { scope, updateViaCache: 'none' });
        if (cancelled) return;
        setRegistration(current);
        if (current.active?.state === 'activated') safeReady();
        if (current.waiting) setUpdateAvailable(true);
        if (current.installing) watch(current.installing, current);
        const updateFound = () => { if (current.installing) watch(current.installing, current); };
        current.addEventListener('updatefound', updateFound);
        cleanup.push(() => current.removeEventListener('updatefound', updateFound));
      } catch {
        if (!cancelled) {
          setStatus('error');
          setError('Could not prepare offline reopening. Make one online visit on HTTPS or localhost and reload. Saved data is unchanged.');
        }
      }
    }
    void prepare();
    return () => { cancelled = true; cleanup.forEach((remove) => remove()); };
  }, [enabled]);

  const checkUpdate = useCallback(async (manual: boolean) => {
    if (!registration || !navigator.onLine || checkingRef.current) return;
    const now = Date.now();
    if (!manual && lastAttempt.current !== undefined && now - lastAttempt.current < UPDATE_INTERVAL) return;
    lastAttempt.current = now;
    checkingRef.current = true;
    setChecking(true); setCheckError(''); setCheckMessage('');
    try {
      await registration.update();
      const checkedAt = Date.now();
      setLastCheck(checkedAt);
      try {
        window.localStorage.setItem(LAST_UPDATE_CHECK, new Date(checkedAt).toISOString());
        setHistoryError('');
      } catch { setHistoryError('Update-check history could not be saved in this browser.'); }
      if (manual && !readyUpdate.current) setCheckMessage('Update check requested. A new version will appear here when its assets are ready.');
    } catch {
      setCheckError('Could not check for updates. Reconnect and retry; the current offline app and saved data are unchanged.');
    } finally {
      checkingRef.current = false;
      setChecking(false);
      scheduleCheck.current();
    }
  }, [registration]);

  useEffect(() => {
    if (!enabled || !registration) return;
    let timer: number | undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      if (!navigator.onLine || document.visibilityState !== 'visible') return;
      const remaining = lastAttempt.current === undefined ? UPDATE_INTERVAL
        : Math.max(0, lastAttempt.current + UPDATE_INTERVAL - Date.now());
      timer = window.setTimeout(() => { void checkUpdate(false); }, remaining);
    };
    const trigger = () => {
      if (navigator.onLine && document.visibilityState === 'visible' &&
          (lastAttempt.current === undefined || Date.now() - lastAttempt.current >= UPDATE_INTERVAL)) {
        void checkUpdate(false);
      } else schedule();
    };
    scheduleCheck.current = schedule;
    window.addEventListener('focus', trigger);
    window.addEventListener('online', trigger);
    window.addEventListener('offline', schedule);
    document.addEventListener('visibilitychange', trigger);
    schedule();
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', trigger);
      window.removeEventListener('online', trigger);
      window.removeEventListener('offline', schedule);
      document.removeEventListener('visibilitychange', trigger);
      scheduleCheck.current = () => {};
    };
  }, [enabled, registration, checkUpdate]);

  async function update() {
    if (!registration || busy || hasUnsavedWork) {
      setError('Finish or discard unsaved work before reloading.');
      return;
    }
    setWorking(true); setError('');
    try {
      if (registration.waiting) await activate(registration.waiting);
      if (safety.current.busy || safety.current.hasUnsavedWork) {
        setError('Finish or discard unsaved work and wait for saves before updating.');
        return;
      }
      window.location.reload();
    } catch {
      setError('Could not activate the update. This tab has not reloaded and saved data is unchanged.');
    } finally { setWorking(false); }
  }

  async function install() {
    if (!installPrompt) return;
    setWorking(true); setError('');
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      setMessage(choice.outcome === 'accepted' ? 'Installation requested. Your data stays in this browser profile.' : 'Installation dismissed. You can still use the app in this browser.');
      setInstallPrompt(undefined);
    } catch { setError('Could not open installation. Use your browser’s Install app or Add to Home Screen menu.'); }
    finally { setWorking(false); }
  }

  async function protectStorage() {
    setWorking(true); setError('');
    try {
      if (!navigator.storage?.persist) {
        setMessage('This browser does not offer persistent-storage requests. Keep a file backup.');
      } else {
        storageRequest.current++;
        const granted = await navigator.storage.persist();
        setStorageStatus(granted ? 'persistent' : 'best-effort');
        setMessage(granted ? 'Persistent storage granted. Browser cleanup or device loss can still remove data; keep a backup.'
          : 'Persistent storage was not granted. Your data still saves locally; keep a file backup.');
      }
    } catch {
      setStorageStatus('error');
      setError('Could not request persistent storage. Keep a file backup; no saved data was changed.');
    }
    finally { setWorking(false); }
  }

  const confirmation = confirming && <div className="confirmation">
    <h3 ref={heading} tabIndex={-1}>Reload for the app update?</h3>
    <p>Saved data stays in IndexedDB. Unapplied drafts do not survive a reload. Other tabs are not automatically reloaded.</p>
    <div className="actions"><button type="button" disabled={busy || working || hasUnsavedWork} onClick={() => void update()}>Confirm update &amp; reload</button>
      <button type="button" className="secondary" disabled={working} onClick={() => { setConfirming(false); returnTo.current?.focus(); }}>Not now</button></div>
    {error && <p className="error" role="alert">{error}</p>}
  </div>;
  const headerNotice = headerTarget && updateAvailable && !dismissed && <div className="header-update" role="status">
    <div><strong>A new version of Wealthflow is ready.</strong><p>Finish your current entry before updating.</p></div>
    <div className="row-actions">
      <button type="button" disabled={busy || working || hasUnsavedWork} onClick={(event) => { returnTo.current = event.currentTarget; setConfirming(true); }}>Update now</button>
      <button type="button" className="secondary" disabled={working} onClick={() => { setDismissed(true); setConfirming(false); }}>Later</button>
    </div>
    {hasUnsavedWork && <p className="field-help">Finish or discard unsaved work before updating.</p>}
  </div>;

  return <section className="offline-support" aria-labelledby="offline-title" aria-busy={working}>
    {headerTarget && createPortal(<>{headerNotice}{confirmation}</>, headerTarget)}
    <h2 id="offline-title" tabIndex={-1}>Offline & installation</h2>
    <h3>Application information</h3>
    <dl className="app-information">
      <div><dt>Version</dt><dd>{__APP_VERSION__}</dd></div>
      <div><dt>Build</dt><dd>{__BUILD_REVISION__}</dd></div>
      <div><dt>Last update check</dt><dd>{lastCheck === undefined ? 'Not checked yet' : new Date(lastCheck).toLocaleString()}</dd></div>
      <div><dt>Offline status</dt><dd>{status === 'ready' ? 'Ready' : status === 'preparing' ? 'Preparing' : status === 'development' ? 'Development mode' : status === 'unsupported' ? 'Unsupported' : 'Not ready'}</dd></div>
      <div><dt>Storage</dt><dd>{storageStatus === 'checking' ? 'Checking' : storageStatus === 'persistent' ? 'Persistent' : storageStatus === 'best-effort' ? 'Not persistent' : storageStatus === 'unavailable' ? 'Unavailable' : 'Could not determine'}</dd></div>
    </dl>
    {historyError && <p className="error" role="status">{historyError}</p>}
    <p className="offline-state" aria-live={enabled ? 'polite' : undefined}>
      {status === 'development' ? 'Offline installation is enabled in the production build, not the development server.' :
        status === 'unsupported' ? 'Offline installation requires HTTPS or localhost and service-worker support. File URLs are not supported.' :
          status === 'preparing' ? 'Preparing app assets for offline reopening...' :
            status === 'ready' ? `${online ? 'Online' : 'Offline'} · Offline reopening ready in this browser.` : 'Offline reopening is not ready.'}
    </p>
    {status === 'development' && <p className="field-help">Use npm run build, then npm run preview to install and verify offline operation.</p>}
    {status === 'ready' && <>
      <div className="actions">
        {installPrompt && !installed && <button type="button" disabled={busy || working} onClick={() => void install()}>Install Wealthflow</button>}
        <button type="button" className="secondary" disabled={busy || working || checking || !online} onClick={() => void checkUpdate(true)}>Check for app update</button>
        <button type="button" className="secondary" disabled={busy || working} onClick={() => void protectStorage()}>Request persistent storage</button>
      </div>
      <p className="field-help">{installed ? 'Running as an installed app.' : 'Use the browser’s Install app or Add to Home Screen menu if no install button appears.'} Installation support varies by browser. Financial inputs stay in IndexedDB; only static app assets are cached. Uninstalling, clearing site data, or losing the device may remove your saved data.</p>
    </>}
    {updateAvailable && <div className="update-notice">
      <p>A new app version is ready. Reload only when your work is finished.</p>
      <button type="button" disabled={busy || working || hasUnsavedWork}
        aria-describedby="update-help" onClick={(event) => { returnTo.current = event.currentTarget; setConfirming(true); }}>Review app update</button>
      <p id="update-help" className="field-help">{hasUnsavedWork ? 'Finish or discard unsaved work first.' :
        'This tab reloads only after confirmation. Save work in other tabs first; they are not automatically reloaded.'}</p>
    </div>}
    {!headerTarget && confirmation}
    {message && <p role="status">{message}</p>}
    {!updateAvailable && checkMessage && <p role="status">{checkMessage}</p>}
    {checkError && <p className="error" role="alert">{checkError}</p>}
    {error && !confirming && <p className="error" role="alert">{error}</p>}
  </section>;
}
