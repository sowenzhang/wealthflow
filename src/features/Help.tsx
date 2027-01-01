import { useEffect, useRef } from 'react';

export function Help({ onReturn, returnLabel = 'Back to your workspace' }: { onReturn: () => void; returnLabel?: string }) {
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    heading.current?.focus({ preventScroll: true });
  }, []);

  return <article className="help-page" aria-labelledby="help-title">
    <button type="button" className="text-button" onClick={onReturn}>{returnLabel}</button>
    <div className="help-intro">
      <h1 id="help-title" ref={heading} tabIndex={-1}>A guide to Wealthflow</h1>
      <p>Keep manual household records separate from your savings projections.</p>
    </div>
    <section aria-labelledby="help-about">
      <h2 id="help-about">What Wealthflow is</h2>
      <p>Wealthflow has independent Bookkeeping and Savings Plan workspaces. Record income, expenses,
        refunds and transfers by hand in Bookkeeping; use categories and optional tags to explain context.
        Savings Plan keeps its own schedules, scenarios and contribution-only forecast.</p>
      <ul>
        <li><strong>Bookkeeping:</strong> see monthly income, expenses after refunds and recorded net. Transfers do not change these totals.</li>
        <li><strong>Savings Plan:</strong> compare your scheduled contributions with a target you choose and see projected balances.</li>
        <li><strong>Wealth Flow:</strong> see where a month’s recorded money went, and where the saved plan would send it. Both sides always add up to the same total.</li>
      </ul>
    </section>
    <section aria-labelledby="help-boundaries">
      <h2 id="help-boundaries">What it is not</h2>
      <ul>
        <li><strong>Not an account connection.</strong> Entries are manual; there are no bank links,
          statement imports, synchronization or automatic categorization.</li>
        <li><strong>Not a bank or brokerage connection.</strong> It does not sync accounts,
          move money, or place trades. Schedules describe your plan; you arrange real transfers and
          purchases separately.</li>
        <li><strong>Not financial advice or a market prediction.</strong> It does not recommend
          investments, guarantee returns, or decide a universal savings target.</li>
        <li><strong>Not a full retirement planner.</strong> It does not model taxes, fees,
          dividends, distributions, or retirement benefits.</li>
      </ul>
    </section>
    <section aria-labelledby="help-use">
      <h2 id="help-use">How to use it</h2>
      <ol className="help-steps">
        <li><strong>Record activity in Bookkeeping.</strong> Choose an amount, type and category.
          Add several amounts with +, for example 12.50+8.75. The local date defaults to today; change it for backdated entries.
          Tags are optional. They are only added for you while you turn on trip mode, and you can untick the trip tag on any entry.
          Edit, repeat, split or delete entries later, and undo a recent deletion or split.</li>
        <li><strong>Review spending.</strong> Select a category bar or tag to filter the month. The month totals stay the same, and a
          filter summary shows the subset. Trip totals include every date, so bookings made before travel still count. Calendar shows
          each day and a day-by-category table; Yearly Review shows recorded net for each month and whether income is confirmed.
          Rename or archive categories and tags in Backup &amp; settings; past entries keep their totals. Deleting a tag removes it from its entries without changing any amounts.</li>
        <li><strong>Look ahead with Monthly Forecast.</strong> Add expected income and bills with their schedule, then enter everyday spending still to
          come (or a monthly target). Record the actual amount, match an entry you already recorded, or skip a month; a recorded or matched
          item stops counting as expected. Tick both confirmations and enter spending to see a full projection; until then it is a
          partial estimate. The projection is a spending estimate, not a bank balance.</li>
        <li><strong>See Wealth Flow.</strong> Wealth Flow draws a month’s income and net refunds on the left and category spending on the right.
          A remainder or an unfunded difference balances the two sides; transfers are left out. Select any row to see the entries behind it
          or open them in the ledger. Planned shows the saved plan’s month: only spendable money newly moved to savings counts as new saving.
          You can also estimate an essential reserve from months you choose; it is copied to Savings Plan only after you review it, and can be undone.</li>
        <li><strong>Use Savings Plan separately.</strong> Add the accounts and schedules needed for
          your projection. Bookkeeping does not require an account or a valid forecast.</li>
        <li><strong>Add Income Sources.</strong> Enter your usual take-home pay and paydays. Use
          Adjust forecast paycheck to change one occurrence in the projection. It does not record a ledger entry
          or update Monthly Forecast, and future usual pay is unchanged.</li>
        <li><strong>Plan Transfers.</strong> Choose the source, destination, amount, and cadence
          for each savings transfer. You can also link a transfer to every paycheck.</li>
        <li><strong>Add Recurring Investments if you invest.</strong> Enter asset reference prices and any
          existing holdings, then choose the funding account, destination, amount, timing, and
          fractional or whole-unit purchases. A buy from already-funded brokerage cash is not
          counted as a second savings contribution.</li>
        <li><strong>Review Projection.</strong> Choose a horizon and destination. Review
          balances, contribution rate, estimated holdings, and funding warnings. Expand the
          details or exact tables to understand the results.</li>
        <li><strong>Adjust and compare.</strong> In Backup &amp; settings, optionally enter your
          contribution target, minimum cash buffer, and monthly essential-expense reserve.
          Explore a scenario to try changes without altering your saved plan until you explicitly
          apply them.</li>
      </ol>
      <p className="field-help">Switching workspaces keeps unfinished editors in this session.
        Projections use saved Savings Plan inputs only; reload discards unsaved drafts and unapplied scenarios.</p>
    </section>
    <section className="help-note" aria-labelledby="help-assumptions">
      <h2 id="help-assumptions">Read forecasts as estimates, not promises</h2>
      <p>The default is contribution-only: manual asset prices stay fixed, with no assumed market
        growth. Hypothetical returns are optional and entered by you; they change both future purchase
        prices and ending values.</p>
      <p>Recorded net is spending-based and does not predict a bank balance. Without an essential-expense
        reserve, remaining Savings Plan income is <strong>unallocated before living
        expenses</strong>, not safe to spend. With a reserve, it is an estimate after that allowance,
        not a guarantee. Check negative-cash, buffer, and unfunded-purchase warnings even when your
        contribution target is met. Starting balances are manual snapshots, not live bank balances.</p>
    </section>
    <section aria-labelledby="help-privacy">
      <h2 id="help-privacy">Your data stays local. Keep a backup.</h2>
      <p>No login, analytics, bank links, financial uploads, or required market feeds. The installed
        native app works offline from first launch; the production web app can reopen offline after
        its app files have been installed.</p>
      <p>Use Backup &amp; settings to export a versioned JSON backup regularly and to move records
        between installations. Restoring replaces only the sections listed in the backup after
        confirmation; it does not merge. Browser profiles and native installations do not sync.
        Clearing browser or app data, uninstalling, or losing a device can remove your records. Local storage and backup files are
        not encrypted by Wealthflow; keep backups private.</p>
      <p>To help troubleshoot, Wealthflow keeps a private activity log on this device: what you did
        (for example added or deleted an entry) and what went wrong, with the reason. It holds no
        amounts, names or notes; an amount in an error shows only whether it was positive or negative.
        It is kept for 3 days by default, is not included in backups and is never sent anywhere. Change
        how long it is kept, view it, download it or turn it off under Backup &amp; settings → Activity log.</p>
    </section>
    <button type="button" className="secondary" onClick={onReturn}>{returnLabel}</button>
  </article>;
}
