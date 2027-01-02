# Publish through MiniBreaks

## Recommended deployment

The owner reports that https://wealthflow.minibreaks.io/ is live, with a link from MiniBreaks. Serve the static production build with public pages at `/` and `/manual-expense-tracker/`, privacy guidance at `/privacy/`, and the application at `/app/`. The expense-tracker page opens Bookkeeping within the same app; it is not itself part of the app's offline scope. The public home page links to the app manifest and offers installation; when a prompt is unavailable or accepted it opens `/app/` so its offline assets can be prepared. Allow crawlers to read the app's `noindex` directive; the sitemap lists only public pages. No ongoing developer process, account service or financial API is required. Keep development and production data separate. Deployment alone does not establish that the checks below have been completed.

**Outstanding verification:** although the application no longer imposes a 5 MiB backup limit, export and restore still process whole documents in memory. Full-capacity recovery on constrained devices has not been demonstrated. Local preview and simulated browser tests are not evidence of physical-device installation or production server-log privacy.

## Preparation status

- **Blocked:** verify full-capacity export and atomic restore across browser file paths and constrained devices. Synthetic IndexedDB and local Chromium regressions exercise 100,000 entries and a backup larger than 100 MiB; other browsers and physical devices remain unverified. Run the larger browser case with `WEALTHFLOW_LARGE_BACKUP=1`.
- **Local log privacy:** activity records use predefined categories rather than storing exception text, stacks or numeric details. Upgrading deletes older activity entries that could contain private text; retention settings and financial records are preserved. Activity timestamps remain sensitive, and logs should be reviewed before sharing.
- **Local checks:** the browser smoke suite uses production builds on localhost, covering manifest assets, offline reload and edits, backup/restore, two-profile isolation, an update with an unsaved draft and a two-build offline recovery rehearsal. These are automated Chromium checks, not a live-host or device certification.
- **Still required on the dedicated HTTPS host:** DNS/TLS and ownership; HTTP redirect, correct MIME and missing-file behavior, CSP and frame restrictions; release caching, asset retention and rollback; parent-domain cookie and network/server-log inspection; a clean-profile migration and recovery rehearsal; physical Windows browser, Android browser and iPhone browser installation/offline/update checks. Confirm distribution rights and dependency notices. Do not deploy until separately authorized.

A subdomain has its own origin for browser storage and service workers. A path under minibreaks.io shares that origin with other same-origin pages. Worker scope controls routing, not storage isolation. Keep MiniBreaks analytics, login cookies, ads, embeds and third-party scripts out of the finance app. Audit parent-domain cookies. If isolation cannot be maintained, choose a separate site. A subdomain does not protect against a compromised Wealthflow release.

## Build and release checklist

1. Use the Node version in README. Run npm ci, npm test, npm run lint, npm run build and npm run test:smoke. Serve the complete dist directory, including icons, worker, Workbox assets and web manifest. Inspect the actual output names. Never serve project source, test fixtures, backups or environment files.
2. Provision DNS and a valid HTTPS certificate. Redirect HTTP to HTTPS. Use a dedicated static host or Nginx virtual host. Serve the complete build rooted at `dist`, including `/app/`, `/privacy/`, `/sw.js` and `/sitemap.xml`, with correct MIME types. Missing scripts must return 404. The app worker is scoped to `/app/`; test deep links before introducing history routes.
3. Revalidate HTML, worker and manifest on each visit. Cache content-hashed files long term. Publish assets before switching HTML and worker, retain older assets for active clients. Keep user-confirmed updates. Avoid mixing incompatible worker, DB and app versions. Stage releases with synthetic data. Do not downgrade the database by deleting local state.
4. Use self-hosted assets. Test a restrictive Content Security Policy allowing the required same-origin resources and workers. Block framing, objects and unnecessary network destinations. Inspect actual browser and worker requests, including update checks. Keep any hosting logs minimal. A static host still receives normal page requests. Never advertise anonymity or encrypted storage without evidence.
5. Test a clean visit, installation where offered, offline cold start, entry, backup, restore, refresh and a new release. Check Windows Edge or Chrome, Android Chrome and iPhone Safari or Home Screen separately. Report device-specific limitations. A preview build is insufficient evidence of a live deployment.

## Daily use and migration

For testing, npm run build followed by npm run preview serves a local production build. Open `/app/` at the displayed URL and wait under Backup & settings for “Offline reopening ready”. The development server deliberately disables the worker. The published site needs an initial successful online visit. Install when offered or bookmark the site. Reconnect for updates or if offline assets disappear.

Before moving, export from the original browser profile and exact old URL, including scheme and port. Keep a protected copy. Open the new HTTPS origin, check the restore preview and import into a clean profile. Compare record counts, month totals, tags, balances and planned results. Reopen offline before retiring the old location. Avoid editing two independent copies. The web app and an installed PWA in a different storage context may have separate data. No automatic device sync. Do not use private browsing for durable records.

Moving from `/` to `/app/` on the same origin retains IndexedDB and localStorage. Existing root-scoped workers need a user-confirmed update to the compatibility worker at `/sw.js`; keep old hashed assets available for open tabs. Then open `/app/` online and verify the data and offline readiness. Rehearse this with a disposable old installation before release; an installed shortcut may still open the public page and may need reinstalling.

Suggested first-run notice: “Your entries stay in this browser profile. Anyone using this profile may see them. Export a backup before clearing site data, moving devices or changing browsers. We cannot recover a lost local ledger.”

## References

* Repository [README](https://github.com/sowenzhang/wealthflow/blob/main/README.md), [web build](https://github.com/sowenzhang/wealthflow/blob/main/vite.config.ts), [worker UI](https://github.com/sowenzhang/wealthflow/blob/main/src/features/OfflineSupport.tsx), [backup contract](https://github.com/sowenzhang/wealthflow/blob/main/src/storage/backup.ts).
* MDN [installation](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Installing), [service workers](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers), [origin storage and eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria).
