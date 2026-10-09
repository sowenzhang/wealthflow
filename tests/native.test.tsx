import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isTauri } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import { readTextFile, stat, writeTextFile } from '@tauri-apps/plugin-fs';
import { exportBackupFile, selectNativeBackup } from '../src/platform/backupFiles';
import { MAX_BACKUP_BYTES, serializeBackup } from '../src/storage/backup';
import { OfflineSupport } from '../src/features/OfflineSupport';
import { App } from '../src/App';
import { createPlanRepository } from '../src/storage/repository';
import { syntheticPlan } from './fixtures';
import { openSettings } from './ui-helpers';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: vi.fn(() => true) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(), save: vi.fn() }));
vi.mock('@tauri-apps/plugin-fs', () => ({ readTextFile: vi.fn(), writeTextFile: vi.fn(), stat: vi.fn() }));

afterEach(() => vi.unstubAllEnvs());

beforeEach(() => {
  vi.mocked(isTauri).mockReturnValue(true);
  vi.mocked(open).mockResolvedValue(null);
  vi.mocked(save).mockResolvedValue(null);
  vi.mocked(writeTextFile).mockResolvedValue(undefined);
  vi.mocked(readTextFile).mockResolvedValue(serializeBackup(syntheticPlan(), '2028-02-01T00:00:00.000Z'));
  vi.mocked(stat).mockResolvedValue({
    size: 512, isFile: true, isDirectory: false, isSymlink: false,
    mtime: null, atime: null, birthtime: null, readonly: false,
    dev: null, ino: null, mode: null, nlink: null, uid: null, gid: null,
    rdev: null, blksize: null, blocks: null, fileAttributes: null,
  });
});

describe('native packaging boundary', () => {
  it('uses bundled offline assets without registering a browser worker', () => {
    vi.stubEnv('DEV', false);
    render(<OfflineSupport busy={false} hasUnsavedWork={false} enabled />);
    expect(screen.getByText(/App assets are bundled for offline use/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Install Wealthflow' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Check for app update' })).not.toBeInTheDocument();
    expect(screen.getByText(/Browser and native installations do not share data/)).toBeInTheDocument();
  });

  it('does not promise bundled offline readiness in a native development session', () => {
    vi.stubEnv('DEV', true);
    render(<OfflineSupport busy={false} hasUnsavedWork={false} />);
    expect(screen.getByText(/Vite server must stay running/)).toBeInTheDocument();
    expect(screen.queryByText(/App assets are bundled for offline use/)).not.toBeInTheDocument();
  });

  it('writes a backup only to the file explicitly selected in the native dialog', async () => {
    vi.mocked(save).mockResolvedValue('content://synthetic-provider/backup.json');
    expect(await exportBackupFile('synthetic backup', 'wealthflow-test.json')).toBe('saved');
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ defaultPath: 'wealthflow-test.json' }));
    expect(writeTextFile).toHaveBeenCalledWith('content://synthetic-provider/backup.json', 'synthetic backup');
  });

  it('does not write or read any file when a system picker is cancelled', async () => {
    expect(await exportBackupFile('synthetic backup', 'wealthflow-test.json')).toBe('cancelled');
    expect(await selectNativeBackup()).toBeNull();
    expect(writeTextFile).not.toHaveBeenCalled();
    expect(stat).not.toHaveBeenCalled();
    expect(readTextFile).not.toHaveBeenCalled();
  });

  it('supports an Android content URI and refuses oversized files before reading them', async () => {
    vi.stubEnv('TAURI_ENV_PLATFORM', 'android');
    vi.mocked(open).mockResolvedValue('content://synthetic-provider/backup.json');
    expect(await selectNativeBackup()).toContain('"schemaVersion"');
    expect(open).toHaveBeenCalledWith(expect.objectContaining({
      filters: [{ name: 'JSON backup', extensions: ['application/json'] }],
    }));
    expect(readTextFile).toHaveBeenCalledWith('content://synthetic-provider/backup.json');
    vi.mocked(stat).mockResolvedValue({ ...await stat('content://synthetic-provider/backup.json'), size: MAX_BACKUP_BYTES + 1 });
    vi.mocked(readTextFile).mockClear();
    await expect(selectNativeBackup()).rejects.toThrow('smaller than 5 MB');
    expect(readTextFile).not.toHaveBeenCalled();
  });

  it('surfaces native write failures rather than returning success', async () => {
    vi.mocked(save).mockResolvedValue('C:\\synthetic\\backup.json');
    vi.mocked(writeTextFile).mockRejectedValue(new Error('Synthetic permission denial'));
    await expect(exportBackupFile('synthetic backup', 'wealthflow-test.json')).rejects.toThrow('Synthetic permission denial');
  });

  it('uses a desktop JSON extension without a MIME type in the save filter', async () => {
    vi.stubEnv('TAURI_ENV_PLATFORM', 'windows');
    await exportBackupFile('synthetic backup', 'wealthflow-test.json');
    expect(save).toHaveBeenCalledWith(expect.objectContaining({
      filters: [{ name: 'JSON backup', extensions: ['json'] }],
    }));
  });

  it('previews a native backup and retains the saved plan on cancellation or invalid input', async () => {
    const user = userEvent.setup();
    const repository = createPlanRepository(crypto.randomUUID());
    const baseline = { ...syntheticPlan(), displayName: 'Synthetic baseline' };
    await repository.save(baseline);
    render(<App repository={repository} today="2028-02-01" />);
    await openSettings(user, false);
    vi.mocked(open).mockResolvedValue('content://synthetic-provider/backup.json');
    await user.click(screen.getByRole('button', { name: 'Import a Wealthflow backup' }));
    expect(await screen.findByRole('heading', { name: 'Replace your current plan?' })).toHaveFocus();
    expect(await repository.load()).toEqual(baseline);
    await user.click(screen.getByRole('button', { name: 'Cancel import' }));
    expect(screen.getByRole('button', { name: 'Import a Wealthflow backup' })).toHaveFocus();
    vi.mocked(readTextFile).mockResolvedValue('invalid synthetic backup');
    await user.click(screen.getByRole('button', { name: 'Import a Wealthflow backup' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Your current plan has not changed');
    expect(await repository.load()).toEqual(baseline);
  });

  it('applies a native backup only after explicit confirmation and restores import focus', async () => {
    const user = userEvent.setup();
    const repository = createPlanRepository(crypto.randomUUID());
    const baseline = { ...syntheticPlan(), displayName: 'Synthetic baseline' };
    await repository.save(baseline);
    render(<App repository={repository} today="2028-02-01" />);
    await openSettings(user, false);
    vi.mocked(open).mockResolvedValue('content://synthetic-provider/backup.json');
    await user.click(screen.getByRole('button', { name: 'Import a Wealthflow backup' }));
    await screen.findByRole('heading', { name: 'Replace your current plan?' });
    expect(await repository.load()).toEqual(baseline);
    await user.click(screen.getByRole('button', { name: 'Replace plan with backup' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Backup restored and saved on this device');
    expect(await repository.load()).toEqual(syntheticPlan());
    expect(screen.getByRole('button', { name: 'Import a Wealthflow backup' })).toHaveFocus();
  });

  it('reports cancelled exports and native write failures without changing saved inputs', async () => {
    const user = userEvent.setup();
    const repository = createPlanRepository(crypto.randomUUID());
    await repository.save(syntheticPlan());
    render(<App repository={repository} today="2028-02-01" />);
    await openSettings(user, false);
    await user.click(screen.getByRole('button', { name: 'Export JSON backup' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Export cancelled');
    vi.mocked(save).mockResolvedValue('content://synthetic-provider/backup.json');
    vi.mocked(writeTextFile).mockRejectedValue(new Error('Synthetic permission denial'));
    await user.click(screen.getByRole('button', { name: 'Export JSON backup' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not export this plan');
    expect(await repository.load()).toEqual(syntheticPlan());
  });
});
