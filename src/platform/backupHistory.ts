export type BackupHistory = { at: string; scope: 'ledger' | 'combined' | 'plan'; result: 'saved' | 'download' };
export type BackupHistoryRecords = { saved?: BackupHistory; download?: BackupHistory };

export function backupHistoryKey(databaseName: string) {
  return `wealthflow.last-backup.${databaseName}`;
}

export function readBackupHistory(databaseName: string): BackupHistoryRecords {
  const text = window.localStorage.getItem(backupHistoryKey(databaseName));
  if (!text) return {};
  const value: unknown = JSON.parse(text);
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('Backup history is invalid.');
  const records: BackupHistoryRecords = {};
  for (const result of ['saved', 'download'] as const) {
    const item: unknown = result === 'saved'
      ? ('saved' in value ? value.saved : undefined)
      : ('download' in value ? value.download : undefined);
    if (item === undefined) continue;
    if (typeof item !== 'object' || item === null || !('at' in item) || !('scope' in item) || !('result' in item) ||
        typeof item.at !== 'string' || !Number.isFinite(Date.parse(item.at)) ||
        (item.scope !== 'ledger' && item.scope !== 'combined' && item.scope !== 'plan') || item.result !== result) {
      throw new Error('Backup history is invalid.');
    }
    records[result] = { at: item.at, scope: item.scope, result };
  }
  return records;
}

export function writeBackupHistory(databaseName: string, value: BackupHistory) {
  let records: BackupHistoryRecords;
  try {
    records = readBackupHistory(databaseName);
  } catch {
    // A new export can replace unreadable metadata without changing financial records.
    records = {};
  }
  records[value.result] = value;
  window.localStorage.setItem(backupHistoryKey(databaseName), JSON.stringify(records));
}
