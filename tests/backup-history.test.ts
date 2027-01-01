import { describe, expect, it } from 'vitest';
import { readBackupHistory, writeBackupHistory } from '../src/platform/backupHistory';

describe('device backup history', () => {
  it('retains the scope and distinguishes requested browser downloads from confirmed file saves', () => {
    const name = crypto.randomUUID();
    expect(readBackupHistory(name)).toEqual({});
    const requested = { at: '2027-01-01T10:00:00.000Z', scope: 'combined', result: 'download' } as const;
    writeBackupHistory(name, requested);
    expect(readBackupHistory(name)).toEqual({ download: requested });
    const saved = { ...requested, scope: 'plan', result: 'saved' } as const;
    writeBackupHistory(name, saved);
    expect(readBackupHistory(name)).toEqual({ saved, download: requested });
  });

  it('reports corrupt metadata instead of claiming a successful backup', () => {
    const name = crypto.randomUUID();
    localStorage.setItem(`wealthflow.last-backup.${name}`, '{"saved":{"scope":"combined"}}');
    expect(() => readBackupHistory(name)).toThrow('invalid');
  });
});
