import { useEffect, useRef } from 'react';

export function Help({ onReturn }: { onReturn: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    heading.current?.focus({ preventScroll: true });
  }, []);

  return <article className="help-page" aria-labelledby="help-title">
    <button type="button" className="text-button" onClick={onReturn}>Back to your plan</button>
    <div className="help-intro">
      <h1 id="help-title" ref={heading} tabIndex={-1}>A guide to Wealthflow</h1>
      <p>Understand your savings plan, without tracking every expense.</p>
    </div>
    <section aria-labelledby="help-about">
      <h2 id="help-about">What Wealthflow is</h2>
      <p>Wealthflow is a personal savings and investment forecast tool. You enter your take-home pay,
        starting balances, savings transfers, and recurring investment purchases. It uses those schedules
        to help answer three questions:</p>
      <ul>
        <li><strong>Am I saving enough?</strong> Compare your contribution rate with a target you choose,
          and check projected cash balances and your optional cash buffer.</li>
        <li><strong>How much will I accumulate?</strong> See projected cash and holdings across your
          savings, brokerage, 529, and other savings destinations.</li>
        <li><strong>How much will I own?</strong> Estimate units or shares from recurring purchases
          using prices you enter.</li>
      </ul>
    </section>
    <section aria-labelledby="help-boundaries">
      <h2 id="help-boundaries">What it is not</h2>
      <ul>
        <li><strong>Not a budget or expense tracker.</strong> No transaction categories, receipts,
          bill tracking, or bank-statement imports.</li>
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
        <li><strong>Set up Accounts.</strong> Add the checking or spendable account that receives
          your pay, then your savings destinations. Enter beginning-of-day balances that match your
          projection start date. Set that date in Backup &amp; settings.</li>
        <li><strong>Add Income.</strong> Enter your usual take-home pay and paydays. Use
          Record paycheck when a deposit arrives to replace that occurrence with its actual amount
          and date, without changing future usual pay.</li>
        <li><strong>Plan Transfers.</strong> Choose the source, destination, amount, and cadence
          for each savings transfer. You can also link a transfer to every paycheck.</li>
        <li><strong>Add Purchases if you invest.</strong> Enter asset reference prices and any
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
      <p className="field-help">Setup guide gives a quick tour of the workspace. Switching tasks or
        opening this help page keeps unfinished editors in this session. Projections use saved inputs
        only; reload discards unsaved drafts and unapplied scenarios.</p>
    </section>
    <section className="help-note" aria-labelledby="help-assumptions">
      <h2 id="help-assumptions">Read forecasts as estimates, not promises</h2>
      <p>The default is contribution-only: manual asset prices stay fixed, with no assumed market
        growth. Hypothetical returns are optional and entered by you; they change both future purchase
        prices and ending values.</p>
      <p>Without an essential-expense reserve, remaining income is <strong>unallocated before living
        expenses</strong>, not safe to spend. With a reserve, it is an estimate after that allowance,
        not a guarantee. Check negative-cash, buffer, and unfunded-purchase warnings even when your
        contribution target is met. Starting balances are manual snapshots, not live bank balances.</p>
    </section>
    <section aria-labelledby="help-privacy">
      <h2 id="help-privacy">Your plan stays local. Keep a backup.</h2>
      <p>No login, analytics, bank links, financial uploads, or required market feeds. The installed
        native app works offline from first launch; the production web app can reopen offline after
        its app files have been installed.</p>
      <p>Use Backup &amp; settings to export a JSON backup regularly and to move a plan between
        installations. Restoring a backup replaces the current plan after confirmation; it does not
        merge. Browser profiles and native installations do not sync. Clearing browser or app data,
        uninstalling, or losing a device can remove your plan. Local storage and backup files are
        not encrypted by Wealthflow; keep backups private.</p>
    </section>
    <button type="button" className="secondary" onClick={onReturn}>Back to your plan</button>
  </article>;
}
