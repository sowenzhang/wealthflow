import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { createEmptyPlan, type Plan } from '../src/domain/plan';
import { createPlanRepository } from '../src/storage/repository';
import { parseBackup, serializeBackup } from '../src/storage/backup';
import { openSection, openSettings } from './ui-helpers';

function workspacePlan(): Plan {
  const plan = createEmptyPlan('2027-07-01', 'synthetic-workspace');
  plan.accounts = [
    { accountId: 'checking', name: 'Synthetic checking', kind: 'spendable', startingCashCents: 100000, snapshotDate: plan.asOfDate, startingHoldings: [] },
    { accountId: 'brokerage', name: 'Synthetic brokerage', kind: 'brokerage', startingCashCents: 0, snapshotDate: plan.asOfDate, startingHoldings: [] },
  ];
  plan.incomeSchedules = [{
    scheduleId: 'salary', label: 'Synthetic salary', targetAccountId: 'checking', amountCents: 300000, active: true, startDate: plan.asOfDate,
    recurrence: { type: 'semimonthly', anchorDate: plan.asOfDate, days: [15, 'last-day'], weekendPolicy: 'none' },
  }];
  return plan;
}

async function setup(plan = workspacePlan()) {
  const repository = createPlanRepository(crypto.randomUUID());
  await repository.save(plan);
  const rendered = render(<App repository={repository} today={plan.asOfDate} />);
  await screen.findByRole('complementary', { name: 'Forecast results' });
  return { repository, ...rendered };
}

describe('Slices 2/3 in a single workspace', () => {
  it('creates a payday transfer, manual asset, existing position and recurring buys with conserved totals', async () => {
    const user = userEvent.setup();
    const { repository, unmount } = await setup();
    await openSection(user, 'Transfers');
    await user.click(screen.getByRole('button', { name: 'Add transfer' }));
    await user.type(screen.getByLabelText('Amount (USD)'), '200');
    await user.selectOptions(screen.getByLabelText('To account'), 'brokerage');
    await user.click(screen.getByRole('button', { name: 'Save transfer' }));
    await waitFor(() => expect(within(screen.getByRole('complementary', { name: 'Forecast results' }))
      .getByText('Destination balances at end', { selector: 'dt' }).nextElementSibling).toHaveTextContent('$4,800.00'));
    await openSection(user, 'Recurring Investments');
    await user.click(screen.getByRole('button', { name: 'Add asset reference' }));
    await user.type(screen.getByLabelText('Asset ticker or name'), 'SYNTHETIC');
    await user.type(screen.getByLabelText('Manual price per unit (USD)'), '10');
    await user.click(screen.getByRole('button', { name: 'Save asset reference' }));
    await screen.findByRole('button', { name: 'Set starting position' });
    await user.click(screen.getByRole('button', { name: 'Set starting position' }));
    await user.clear(screen.getByLabelText('Starting units'));
    await user.type(screen.getByLabelText('Starting units'), '2');
    await user.click(screen.getByRole('button', { name: 'Save starting position' }));
    await screen.findByRole('button', { name: 'Add purchase' });
    await user.click(screen.getByRole('button', { name: 'Add purchase' }));
    await user.type(screen.getByLabelText('Amount (USD)'), '50');
    await user.clear(screen.getByLabelText('Schedule starts'));
    await user.type(screen.getByLabelText('Schedule starts'), '2027-07-16');
    await user.click(screen.getByText('Preview next dates & funding', { selector: 'summary' }));
    expect(await screen.findByText(/Jul 16, 2027: \$50.00 executed/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save purchase' }));
    const results = () => within(screen.getByRole('complementary', { name: 'Forecast results' }));
    await waitFor(() => expect(results().getByText('Destination balances at end', { selector: 'dt' })
      .nextElementSibling).toHaveTextContent('$4,820.00'));
    expect(results().getByText('6.67%', { selector: 'dd' })).toBeInTheDocument();
    await user.click(results().getByText('Investment units & values (1)', { selector: 'summary' }));
    expect(await results().findByText('Starting 2 + purchased 255 = ending 257 units')).toBeInTheDocument();
    expect(results().getByText('Executed principal $2,550.00 · ending value $2,570.00')).toBeInTheDocument();
    const saved = await repository.load();
    expect(saved?.transferSchedules[0].amountCents).toBe(20000);
    expect(saved?.purchaseSchedules[0].amountCents).toBe(5000);
    expect(saved?.accounts[1].startingHoldings[0].units).toBe('2');
    expect(saved?.assetReferences[0].annualPriceReturnPercent).toBe(0);
    expect(saved?.settings.useHypotheticalReturns).toBeUndefined();
    expect(parseBackup(serializeBackup(saved!, '2027-07-01T00:00:00.000Z'))).toEqual(saved);
    unmount();
    render(<App repository={repository} today="2027-07-01" />);
    await waitFor(() => expect(within(screen.getByRole('complementary', { name: 'Forecast results' }))
      .getByText('Destination balances at end', { selector: 'dt' }).nextElementSibling).toHaveTextContent('$4,820.00'));
  }, 15000);

  it('keeps unfinished fields and selected month across sections, without changing saved results', async () => {
    const user = userEvent.setup();
    const { repository } = await setup();
    expect(screen.getByRole('tab', { name: 'Projection' })).toHaveAttribute('aria-selected', 'true');
    await openSection(user, 'Income Sources');
    await user.clear(screen.getByLabelText('Income month'));
    await user.type(screen.getByLabelText('Income month'), '2027-08');
    await user.click(screen.getByRole('button', { name: 'Add income' }));
    await user.type(screen.getByLabelText('Income name'), 'Synthetic unfinished schedule');
    await user.type(screen.getByLabelText('Usual take-home pay (USD)'), '1234.56');
    await openSection(user, 'Accounts');
    expect(screen.getByRole('tab', { name: 'Income Sources' })).toHaveTextContent('draft kept');
    expect(screen.getByRole('complementary', { name: 'Forecast results' })).toBeInTheDocument();
    expect(within(screen.getByRole('complementary', { name: 'Forecast results' })).getByText('$72,000.00', { selector: 'dd' })).toBeInTheDocument();
    await openSection(user, 'Recurring Investments');
    await openSection(user, 'Projection');
    expect(screen.getByLabelText('Income name')).not.toBeVisible();
    expect(screen.getByRole('img', { name: 'All savings destinations: cumulative balance projection' })).toBeInTheDocument();
    await openSection(user, 'Income Sources');
    expect(screen.getByLabelText('Income name')).toHaveValue('Synthetic unfinished schedule');
    expect(screen.getByLabelText('Usual take-home pay (USD)')).toHaveValue('1234.56');
    expect(screen.getByLabelText('Income month')).toHaveValue('2027-08');
    expect((await repository.load())?.incomeSchedules).toHaveLength(1);
    expect(screen.getByText('Unsaved drafts are kept in their sections. Save to update these results.')).toBeInTheDocument();
  });

  it('supports arrow, Home and End tab navigation and puts the chart ahead of forecast details', async () => {
    const user = userEvent.setup();
    await setup();
    const projection = screen.getByRole('tab', { name: 'Projection' });
    projection.focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Accounts' })).toHaveFocus();
    expect(screen.getByRole('tabpanel', { name: 'Accounts' })).toBeVisible();
    await user.keyboard('{End}');
    expect(screen.getByRole('tab', { name: 'Recurring Investments' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(projection).toHaveFocus();
    expect(screen.getByRole('tabpanel', { name: 'Projection' })).toBeVisible();
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tab', { name: 'Recurring Investments' })).toHaveFocus();
    await user.keyboard('{Home}');
    expect(projection).toHaveFocus();
    const chart = screen.getByRole('img', { name: 'All savings destinations: cumulative balance projection' });
    const confidence = screen.getByRole('heading', { name: 'Am I saving enough?' });
    expect(chart.compareDocumentPosition(confidence) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows snapshot mismatch and only clears it after an explicit account-date correction', async () => {
    const user = userEvent.setup();
    const plan = workspacePlan();
    plan.accounts[1].snapshotDate = '2027-06-30';
    const { repository } = await setup(plan);
    expect(await screen.findByRole('alert')).toHaveTextContent('Align every account balance date');
    expect((await repository.load())?.accounts[1].snapshotDate).toBe('2027-06-30');
    await openSection(user, 'Accounts');
    await user.click(screen.getByRole('button', { name: 'Edit account Synthetic brokerage' }));
    await user.clear(screen.getByLabelText('Balance date'));
    await user.type(screen.getByLabelText('Balance date'), '2027-07-01');
    await user.click(screen.getByRole('button', { name: 'Save account' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect((await repository.load())?.accounts[1].snapshotDate).toBe('2027-07-01');
  });

  it('preserves a newly saved holding when an older account cash draft is saved later', async () => {
    const user = userEvent.setup();
    const plan = workspacePlan();
    plan.assetReferences = [{
      assetId: 'fund', identifier: 'SYNTHETIC', name: 'Synthetic fund', referencePriceCents: 1000,
      referenceDate: plan.asOfDate, annualPriceReturnPercent: 0, sharePrecision: 12,
    }];
    const { repository } = await setup(plan);
    await openSection(user, 'Accounts');
    await user.click(screen.getByRole('button', { name: 'Edit account Synthetic brokerage' }));
    await user.clear(screen.getByLabelText('Starting cash (USD)'));
    await user.type(screen.getByLabelText('Starting cash (USD)'), '100');
    await openSection(user, 'Recurring Investments');
    await user.click(screen.getByRole('button', { name: 'Set starting position' }));
    await user.clear(screen.getByLabelText('Starting units'));
    await user.type(screen.getByLabelText('Starting units'), '2');
    await user.click(screen.getByRole('button', { name: 'Save starting position' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Starting position saved'));
    await openSection(user, 'Accounts');
    expect(screen.getByLabelText('Starting cash (USD)')).toHaveValue('100');
    await user.click(screen.getByRole('button', { name: 'Save account' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Account saved'));
    expect((await repository.load())?.accounts[1]).toMatchObject({ startingCashCents: 10000, startingHoldings: [{ assetId: 'fund', units: '2' }] });
  });

  it('caps an unfunded buy and shows optional targets, reserves and buffers as independent assumptions', async () => {
    const user = userEvent.setup();
    const plan = workspacePlan();
    plan.accounts[1].startingCashCents = 7500;
    plan.assetReferences = [{
      assetId: 'fund', identifier: 'SYNTHETIC', name: 'Synthetic fund', referencePriceCents: 2000,
      referenceDate: plan.asOfDate, annualPriceReturnPercent: 0, sharePrecision: 12,
    }];
    const { repository } = await setup(plan);
    await openSection(user, 'Recurring Investments');
    await user.click(screen.getByRole('button', { name: 'Add purchase' }));
    await user.type(screen.getByLabelText('Amount (USD)'), '100');
    await user.selectOptions(screen.getByLabelText('Frequency'), 'once');
    await user.click(screen.getByRole('button', { name: 'Save purchase' }));
    const result = () => within(screen.getByRole('complementary', { name: 'Forecast results' }));
    await waitFor(() => expect(result().getByText('Destination balances at end', { selector: 'dt' })
      .nextElementSibling).toHaveTextContent('$75.00'));
    expect(result().getByText(/Purchase funding shortfall: \$25.00/)).toBeInTheDocument();
    expect(result().getByText('0%', { selector: 'dd' })).toBeInTheDocument();
    await openSettings(user);
    await user.type(screen.getByLabelText('Contribution target (%)'), '25');
    await user.type(screen.getByLabelText('Minimum cash per spendable account (USD)'), '1000');
    await user.type(screen.getByLabelText('Monthly essential reserve (USD)'), '3000');
    await user.click(screen.getByRole('button', { name: 'Save plan settings' }));
    await user.click(screen.getByRole('button', { name: 'Back to Savings Plan' }));
    await waitFor(() => expect(result().getByText('Projected spendable cash goes below zero.')).toBeInTheDocument());
    expect(result().getByText(/Below your 25% target/)).toBeInTheDocument();
    expect(result().getByText('At least one spendable account falls below your buffer.')).toBeInTheDocument();
    expect(result().getByText('Estimated remaining after essential reserve')).toBeInTheDocument();
    expect((await repository.load())?.settings.reserveAccountId).toBe('checking');
    expect((await repository.load())?.settings.useHypotheticalReturns).toBe(false);
  }, 10000);
});
