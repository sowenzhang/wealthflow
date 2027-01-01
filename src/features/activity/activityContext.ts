import { createContext, useContext } from 'react';
import { silentActivityLog, type ActivityLog, type RetentionDays } from '../../storage/activityLog';

export const ActivityLogContext = createContext<ActivityLog>(silentActivityLog);

export function useActivityLog() {
  return useContext(ActivityLogContext);
}

/** Plain-language names for logged events. Unknown events show their raw name. */
export const EVENT_LABELS: Record<string, string> = {
  'app.open': 'Open Wealthflow',
  'app.unknown': 'Other activity',
  'app.exception': 'Unexpected error',
  'app.unhandled-rejection': 'Unexpected error in a background task',
  'app.crash': 'A screen stopped working',
  'navigate.workspace': 'Switch workspace',
  'navigate.page': 'Open a page',
  'navigate.ledger-view': 'Change Bookkeeping view',
  'navigate.planning-tab': 'Change Savings Plan section',
  'navigate.flow-mode': 'Change Wealth Flow view',
  'ledger.load': 'Open the ledger',
  'entry.add': 'Add an entry',
  'entry.edit': 'Edit an entry',
  'entry.delete': 'Delete an entry',
  'entry.restore': 'Undo an entry deletion',
  'entry.split': 'Split an entry',
  'entry.split-undo': 'Undo a split',
  'income.confirm-zero': 'Confirm no income for a month',
  'category.save': 'Save a category',
  'tag.create': 'Create a tag',
  'tag.save': 'Change a tag',
  'tag.delete': 'Delete a tag',
  'trip.change': 'Change trip mode',
  'outlook.save': 'Save outlook inputs',
  'occurrence.record': 'Record an expected item',
  'occurrence.record-undo': 'Undo recording an expected item',
  'occurrence.link': 'Match an entry to an expected item',
  'occurrence.unlink': 'Unlink an entry from an expected item',
  'occurrence.skip': 'Skip or restore an expected date',
  'expectation.save': 'Save an expected item',
  'expectation.delete': 'Delete an expected item',
  'backup.export': 'Export a backup',
  'backup.inspect': 'Open a backup file',
  'backup.restore': 'Restore a backup',
  'plan.load': 'Open the plan',
  'plan.save': 'Save the plan',
  'plan.export': 'Export the plan',
  'plan.inspect': 'Open a plan backup file',
  'plan.restore': 'Restore a plan backup',
  'plan.reset': 'Reset the plan',
  'reserve.copy': 'Copy a reserve estimate to Savings Plan',
  'reserve.undo': 'Undo a reserve copy',
  'log.retention': 'Change how long the activity log is kept',
  'log.download': 'Download the activity log',
};

export const eventLabel = (event: string) => EVENT_LABELS[event] ?? event;

export const retentionLabel = (days: RetentionDays) => days === 0 ? 'Off' : days === 1 ? '1 day' : `${days} days`;
