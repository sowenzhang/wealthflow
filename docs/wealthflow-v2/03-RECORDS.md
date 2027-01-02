# Records, migration and recovery

## Boundaries

Keep React, TypeScript, idb, Zod and decimal.js. Extract the current plan-specific portion of src/App.tsx into a Planning workspace. Move shared backup, help and worker coordination above the workspace switch. Gate SetupGuide and account next actions on Planning being active. Keep mounted drafts or lift draft state. A plan parsing error must leave an independently valid ledger readable. Preserve src/domain/plan.ts and the schedule engine.

## Proposed ledger contracts

| Record | Required | Additional |
|---|---|---|
| Transaction | id, localDate, type, amount, categoryId for non-transfers, tagIds, revision, createdAt, updatedAt | note, accountId, originalExpenseId, occurrenceId, splitGroupId |
| Category | id, name, kind (income or expense), archived | display order |
| Tag | id, name, kind (trip, project, vehicle, general), archived | startDate, endDate |
| Preference | key, value | last workspace, active trip, backup reminder |
| Expectation (later) | id, nominalDate, type, amount, state | linked transaction, planning reference, recurrence source |

Use opaque IDs and canonical positive USD decimal strings with two fractional digits. Validate Gregorian YYYY-MM-DD in local time, UTC timestamps for edits, and exact arithmetic with shared money helpers. Reject zero, negative amounts, non-finite values, unsupported precision, dangling references and duplicate tag IDs. Normalize a simple input such as 5 to 5.00. No eval. Use a bounded decimal addition parser for calculator input. An archived category remains visible on historical entries. Restrict new assignment. Refunds use expense categories and reduce costs on their posting date. Transfers carry no expense category. No placeholder accounts.

## Database upgrade

Current src/storage/repository.ts opens wealthflow at version 1 and stores plans under baseline. Centralize connection/version handling. For version 2 create missing transactions, categories, tags, preferences and metadata stores in the upgrade transaction. Keep plans unchanged. Handle both oldVersion 0 and 1. Seed stable defaults only on creation. Index localDate, categoryId and multiEntry tagIds. Add expectations in its own later version. Validate against the actual checkout before selecting version numbers.

Close stale connections on versionchange. On blocked upgrade tell users to save and close other tabs. Never delete a database to recover. Use row revisions checked inside read-write transactions, plus a dataset generation marker invalidated by restore. Keep the existing plan conflict checks. Use atomic writes for splits and linked edits. Reject stale edits visibly with the draft preserved. Only announce saved after transaction.done. If storage fails or runs out, keep the draft and offer export. Avoid unsaved data in URLs, telemetry, error reports or caches.

## Backup contract

The backup reader accepts version 1 plan-only backups. Version 2 uses an envelope with format wealthflow-backup, backupVersion, exportedAt, calculationVersion, explicit included sections, optional plan and ledger payload. Include categories, tags, transactions, expectations when present and portable preferences. Exclude per-device UI state. Use a consistent snapshot. Use browser file pickers and downloads. The former 5 MiB application limit has been removed; whole-document processing still depends on device memory and JavaScript string limits. Test large backups on web paths. Do not silently truncate or allow successful export of a file the same version cannot reopen.

Validate every section and reference before mutation. Preview counts, dates and exactly what will be replaced. Offer a pre-restore export and require explicit replacement confirmation. A missing section means leave untouched. An explicit empty section requires a clear deletion warning. Restore selected sections atomically in one database transaction after checking concurrent edits. Invalidate stale editors. Failed imports must leave both workspaces intact. Refresh state only after commit. Never merge by fuzzy merchant/date matching.

Offer CSV as a secondary transaction export with proper quoting and spreadsheet formula injection safeguards. JSON remains the recovery format. Explain that a plain JSON file contains private data. Remind users to keep a separate protected copy and test it in a fresh profile. Local storage does not isolate people sharing a browser profile.

## Automatic Folder Backup (planned)

The owner requested a first-class, opt-in feature with **encrypted backups required
from its first release**. It is not implemented. Existing manual exports remain
unencrypted JSON. The app must not select a directory without a user gesture or
send backups to a service. A user-selected folder may itself be synchronized by
third-party software; that is an external disclosure and is not device sync or
a guarantee of successful cloud upload.

Investigate a versioned, authenticated encrypted backup format and restore flow,
passphrase recovery warnings, secure key lifecycle, and independent review before
implementation. Forgotten passphrases may make backups unrecoverable. Do not
silently downgrade to plaintext. Directory access is a progressive enhancement:
detect `showDirectoryPicker` in a secure context, save a selected handle only
where supported, recheck permissions and request renewed access from a user
action. Unsupported or denied access keeps manual export available. Background
backups cannot be promised when the app is closed, permission is absent, or the
browser suspends it.

Proposed retention is a latest backup, daily snapshots for 30 days and monthly
snapshots kept indefinitely, using a distinct encrypted extension. Define when
snapshots are captured, how multiple tabs or devices avoid overwrites, safe
write/verification and pruning order, and behavior on disk-full, interrupted
writes and sync conflicts before implementing. Never delete the last verified
recovery copy after a failed write. Test offline restore, wrong passphrases,
corruption, permission revocation, conflicts and large-file memory limits.

References: [Chrome File System Access API](https://developer.chrome.com/docs/capabilities/web-apis/file-system-access)
and [MDN directory picker](https://developer.mozilla.org/en-US/docs/Web/API/Window/showDirectoryPicker).
