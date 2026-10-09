import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { createEmptyPlan, type Plan } from '../src/domain/plan';
import { serializeBackup } from '../src/storage/backup';
import type { PlanRepository } from '../src/storage/repository';
import { syntheticPlan } from './fixtures';
import { openSettings } from './ui-helpers';

function memoryRepository(initial?: Plan) {
  let saved = initial;
  const repository: PlanRepository = {
    load: vi.fn(async () => saved),
    save: vi.fn(async (plan) => { saved = structuredClone(plan); }),
    replace: vi.fn(async (plan) => { saved = structuredClone(plan); }),
  };
  return repository;
}

function backupFile(plan: Plan) {
  const text = serializeBackup(plan, '2028-02-01T00:00:00.000Z');
  const file = new File([text], 'backup.json', { type: 'application/json' });
  Object.defineProperty(file, 'text', { value: async () => text });
  return file;
}

async function openBackup(user: ReturnType<typeof userEvent.setup>, details = true) {
  await openSettings(user, details);
}

describe('Slice 0 interface', () => {
  it('explains the three questions without inventing forecasts and saves editable plan details', async () => {
    const user = userEvent.setup();
    const repository = memoryRepository();
    render(<App repository={repository} />);
    expect(await screen.findByRole('heading', { name: 'Your plan' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Set up accounts' })).toBeInTheDocument();
    expect(screen.queryByText('Your pace.')).not.toBeInTheDocument();
    await openBackup(user);
    const name = await screen.findByLabelText('Plan name');
    await user.clear(name);
    await user.type(name, 'Synthetic edited plan');
    await user.click(screen.getByRole('button', { name: 'Save plan settings' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Plan settings saved');
    expect((await repository.load())?.displayName).toBe('Synthetic edited plan');
  });

  it('does not mount settings or footer before the local plan finishes loading', async () => {
    const baseline = syntheticPlan();
    const repository = memoryRepository(baseline);
    let finishLoad: (plan: Plan) => void = () => { throw new Error('Synthetic load has not started'); };
    vi.mocked(repository.load).mockReturnValue(new Promise((resolve) => { finishLoad = resolve; }));
    render(<App repository={repository} />);
    expect(screen.getByRole('status')).toHaveTextContent('Opening your local plan');
    expect(screen.getByRole('button', { name: 'Backup & settings' })).toBeDisabled();
    expect(screen.queryByRole('contentinfo')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Import a Wealthflow backup')).not.toBeInTheDocument();
    await act(async () => finishLoad(baseline));
    expect(await screen.findByRole('heading', { name: 'Your plan' })).toBeInTheDocument();
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();
  });

  it('previews, focuses confirmation, cancels safely, then replaces only after confirmation', async () => {
    const user = userEvent.setup();
    const baseline = createEmptyPlan('2028-01-01', 'baseline');
    const repository = memoryRepository(baseline);
    render(<App repository={repository} />);
    await openBackup(user);
    await screen.findByLabelText('Plan name');
    const input = screen.getByLabelText('Import a Wealthflow backup');
    await user.upload(input, backupFile(syntheticPlan()));
    const heading = await screen.findByRole('heading', { name: 'Replace your current plan?' });
    expect(heading).toHaveFocus();
    expect(await repository.load()).toEqual(baseline);
    await user.click(screen.getByRole('button', { name: 'Cancel import' }));
    expect(await repository.load()).toEqual(baseline);
    expect(input).toHaveFocus();
    await user.upload(input, backupFile(syntheticPlan()));
    await user.click(await screen.findByRole('button', { name: 'Replace plan with backup' }));
    await waitFor(() => expect(screen.getByLabelText('Plan name')).toHaveValue('Synthetic savings plan'));
    await waitFor(() => expect(input).toHaveFocus());
    expect(await repository.load()).toEqual(syntheticPlan());
  });

  it('shows invalid-import errors without changing the plan', async () => {
    const user = userEvent.setup();
    const baseline = syntheticPlan();
    const repository = memoryRepository(baseline);
    render(<App repository={repository} />);
    await openBackup(user);
    await screen.findByLabelText('Plan name');
    const file = new File(['{}'], 'invalid.json', { type: 'application/json' });
    Object.defineProperty(file, 'text', { value: async () => '{}' });
    await user.upload(screen.getByLabelText('Import a Wealthflow backup'), file);
    expect(await screen.findByRole('alert')).toHaveTextContent('not a supported Wealthflow backup');
    expect(await repository.load()).toEqual(baseline);
    expect(screen.queryByRole('button', { name: 'Replace plan with backup' })).not.toBeInTheDocument();
  });

  it('exports a JSON file from saved data rather than unsaved form edits', async () => {
    const user = userEvent.setup();
    const baseline = syntheticPlan();
    let blob: Blob | undefined;
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true, value: vi.fn((value: Blob) => { blob = value; return 'blob:fixture'; }),
    });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(<App repository={memoryRepository(baseline)} />);
    await openBackup(user);
    const input = await screen.findByLabelText('Plan name');
    await user.clear(input);
    await user.type(input, 'Unsaved name');
    await user.click(screen.getByRole('button', { name: 'Export JSON backup' }));
    expect(click).toHaveBeenCalledOnce();
    expect(blob?.type).toBe('application/json');
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Fixture could not be read'));
      reader.readAsText(blob!);
    });
    expect(JSON.parse(text).plan).toEqual(baseline);
  });

  it('reports save failures and does not display the failed write as saved', async () => {
    const user = userEvent.setup();
    const repository = memoryRepository(syntheticPlan());
    vi.mocked(repository.save).mockRejectedValue(new Error('Storage full'));
    render(<App repository={repository} />);
    await openBackup(user);
    const name = await screen.findByLabelText('Plan name');
    await user.clear(name);
    await user.type(name, 'Not persisted');
    await user.click(screen.getByRole('button', { name: 'Save plan settings' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save');
    expect((await repository.load())?.displayName).toBe('Synthetic savings plan');
  });

  it('shows an imported horizon accurately and keeps the baseline on restore failure', async () => {
    const user = userEvent.setup();
    const baseline = syntheticPlan();
    baseline.settings.projectionMonths = 36;
    const repository = memoryRepository(baseline);
    vi.mocked(repository.replace).mockRejectedValue(new Error('Storage full'));
    render(<App repository={repository} />);
    await openBackup(user);
    await screen.findByLabelText('Plan name');
    expect(screen.getByLabelText('Forecast length')).toHaveValue('36');
    await user.upload(screen.getByLabelText('Import a Wealthflow backup'), backupFile(createEmptyPlan('2028-03-01', 'replacement')));
    await user.click(await screen.findByRole('button', { name: 'Replace plan with backup' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not restore');
    expect(await repository.load()).toEqual(baseline);
    expect(screen.getByLabelText('Plan name')).toHaveValue(baseline.displayName);
  });

  it('does not initialize over a failed load and permits explicit backup recovery', async () => {
    const user = userEvent.setup();
    const repository = memoryRepository();
    vi.mocked(repository.load).mockRejectedValue(new Error('Damaged storage'));
    render(<App repository={repository} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not open local storage');
    await openBackup(user, false);
    expect(repository.save).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Export JSON backup' })).toBeDisabled();
    await user.upload(screen.getByLabelText('Import a Wealthflow backup'), backupFile(syntheticPlan()));
    await user.click(await screen.findByRole('button', { name: 'Replace plan with backup' }));
    expect(await screen.findByLabelText('Plan name')).toHaveValue('Synthetic savings plan');
  });
});
