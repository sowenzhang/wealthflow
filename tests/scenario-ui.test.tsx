import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { ProjectionChart } from '../src/features/ProjectionChart';
import { createEmptyPlan, type Plan } from '../src/domain/plan';
import { planForecast } from '../src/domain/forecast';
import { createPlanRepository } from '../src/storage/repository';
import { openSection, openSettings } from './ui-helpers';

function fixture(): Plan {
  const plan = createEmptyPlan('2027-07-01', 'synthetic-scenario-ui');
  plan.settings.projectionMonths = 3;
  plan.accounts = [
    { accountId: 'checking', name: 'Synthetic checking', kind: 'spendable', startingCashCents: 1000000, snapshotDate: plan.asOfDate, startingHoldings: [] },
    { accountId: 'brokerage', name: 'Synthetic brokerage', kind: 'brokerage', startingCashCents: 100000, snapshotDate: plan.asOfDate, startingHoldings: [] },
    { accountId: 'hysa', name: 'Synthetic HYSA', kind: 'savings', startingCashCents: 0, snapshotDate: plan.asOfDate, startingHoldings: [] },
    { accountId: 'college', name: 'Synthetic 529', kind: '529', startingCashCents: 0, snapshotDate: plan.asOfDate, startingHoldings: [] },
  ];
  plan.assetReferences = [{
    assetId: 'fund', identifier: 'SYNTHETIC', name: 'Synthetic fund', referencePriceCents: 2000,
    referenceDate: plan.asOfDate, annualPriceReturnPercent: 0, sharePrecision: 12,
  }];
  plan.purchaseSchedules = [{
    scheduleId: 'buy', label: 'Synthetic weekly buy', fundingAccountId: 'brokerage', destinationAccountId: 'brokerage',
    assetId: 'fund', amountCents: 5000, fractionalShares: true, active: true, startDate: plan.asOfDate,
    recurrence: { type: 'weekly', anchorDate: '2027-07-02', weekendPolicy: 'none' },
  }];
  return plan;
}

async function setup(plan = fixture()) {
  const repository = createPlanRepository(crypto.randomUUID());
  await repository.save(plan);
  const rendered = render(<App repository={repository} today="2027-07-01" />);
  await screen.findByRole('complementary', { name: 'Forecast results' });
  return { repository, ...rendered };
}

async function updateScenario(user: ReturnType<typeof userEvent.setup>, amount = '100') {
  const summary = screen.getByText('Explore a scenario', { selector: 'summary', exact: false });
  if (!summary.closest('details')?.open) await user.click(summary);
  const input = await screen.findByLabelText('Scenario amount (USD)');
  await user.clear(input);
  await user.type(input, amount);
  await user.click(screen.getByRole('button', { name: 'Update scenario comparison' }));
  await waitFor(() => expect(screen.getByRole('region', { name: 'Scenario comparison' })).toBeInTheDocument());
}

describe('Slice 4 scenario workspace', () => {
  it.each([true, false])('compares both sides when a second-account purchase starts active=%s', async (initiallyActive) => {
    const user = userEvent.setup();
    const plan = fixture();
    plan.accounts.push({
      accountId: 'second-brokerage', name: 'Synthetic second brokerage', kind: 'brokerage',
      startingCashCents: 100000, snapshotDate: plan.asOfDate, startingHoldings: [],
    });
    plan.purchaseSchedules.push({
      ...plan.purchaseSchedules[0], scheduleId: 'second-buy', label: 'Synthetic monthly buy',
      fundingAccountId: 'second-brokerage', destinationAccountId: 'second-brokerage', active: initiallyActive,
      recurrence: { type: 'monthly', anchorDate: plan.asOfDate, day: 15, weekendPolicy: 'none' },
    });
    const { repository } = await setup(plan);
    await user.click(screen.getByText('Explore a scenario', { selector: 'summary' }));
    await user.selectOptions(screen.getByLabelText('Scenario schedule'), JSON.stringify(['purchase', 'second-buy']));
    await user.click(screen.getByLabelText('Schedule active in scenario'));
    await user.click(screen.getByRole('button', { name: 'Update scenario comparison' }));
    const comparison = within(screen.getByRole('region', { name: 'Scenario comparison' }));
    const row = comparison.getByRole('row', { name: /SYNTHETIC ending units.*Synthetic second brokerage/ });
    const cells = within(row).getAllByRole('cell');
    expect(cells[0]).toHaveTextContent(initiallyActive ? '7.500000' : '0.000000');
    expect(cells[1]).toHaveTextContent(initiallyActive ? '0.000000' : '7.500000');
    expect(comparison.getAllByRole('row', { name: /SYNTHETIC ending units/ })).toHaveLength(2);
    expect((await repository.load())?.purchaseSchedules[1].active).toBe(initiallyActive);
  });

  it('discards an accidental settings edit without saving or losing the unapplied scenario', async () => {
    const user = userEvent.setup();
    const { repository } = await setup();
    await updateScenario(user);
    const baseline = await repository.load();
    await openSettings(user);
    await user.type(screen.getByLabelText('Plan name'), ' accidental edit');
    await user.click(screen.getByRole('button', { name: 'Back to Savings Plan' }));
    expect(screen.getByRole('button', { name: 'Apply scenario to saved plan' })).toBeDisabled();
    await openSettings(user);
    await user.click(screen.getByRole('button', { name: 'Discard settings changes' }));
    expect(screen.getByLabelText('Plan name')).toHaveValue(baseline?.displayName);
    expect(screen.getByLabelText('Plan name')).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Back to Savings Plan' }));
    expect(screen.getByRole('button', { name: 'Apply scenario to saved plan' })).toBeEnabled();
    expect(screen.getByLabelText('Scenario amount (USD)')).toHaveValue('100');
    expect(await repository.load()).toEqual(baseline);
    expect(screen.queryByRole('button', { name: 'Discard settings changes' })).not.toBeInTheDocument();
  });

  it('J: previews, cancels confirmation, then applies only on explicit confirmation', async () => {
    const user = userEvent.setup();
    const { repository } = await setup();
    await updateScenario(user);
    expect((await repository.load())?.purchaseSchedules[0].amountCents).toBe(5000);
    const comparison = within(screen.getByRole('region', { name: 'Scenario comparison' }));
    const units = comparison.getByRole('row', { name: /SYNTHETIC ending units/ });
    expect(units).toHaveTextContent('32.500000');
    expect(units).toHaveTextContent('50.000000');
    await user.click(screen.getByRole('button', { name: 'Apply scenario to saved plan' }));
    expect(screen.getByRole('heading', { name: 'Apply this scenario?' })).toHaveFocus();
    expect((await repository.load())?.purchaseSchedules[0].amountCents).toBe(5000);
    await user.click(screen.getByRole('button', { name: 'Keep saved plan' }));
    expect((await repository.load())?.purchaseSchedules[0].amountCents).toBe(5000);
    await user.click(screen.getByRole('button', { name: 'Apply scenario to saved plan' }));
    await user.click(screen.getByRole('button', { name: 'Confirm apply scenario' }));
    await waitFor(async () => expect((await repository.load())?.purchaseSchedules[0].amountCents).toBe(10000));
    expect(screen.getByRole('button', { name: 'Apply scenario to saved plan' })).toBeDisabled();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Restart scenario from saved plan' })).toHaveFocus());
  });

  it('retains scenario work but blocks stale application after the saved baseline changes', async () => {
    const user = userEvent.setup();
    const { repository } = await setup();
    await updateScenario(user);
    await openSettings(user);
    await user.clear(screen.getByLabelText('Plan name'));
    await user.type(screen.getByLabelText('Plan name'), 'Synthetic updated baseline');
    await user.click(screen.getByRole('button', { name: 'Save plan settings' }));
    await user.click(screen.getByRole('button', { name: 'Back to Savings Plan' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('comparison is stale'));
    expect(screen.getByLabelText('Scenario amount (USD)')).toHaveValue('100');
    expect(screen.getByRole('button', { name: 'Apply scenario to saved plan' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Restart scenario from saved plan' }));
    expect(screen.getByLabelText('Scenario amount (USD)')).toHaveValue('50.00');
    expect((await repository.load())?.purchaseSchedules[0].amountCents).toBe(5000);
  });

  it('keeps the baseline and scenario intact when applying cannot be persisted', async () => {
    const user = userEvent.setup();
    const { repository } = await setup();
    await updateScenario(user);
    vi.spyOn(repository, 'save').mockRejectedValue(new Error('Storage full'));
    await user.click(screen.getByRole('button', { name: 'Apply scenario to saved plan' }));
    await user.click(screen.getByRole('button', { name: 'Confirm apply scenario' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save changes');
    expect((await repository.load())?.purchaseSchedules[0].amountCents).toBe(5000);
    expect(screen.getByLabelText('Scenario amount (USD)')).toHaveValue('100');
  });

  it('does not apply an older comparison while newer scenario field edits are pending', async () => {
    const user = userEvent.setup();
    const { repository, unmount } = await setup();
    await updateScenario(user);
    await user.clear(screen.getByLabelText('Scenario amount (USD)'));
    await user.type(screen.getByLabelText('Scenario amount (USD)'), '125');
    expect(screen.getByRole('button', { name: 'Apply scenario to saved plan' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Discard editor changes' }));
    expect(screen.getByLabelText('Scenario amount (USD)')).toHaveValue('100.00');
    unmount();
    render(<App repository={repository} today="2027-07-01" />);
    await screen.findByRole('complementary', { name: 'Forecast results' });
    await user.click(screen.getByText('Explore a scenario', { selector: 'summary' }));
    expect(screen.getByLabelText('Scenario amount (USD)')).toHaveValue('50.00');
    expect((await repository.load())?.purchaseSchedules[0].amountCents).toBe(5000);
  });

  it('applies hypothetical assumptions explicitly and refreshes clean settings without remounting plan editors', async () => {
    const user = userEvent.setup();
    const { repository } = await setup();
    await updateScenario(user);
    await user.click(screen.getByText('Scenario price assumptions', { selector: 'summary' }));
    await user.click(screen.getByLabelText('Use hypothetical returns in scenario'));
    const annual = screen.getByLabelText('Scenario annual price return (%)');
    await user.clear(annual);
    await user.type(annual, '5');
    await user.click(screen.getByRole('button', { name: 'Update scenario comparison' }));
    expect((await repository.load())?.settings.useHypotheticalReturns).toBeUndefined();
    await user.click(screen.getByRole('button', { name: 'Apply scenario to saved plan' }));
    await user.click(screen.getByRole('button', { name: 'Confirm apply scenario' }));
    await waitFor(async () => expect((await repository.load())?.settings.useHypotheticalReturns).toBe(true));
    expect((await repository.load())?.assetReferences[0].annualPriceReturnPercent).toBe(5);
    await openSettings(user);
    expect(screen.getByLabelText('Use my hypothetical asset returns')).toBeChecked();
  });

  it('keeps baseline editor drafts separate and blocks application until they are finished', async () => {
    const user = userEvent.setup();
    const { repository } = await setup();
    await updateScenario(user);
    await openSection(user, 'Accounts');
    await user.click(screen.getByRole('button', { name: 'Edit account Synthetic checking' }));
    expect(screen.getByRole('button', { name: 'Apply scenario to saved plan' })).toBeDisabled();
    expect(screen.getByText('Save or cancel your plan editors first; their drafts are not part of this scenario.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Apply scenario to saved plan' })).toBeEnabled());
    expect((await repository.load())?.purchaseSchedules[0].amountCents).toBe(5000);
  });

  it('starts an untouched scenario from the latest saved plan on its first opening', async () => {
    const user = userEvent.setup();
    await setup();
    await openSettings(user);
    await user.clear(screen.getByLabelText('Plan name'));
    await user.type(screen.getByLabelText('Plan name'), 'Synthetic new baseline');
    await user.click(screen.getByRole('button', { name: 'Save plan settings' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Plan settings saved'));
    await user.click(screen.getByRole('button', { name: 'Back to Savings Plan' }));
    await user.click(screen.getByText('Explore a scenario', { selector: 'summary' }));
    expect(screen.queryByText(/comparison is stale/)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Scenario amount (USD)')).toHaveValue('50.00');
    expect(screen.getByRole('button', { name: 'Apply scenario to saved plan' })).toBeDisabled();
  });
});

describe('accessible projection interpretation (M)', () => {
  it('inspects exact opening/monthly samples and clamps the selection when the horizon shrinks', async () => {
    const user = userEvent.setup();
    const plan = fixture();
    plan.settings.projectionMonths = 12;
    const { rerender } = render(<ProjectionChart plan={plan} forecast={planForecast(plan)} />);
    await user.click(screen.getByText('Inspect monthly balances', { selector: 'summary' }));
    const slider = screen.getByRole('slider', { name: 'Projection sample' });
    fireEvent.change(slider, { target: { value: '0' } });
    expect(slider).toHaveAttribute('aria-valuetext', 'Jul 1, 2027. Opening, before events. Saved total $1,000.00.');
    expect(screen.getByText(/Opening, before events · starting balance \+ net contributions \$1,000.00/)).toBeInTheDocument();
    fireEvent.change(slider, { target: { value: '12' } });
    const shorter = { ...plan, settings: { ...plan.settings, projectionMonths: 3 as const } };
    rerender(<ProjectionChart plan={shorter} forecast={planForecast(shorter)} />);
    expect(slider).toHaveValue('3');
    expect(slider).toHaveAttribute('aria-valuetext', 'Sep 30, 2027. Closing, after events. Saved total $1,000.00.');
  });

  it('provides named chart, per-destination selection and a keyboard-reachable table with exact values', async () => {
    const user = userEvent.setup();
    const plan = fixture();
    plan.settings.useHypotheticalReturns = true;
    plan.assetReferences[0].annualPriceReturnPercent = 12;
    render(<ProjectionChart plan={plan} forecast={planForecast(plan)} />);
    expect(screen.getByRole('img', { name: 'All savings destinations: cumulative balance projection' })).toBeInTheDocument();
    expect(screen.getByText('Saved starting balance + net contributions')).toBeInTheDocument();
    await user.click(screen.getByText('View balance table', { selector: 'summary' }));
    const table = await screen.findByRole('table');
    expect(within(table).getAllByText('Synthetic 529')).toHaveLength(4);
    expect(within(table).getAllByText('Synthetic HYSA')).toHaveLength(4);
    expect(within(table).getByRole('columnheader', { name: 'Holdings' })).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'Value change' })).toBeInTheDocument();
    screen.getByRole('region', { name: 'Projection table' }).focus();
    expect(screen.getByRole('region', { name: 'Projection table' })).toHaveFocus();
    await user.selectOptions(screen.getByLabelText('Chart destination'), 'brokerage');
    expect(screen.getByRole('img', { name: 'Synthetic brokerage: cumulative balance projection' })).toBeInTheDocument();
    expect(within(screen.getByRole('table')).queryByText('Synthetic 529')).not.toBeInTheDocument();
  });

  it('recovers the chart selection explicitly when an unreferenced destination is removed', async () => {
    const user = userEvent.setup();
    const plan = fixture();
    const { rerender } = render(<ProjectionChart plan={plan} forecast={planForecast(plan)} />);
    await user.selectOptions(screen.getByLabelText('Chart destination'), 'hysa');
    const next = { ...plan, accounts: plan.accounts.filter((account) => account.accountId !== 'hysa') };
    rerender(<ProjectionChart plan={next} forecast={planForecast(next)} />);
    expect(screen.getByLabelText('Chart destination')).toHaveValue('');
    expect(screen.getByText('The selected destination was removed. Showing all savings destinations.')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'All savings destinations: cumulative balance projection' })).toBeInTheDocument();
  });
});
