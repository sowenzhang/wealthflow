# What Wealthflow should help someone do

Open the app after dinner, enter a few purchases and see how the month changed. On the weekend, review which expenses were unusual. When planning a trip or changing a savings contribution, check which months could go negative and why.

## Product structure

| Workspace | First question | Default view | Prerequisite |
|---|---|---|---|
| Bookkeeping | What did I spend today? | Editable monthly ledger | None |
| Planning | Can I sustain my scheduled commitments? | Existing projection | Existing setup only within Planning |
| Flow | Where did income go and what could accumulate? | Actual month with a separate planned view | Actual entries or a plan, depending on view |

Ship Bookkeeping and Planning first. Introduce Flow as a third destination when its numbers reconcile. Leave unfinished navigation out of production. Share help, backup and settings. Returning users reopen their last working view. A pre-upgrade user with a saved plan lands in Planning once. A fresh install opens directly to the ledger. No compulsory tour, bank login, opening balance, or account placeholder.

## Daily decisions

* A category describes the purchase. A tag describes context. One expense has one category and zero or more tags. A restaurant meal can be Dining and part of Travel / Coast. Parking can be Transport with the same trip tag and a vehicle tag. Count each transaction once, even when several tags match.
* Start with Groceries, Dining, Housing, Home repairs, Utilities, Subscriptions, Transport, Lodging, Shopping, Health, Education, Entertainment, Pets, Insurance, Gifts, Rental property and Other. Offer Salary, Rental income and Other income separately. Let people rename, archive and restore. Keep frequent categories near the amount field.
* A trip is a named tag with kind Trip. It spans booking and travel dates. Offer a visible sticky trip with an end date and a clear action. Never tag unrelated expenses silently. A month filter uses transaction date. A trip report defaults to all dates and says so.
* Record a card purchase on the purchase date. Exclude the later card payment as a transfer. A mortgage payment can be tracked as a full household outflow. Its principal component cannot be inferred as a change in net worth.
* Routine entries need amount and category. Default the local date and expense type. Description, accounts and tags stay optional. Support a daily category total when detail is unnecessary. Explain that a combined total cannot later identify a trip portion without splitting it.

## Test the direction

Aim for a familiar purchase in five seconds after opening. Compare five synthetic purchases against the current spreadsheet, including a repeated merchant and a trip. If repeated input is slower, simplify focus order and defaults before adding analytics. If users misread unallocated money as savings, revise the label and diagram. A household relying on a false surplus could overcommit.

Defer budgets, advice, statement import, automatic categorization, synchronization and investments inferred from checkout data. Historical spreadsheet import needs explicit year validation, a text-number exception report and subtotal exclusion. Keep it separate from launch. Never ship personal records as sample data.
