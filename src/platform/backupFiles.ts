import { isTauri } from '@tauri-apps/api/core';
import { MAX_BACKUP_BYTES } from '../storage/backup';

function backupFilters() {
  return [{ name: 'JSON backup', extensions: import.meta.env.TAURI_ENV_PLATFORM === 'android' ? ['application/json'] : ['json'] }];
}

export async function exportBackupFile(text: string, filename: string): Promise<'saved' | 'download' | 'cancelled'> {
  return exportTextFile(text, filename, { title: 'Export Wealthflow backup', mime: 'application/json', filters: backupFilters() });
}

export async function exportTextFile(text: string, filename: string, options: {
  title: string; mime: string; filters: { name: string; extensions: string[] }[];
}): Promise<'saved' | 'download' | 'cancelled'> {
  if (isTauri()) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const { writeTextFile } = await import('@tauri-apps/plugin-fs');
    const path = await save({
      title: options.title,
      defaultPath: filename,
      filters: options.filters,
    });
    if (!path) return 'cancelled';
    await writeTextFile(path, text);
    return 'saved';
  }
  const url = URL.createObjectURL(new Blob([text], { type: options.mime }));
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    try { link.click(); } finally { link.remove(); }
  } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
  return 'download';
}

export async function selectNativeBackup(): Promise<string | null> {
  const { open } = await import('@tauri-apps/plugin-dialog');
  const { readTextFile, stat } = await import('@tauri-apps/plugin-fs');
  const path = await open({
    title: 'Import Wealthflow backup',
    multiple: false,
    directory: false,
    filters: backupFilters(),
  });
  if (!path) return null;
  const metadata = await stat(path);
  if (metadata.size > MAX_BACKUP_BYTES) throw new Error('Choose a Wealthflow JSON backup smaller than 5 MB.');
  return readTextFile(path);
}
