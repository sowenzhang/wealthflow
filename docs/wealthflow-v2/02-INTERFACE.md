# Interface specification

Use the proportions of a printed financial statement with a fast keyboard editor. Keep the wordmark and the v2 palette throughout, including icons, focus states, chart series and the PWA manifest.

## Visual system

| Role | Value | Use |
|---|---|---|
| Paper | #FAF9F6 | Canvas |
| Ink | #191D29 | Text and primary numbers |
| Secondary | #51596C | Labels and supporting text |
| Rule | #D7D9E1 | Dividers |
| Cobalt | #2549BD | Primary action, focus, selected item |
| Rust | #A23D25 | Negative values with minus signs and labels |

Use system sans for controls, Georgia or a local serif for month titles, and tabular numerals for amounts. Use 16 px inputs, 14–16 px table text, 32–42 px month title, 4 px button corners, 44 px touch targets. Prefer whitespace and hairline rules. Avoid dashboard tile grids, gradient backgrounds, decorative icons, giant empty onboarding panels, floating shadows and oversized rounded panels. No downloaded fonts.

Public preview screenshots sit around the hero with explicit demo labels so they are not mistaken for live controls. Clicking a preview opens a centered, keyboard-accessible viewer with zoom and Escape support; links open the screenshot directly without JavaScript. Keep motion minimal and respect reduced-motion preferences. The app and privacy page offer explicit routes back to the public website.

## Desktop

At wide widths, center a maximum 1280 px work area. Keep the wordmark, workspace switch and backup action in one thin header. Put month navigation and view choice on the next line. Follow with a single ruled strip for recorded income, net expenses and recorded net. Show projected net separately only with sufficient inputs.

Use about two thirds of available width for the ledger and one third for category bars and trip controls. Show the capture row above recent transactions. Align signed amounts right. Selecting a category filters the rows and shows its subtotal. Keep overall month totals labeled and unchanged. Distinguish a filtered subset from the complete month.

Enter saves once after validation, announces the result and returns focus to Amount. A held key or double click cannot duplicate the write. Escape dismisses suggestions before closing a draft. Keep the selected batch date visible. Changing month must never silently assign a transaction to a different date. Save a backdated entry into its real month, then offer to view it. Preserve drafts across workspace switches. Provide edit, repeat, split and undo with accessible names.

## Small screens and accessibility

Below 760 px use a single column. Put amount and category first, expand date, text and tags on demand, and keep monthly totals visible without covering the keyboard. Make complete information reachable at 320 px and 200% zoom. Collapse the sidebar below the list. No hover dependency. Show text and signs alongside color. Provide a keyboard-operable table alternative to every diagram. Use real labels, visible focus, reduced motion and a polite save status. Validate contrast and screen reader order.

## Secondary views

* Monthly review ranks categories, compares the previous month and lets users exclude selected trips. Keep the excluded amount visible. A calendar provides daily totals and tap-to-edit. A matrix uses days as rows and categories as columns with drill-down into the same records. Do not imply the previous month's records are complete.
* Year view shows signed bars around zero and a table of all months. Label incomplete months, forecasts and missing data. Selecting a month opens the ledger.
* Planning retains its existing editors, scenarios and drafts. Existing account prompts only appear here. A shared Backup & settings page replaces the workspace view and lets users choose ledger or Planning controls; returning preserves drafts and restores keyboard focus.
* Trip dates are optional reference information. Reveal them only on request and explain that they do not restrict tagging purchases made outside the trip dates.
* Empty ledger shows the entry controls immediately. A failed write preserves input. Failed reads never show an apparently empty ledger ready to overwrite existing data. Show recovery instructions and backup controls.
