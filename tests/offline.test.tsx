import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { version } from '../package.json';
import { OfflineSupport } from '../src/features/OfflineSupport';
import { App } from '../src/App';
import { defaultCategories } from '../src/domain/ledger';
import { serializeBackup, serializeBackupV2 } from '../src/storage/backup';
import { createLedgerRepository } from '../src/storage/ledgerRepository';
import { createPlanRepository } from '../src/storage/repository';
import { syntheticPlan } from './fixtures';
import { openSettings } from './ui-helpers';

const originalWorker = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
const originalSecure = Object.getOwnPropertyDescriptor(window, 'isSecureContext');
const originalStorage = Object.getOwnPropertyDescriptor(navigator, 'storage');

afterEach(() => {
  vi.unstubAllEnvs();
  if (originalWorker) Object.defineProperty(navigator, 'serviceWorker', originalWorker);
  else Reflect.deleteProperty(navigator, 'serviceWorker');
  if (originalSecure) Object.defineProperty(window, 'isSecureContext', originalSecure);
  else Reflect.deleteProperty(window, 'isSecureContext');
  if (originalStorage) Object.defineProperty(navigator, 'storage', originalStorage);
  else Reflect.deleteProperty(navigator, 'storage');
});

function workerFixture(waitingPresent = true) {
  const active = Object.assign(new EventTarget(), {
    state: 'activated', scriptURL: new URL('sw.js', document.baseURI).href,
  });
  const waiting = Object.assign(new EventTarget(), {
    state: 'installed', postMessage: vi.fn(),
  });
  const registration = Object.assign(new EventTarget(), {
    active, waiting: waitingPresent ? waiting : undefined, installing: undefined, update: vi.fn().mockResolvedValue(undefined),
  });
  const serviceWorker = Object.assign(new EventTarget(), {
    getRegistration: vi.fn().mockResolvedValue(registration),
    register: vi.fn().mockResolvedValue(registration),
  });
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: serviceWorker });
  Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
  return { serviceWorker, registration, waiting };
}

describe('offline status and safe app updates', () => {
  it('shows build information, storage persistence and the last successful check after reopening', async () => {
    const user = userEvent.setup();
    workerFixture(false);
    Object.defineProperty(navigator, 'storage', { configurable: true, value: {
      persisted: vi.fn().mockResolvedValue(true),
    } });
    const { unmount } = render(<OfflineSupport busy={false} hasUnsavedWork={false} enabled />);
    expect(screen.getByText('Version').nextElementSibling).toHaveTextContent(version);
    expect(screen.getByText('Build').nextElementSibling).toHaveTextContent(__BUILD_REVISION__);
    expect(await screen.findByText('Persistent')).toBeVisible();
    expect(screen.getByText('Last update check').nextElementSibling).toHaveTextContent('Not checked yet');
    await user.click(await screen.findByRole('button', { name: 'Check for app update' }));
    await waitFor(() => expect(screen.getByText('Last update check').nextElementSibling).not.toHaveTextContent('Not checked yet'));
    const checked = screen.getByText('Last update check').nextElementSibling?.textContent;
    unmount();
    render(<OfflineSupport busy={false} hasUnsavedWork={false} enabled />);
    await waitFor(() => expect(screen.getByText('Last update check').nextElementSibling).toHaveTextContent(checked!));
  });

  it('removes the check-requested message when an update becomes ready', async () => {
    const user = userEvent.setup();
    const fixture = workerFixture(false);
    render(<OfflineSupport busy={false} hasUnsavedWork={false} enabled />);
    await user.click(await screen.findByRole('button', { name: 'Check for app update' }));
    expect(await screen.findByText(/Update check requested/)).toBeVisible();
    const installing = Object.assign(new EventTarget(), { state: 'installing' });
    Object.defineProperty(fixture.registration, 'installing', { configurable: true, value: installing });
    act(() => {
      fixture.registration.dispatchEvent(new Event('updatefound'));
      installing.state = 'installed';
      installing.dispatchEvent(new Event('statechange'));
    });
    expect(await screen.findByText(/A new app version is ready/)).toBeVisible();
    expect(screen.queryByText(/Update check requested/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Check for app update' }));
    expect(screen.queryByText(/Update check requested/)).not.toBeInTheDocument();
  });

  it('reports an automatic check failure without recording a successful check', async () => {
    const fixture = workerFixture(false);
    fixture.registration.update.mockRejectedValueOnce(new Error('Synthetic network failure'));
    render(<OfflineSupport busy={false} hasUnsavedWork={false} enabled />);
    await screen.findByRole('button', { name: 'Check for app update' });
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not check for updates');
    expect(screen.getByText('Last update check').nextElementSibling).toHaveTextContent('Not checked yet');
  });

  it('throttles foreground and online checks and checks every six active hours', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-15T12:00:00Z'));
    const fixture = workerFixture(false);
    const online = Object.getOwnPropertyDescriptor(navigator, 'onLine');
    const visibility = Object.getOwnPropertyDescriptor(document, 'visibilityState');
    let isOnline = true;
    let isVisible = true;
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => isOnline });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => isVisible ? 'visible' : 'hidden' });
    try {
      await act(async () => { render(<OfflineSupport busy={false} hasUnsavedWork={false} enabled />); });
      expect(fixture.registration.update).not.toHaveBeenCalled();
      isVisible = false;
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
      isVisible = true;
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
      expect(fixture.registration.update).toHaveBeenCalledTimes(1);
      await act(async () => { window.dispatchEvent(new Event('online')); });
      expect(fixture.registration.update).toHaveBeenCalledTimes(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000 - 1); });
      expect(fixture.registration.update).toHaveBeenCalledTimes(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(1); });
      expect(fixture.registration.update).toHaveBeenCalledTimes(2);
      isVisible = false;
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000); });
      expect(fixture.registration.update).toHaveBeenCalledTimes(2);
      isOnline = false;
      isVisible = true;
      await act(async () => { window.dispatchEvent(new Event('offline')); document.dispatchEvent(new Event('visibilitychange')); });
      expect(fixture.registration.update).toHaveBeenCalledTimes(2);
      isOnline = true;
      await act(async () => { window.dispatchEvent(new Event('online')); });
      expect(fixture.registration.update).toHaveBeenCalledTimes(3);
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Check for app update' })); });
      expect(fixture.registration.update).toHaveBeenCalledTimes(4);
      vi.setSystemTime(Date.now() + 6 * 60 * 60 * 1000);
      await act(async () => { window.dispatchEvent(new Event('focus')); });
      expect(fixture.registration.update).toHaveBeenCalledTimes(5);
      vi.setSystemTime(Date.now() + 6 * 60 * 60 * 1000);
      await act(async () => {
        window.dispatchEvent(new StorageEvent('storage', {
          key: 'wealthflow.last-update-check', newValue: new Date().toISOString(),
        }));
        window.dispatchEvent(new Event('focus'));
      });
      expect(fixture.registration.update).toHaveBeenCalledTimes(5);
      await act(async () => { await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000); });
      expect(fixture.registration.update).toHaveBeenCalledTimes(6);
      expect(fixture.waiting.postMessage).not.toHaveBeenCalled();
    } finally {
      if (online) Object.defineProperty(navigator, 'onLine', online);
      else Reflect.deleteProperty(navigator, 'onLine');
      if (visibility) Object.defineProperty(document, 'visibilityState', visibility);
      else Reflect.deleteProperty(document, 'visibilityState');
      vi.useRealTimers();
    }
  });

  it.each(['draft', 'busy'] as const)('defers reload if %s starts while an update activates', async (reason) => {
    const user = userEvent.setup();
    const fixture = workerFixture();
    const { rerender } = render(<OfflineSupport busy={false} hasUnsavedWork={false} enabled />);
    await user.click(await screen.findByRole('button', { name: 'Review app update' }));
    await user.click(screen.getByRole('button', { name: 'Confirm update & reload' }));
    rerender(<OfflineSupport busy={reason === 'busy'} hasUnsavedWork={reason === 'draft'} enabled />);
    await act(async () => {
      fixture.waiting.state = 'activated';
      fixture.waiting.dispatchEvent(new Event('statechange'));
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('Finish or discard');
    expect(screen.getByRole('button', { name: 'Not now' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Confirm update & reload' })).toBeDisabled();
    rerender(<OfflineSupport busy={false} hasUnsavedWork={false} enabled />);
    expect(screen.getByRole('button', { name: 'Confirm update & reload' })).toBeEnabled();
  });

  it('re-enables update controls if reload returns without navigating', async () => {
    const user = userEvent.setup();
    const fixture = workerFixture();
    const navigationError = vi.spyOn(console, 'error').mockImplementation((cause: unknown) => {
      if (!(cause instanceof Error) || !cause.message.includes('Not implemented: navigation')) throw cause;
    });
    try {
      render(<OfflineSupport busy={false} hasUnsavedWork={false} enabled />);
      await user.click(await screen.findByRole('button', { name: 'Review app update' }));
      await user.click(screen.getByRole('button', { name: 'Confirm update & reload' }));
      await act(async () => {
        fixture.waiting.state = 'activated';
        fixture.waiting.dispatchEvent(new Event('statechange'));
      });
      expect(navigationError).toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Confirm update & reload' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Not now' })).toBeEnabled();
    } finally { navigationError.mockRestore(); }
  });

  it('does not allow dismissing an update while activation is pending', async () => {
    const user = userEvent.setup();
    const fixture = workerFixture();
    const header = document.createElement('header');
    document.body.append(header);
    const { unmount } = render(<OfflineSupport busy={false} hasUnsavedWork={false} enabled headerTarget={header} />);

    await user.click(await screen.findByRole('button', { name: 'Update now' }));
    await user.click(screen.getByRole('button', { name: 'Confirm update & reload' }));
    try {
      expect(fixture.waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
      expect(screen.getByRole('button', { name: 'Later' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Not now' })).toBeDisabled();
      act(() => {
        fixture.waiting.state = 'redundant';
        fixture.waiting.dispatchEvent(new Event('statechange'));
      });
      await waitFor(() => expect(screen.getByRole('button', { name: 'Later' })).toBeEnabled());
      expect(screen.getByRole('alert')).toHaveTextContent('Could not activate the update');
    } finally {
      if (fixture.waiting.state !== 'redundant') act(() => {
        fixture.waiting.state = 'redundant';
        fixture.waiting.dispatchEvent(new Event('statechange'));
      });
      unmount();
      header.remove();
    }
  });

  it('does not install or register workers in development builds', () => {
    const fixture = workerFixture();
    render(<OfflineSupport busy={false} hasUnsavedWork={false} enabled={false} />);
    expect(screen.getByText(/not the development server/)).toBeInTheDocument();
    expect(fixture.serviceWorker.register).not.toHaveBeenCalled();
    expect(fixture.serviceWorker.getRegistration).not.toHaveBeenCalled();
  });

  it('offers a waiting update but blocks it for plan/scenario drafts and leaves it inactive when cancelled', async () => {
    const user = userEvent.setup();
    const fixture = workerFixture();
    const { rerender } = render(<OfflineSupport busy={false} hasUnsavedWork enabled />);
    const review = await screen.findByRole('button', { name: 'Review app update' });
    expect(review).toBeDisabled();
    expect(fixture.waiting.postMessage).not.toHaveBeenCalled();
    rerender(<OfflineSupport busy={false} hasUnsavedWork={false} enabled />);
    await user.click(review);
    expect(screen.getByRole('heading', { name: 'Reload for the app update?' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Not now' }));
    expect(fixture.waiting.postMessage).not.toHaveBeenCalled();
    expect(review).toHaveFocus();
  });

  it('reports failed update checks without changing the ready offline state', async () => {
    const user = userEvent.setup();
    const fixture = workerFixture();
    fixture.registration.update.mockRejectedValue(new Error('Synthetic network failure'));
    render(<OfflineSupport busy={false} hasUnsavedWork={false} enabled />);
    await user.click(await screen.findByRole('button', { name: 'Check for app update' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not check for updates');
    expect(screen.getByText(/Offline reopening ready/)).toBeInTheDocument();
  });

  it('explains unsupported origins and storage-permission refusal explicitly', async () => {
    const user = userEvent.setup();
    workerFixture();
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: false });
    const { unmount } = render(<OfflineSupport busy={false} hasUnsavedWork={false} enabled />);
    expect(await screen.findByText(/requires HTTPS or localhost/)).toBeInTheDocument();
    unmount();
    workerFixture();
    Object.defineProperty(navigator, 'storage', { configurable: true, value: { persist: vi.fn().mockResolvedValue(false) } });
    render(<OfflineSupport busy={false} hasUnsavedWork={false} enabled />);
    await user.click(await screen.findByRole('button', { name: 'Request persistent storage' }));
    expect(await screen.findByRole('status')).toHaveTextContent('not granted');
  });

  it('shows the update in the header and protects forecast and management drafts', async () => {
    vi.stubEnv('PROD', true);
    const user = userEvent.setup();
    const fixture = workerFixture();
    render(<App databaseName={crypto.randomUUID()} initialWorkspace="bookkeeping" today="2027-01-15" />);
    const update = await screen.findByRole('button', { name: 'Update now' });
    await waitFor(() => expect(update).toBeEnabled());

    await user.click(await screen.findByRole('button', { name: 'Monthly Forecast' }));
    const expected = await screen.findByRole('form', { name: 'Add expected item' });
    await user.type(within(expected).getByLabelText('Name'), 'Synthetic bill');
    expect(update).toBeDisabled();
    const leave = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(true);
    await user.clear(within(expected).getByLabelText('Name'));
    await waitFor(() => expect(update).toBeEnabled());
    await user.type(within(expected).getByLabelText('Name'), 'Synthetic bill');
    await user.type(within(expected).getByLabelText('Amount (USD)'), '50');
    await user.click(within(expected).getByRole('button', { name: 'Add expected item' }));
    await waitFor(() => expect(update).toBeEnabled());

    await user.type(screen.getByLabelText('Amount (USD)'), '25');
    expect(update).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Save everyday spending' }));
    await waitFor(() => expect(update).toBeEnabled());
    await user.click(screen.getByRole('button', { name: /^Record Synthetic bill/ }));
    expect(update).toBeDisabled();
    await user.clear(screen.getByLabelText('Actual amount'));
    await user.type(screen.getByLabelText('Actual amount'), '44');
    await user.click(screen.getByRole('button', { name: /^Savings Plan$/ }));
    expect(update).toBeDisabled();
    await user.click(screen.getByRole('button', { name: /^Bookkeeping$/ }));
    expect(screen.getByLabelText('Actual amount')).toHaveValue('44');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(update).toBeEnabled());

    await user.click(screen.getByRole('button', { name: 'Backup & settings' }));
    await user.type(screen.getByLabelText('New category name'), 'Synthetic category');
    expect(update).toBeDisabled();
    await user.clear(screen.getByLabelText('New category name'));
    await waitFor(() => expect(update).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Later' }));
    expect(screen.queryByRole('button', { name: 'Update now' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Review app update' }));
    expect(screen.getByRole('heading', { name: 'Reload for the app update?' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Not now' }));
    expect(fixture.waiting.postMessage).not.toHaveBeenCalled();
  });

  it('clears an expectation draft when its displayed default category is restored', async () => {
    const user = userEvent.setup();
    vi.stubEnv('PROD', true);
    workerFixture();
    render(<App databaseName={crypto.randomUUID()} initialWorkspace="bookkeeping" today="2027-01-15" />);
    const update = await screen.findByRole('button', { name: 'Update now' });

    await user.click(await screen.findByRole('button', { name: 'Monthly Forecast' }));
    const form = await screen.findByRole('form', { name: 'Add expected item' });
    const category = within(form).getByLabelText('Category');
    expect(category).toHaveValue('default-expense-1');
    await user.selectOptions(category, 'default-expense-2');
    await waitFor(() => expect(update).toBeDisabled());
    await user.selectOptions(category, 'default-expense-1');
    await waitFor(() => expect(update).toBeEnabled());
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(false);
  });

  it('retains the trip draft when saving trip mode fails', async () => {
    const user = userEvent.setup();
    const repository = createLedgerRepository(crypto.randomUUID());
    await repository.load();
    await repository.createTag({ id: 'trip-first', name: 'First synthetic trip', kind: 'trip', archived: false });
    await repository.createTag({ id: 'trip-second', name: 'Second synthetic trip', kind: 'trip', archived: false });
    vi.spyOn(repository, 'savePreference').mockRejectedValueOnce(new Error('Synthetic preference save failed'));
    vi.stubEnv('PROD', true);
    workerFixture();
    render(<App ledgerRepository={repository} initialWorkspace="bookkeeping" today="2027-01-15" />);
    const update = await screen.findByRole('button', { name: 'Update now' });

    await user.selectOptions(await screen.findByLabelText('Tag new entries with'), 'trip-second');
    fireEvent.change(screen.getByLabelText('Until (optional)'), { target: { value: '2027-02-01' } });
    await waitFor(() => expect(update).toBeDisabled());
    await user.click(screen.getByRole('button', { name: 'Start trip mode' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Synthetic preference save failed');
    expect(screen.getByLabelText('Tag new entries with')).toHaveValue('trip-second');
    expect(screen.getByLabelText('Until (optional)')).toHaveValue('2027-02-01');
    expect(update).toBeDisabled();
  });

  it('clears a saved non-default trip choice after trip mode ends', async () => {
    const user = userEvent.setup();
    const repository = createLedgerRepository(crypto.randomUUID());
    await repository.load();
    await repository.createTag({ id: 'trip-first', name: 'First synthetic trip', kind: 'trip', archived: false });
    await repository.createTag({ id: 'trip-second', name: 'Second synthetic trip', kind: 'trip', archived: false });
    vi.stubEnv('PROD', true);
    workerFixture();
    render(<App ledgerRepository={repository} initialWorkspace="bookkeeping" today="2027-01-15" />);
    const update = await screen.findByRole('button', { name: 'Update now' });

    await user.selectOptions(await screen.findByLabelText('Tag new entries with'), 'trip-second');
    await waitFor(() => expect(update).toBeDisabled());
    await user.click(screen.getByRole('button', { name: 'Start trip mode' }));
    expect(await screen.findByRole('group', { name: 'Trip mode' })).toHaveTextContent('Second synthetic trip');
    await waitFor(() => expect(update).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'End trip mode' }));
    expect(await screen.findByLabelText('Tag new entries with')).toHaveValue('trip-first');
    expect(screen.getByLabelText('Until (optional)')).toHaveValue('');
    await waitFor(() => expect(update).toBeEnabled());
  });

  it('clears hidden trip and tag rename drafts only when a ledger is replaced', async () => {
    const user = userEvent.setup();
    const databaseName = crypto.randomUUID();
    const repository = createLedgerRepository(databaseName);
    await repository.load();
    await repository.createTag({ id: 'trip-fixture', name: 'Synthetic trip', kind: 'trip', archived: false });
    vi.stubEnv('PROD', true);
    workerFixture();
    render(<App databaseName={databaseName} ledgerRepository={repository} initialWorkspace="bookkeeping" today="2027-01-15" />);
    const update = await screen.findByRole('button', { name: 'Update now' });

    fireEvent.change(await screen.findByLabelText('Until (optional)'), { target: { value: '2027-02-01' } });
    await user.click(screen.getByRole('button', { name: 'Backup & settings' }));
    await user.click(await screen.findByRole('button', { name: 'Rename Synthetic trip' }));
    await user.type(screen.getByLabelText('New name for Synthetic trip'), ' changed');
    expect(update).toBeDisabled();

    const planFile = new File([], 'plan.json', { type: 'application/json' });
    Object.defineProperty(planFile, 'text', { value: async () => serializeBackup(syntheticPlan(), '2027-01-15T12:00:00.000Z') });
    fireEvent.change(screen.getByLabelText('Import ledger, combined or plan JSON'), { target: { files: [planFile] } });
    await user.click(await screen.findByRole('button', { name: 'Replace listed data' }));
    await screen.findAllByText(/Backup restored after explicit confirmation/);
    expect(screen.getByLabelText('New name for Synthetic trip')).toHaveValue('Synthetic trip changed');
    expect(update).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Back to Bookkeeping' }));
    expect(screen.getByLabelText('Until (optional)')).toHaveValue('2027-02-01');
    await user.click(screen.getByRole('button', { name: 'Backup & settings' }));

    const text = serializeBackupV2({ ledger: { categories: defaultCategories, tags: [], transactions: [], preferences: [] } }, '2027-01-15T12:00:00.000Z');
    const file = new File([], 'replacement.json', { type: 'application/json' });
    Object.defineProperty(file, 'text', { value: async () => text });
    fireEvent.change(screen.getByLabelText('Import ledger, combined or plan JSON'), { target: { files: [file] } });
    await user.click(await screen.findByRole('button', { name: 'Replace listed data' }));
    expect(await screen.findAllByText(/Backup restored after explicit confirmation/)).not.toHaveLength(0);
    await waitFor(() => expect(update).toBeEnabled());
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(false);
    expect((await repository.load()).tags).toEqual([]);
  });
});

describe('explicit local reset', () => {
  it('preserves the baseline on cancel and resets atomically only after typed confirmation', async () => {
    const user = userEvent.setup();
    const repository = createPlanRepository(crypto.randomUUID());
    await repository.save(syntheticPlan());
    render(<App repository={repository} today="2028-02-01" />);
    await openSettings(user, false);
    await user.click(screen.getByRole('button', { name: 'Reset local plan' }));
    expect(screen.getByRole('button', { name: 'Confirm reset local plan' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Keep local plan' }));
    expect(await repository.load()).toEqual(syntheticPlan());
    await user.click(screen.getByRole('button', { name: 'Reset local plan' }));
    await user.type(screen.getByLabelText('Type RESET to confirm'), 'RESET');
    await user.click(screen.getByRole('button', { name: 'Confirm reset local plan' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Local plan reset to empty'));
    const empty = await repository.load();
    expect(empty?.accounts).toEqual([]);
    expect(empty?.incomeSchedules).toEqual([]);
    expect(empty?.paycheckActuals).toEqual([]);
    expect(empty?.settings).toEqual({ projectionMonths: 12 });
    expect(empty?.planId).not.toBe(syntheticPlan().planId);
  });

  it('keeps stored inputs when confirmed reset persistence fails', async () => {
    const user = userEvent.setup();
    const repository = createPlanRepository(crypto.randomUUID());
    await repository.save(syntheticPlan());
    vi.spyOn(repository, 'replace').mockRejectedValue(new Error('Synthetic storage failure'));
    render(<App repository={repository} today="2028-02-01" />);
    await openSettings(user, false);
    await user.click(screen.getByRole('button', { name: 'Reset local plan' }));
    await user.type(screen.getByLabelText('Type RESET to confirm'), 'RESET');
    await user.click(screen.getByRole('button', { name: 'Confirm reset local plan' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reset local data');
    expect(await repository.load()).toEqual(syntheticPlan());
  });
});
