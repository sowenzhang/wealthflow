import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { createPlanRepository } from '../src/storage/repository';
import { syntheticPlan } from './fixtures';
import { openSection, openSettings } from './ui-helpers';

async function setup() {
  const baseline = syntheticPlan();
  const repository = createPlanRepository(crypto.randomUUID());
  await repository.save(baseline);
  render(<App repository={repository} today={baseline.asOfDate} />);
  await screen.findByRole('complementary', { name: 'Forecast results' });
  return { baseline, repository };
}

describe('chart-adjacent exploration controls', () => {
  it('saves a selected horizon without changing other assumptions or losing an income draft', async () => {
    const user = userEvent.setup();
    const { baseline, repository } = await setup();
    await openSection(user, 'Income Sources');
    await user.click(screen.getByRole('button', { name: 'Add income' }));
    await user.type(screen.getByLabelText('Income name'), 'Synthetic retained draft');
    await user.selectOptions(screen.getByLabelText('Projection horizon'), '3');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Projection horizon saved'));
    const saved = await repository.load();
    expect(saved).toEqual({ ...baseline, settings: { ...baseline.settings, projectionMonths: 3 } });
    expect(screen.getByLabelText('Income name')).toHaveValue('Synthetic retained draft');
    await openSection(user, 'Projection');
    expect(screen.getByText('Feb 1, 2028 to Apr 30, 2028')).toBeInTheDocument();
    await openSection(user, 'Income Sources');
    expect(screen.getByLabelText('Income name')).toHaveValue('Synthetic retained draft');
    await openSettings(user);
    expect(screen.getByLabelText('Forecast length')).toHaveValue('3');
  });

  it('does not overwrite a settings draft and re-enables exploration after discard', async () => {
    const user = userEvent.setup();
    const { baseline, repository } = await setup();
    await openSettings(user);
    await user.type(screen.getByLabelText('Plan name'), ' unsaved');
    expect(screen.getByLabelText('Projection horizon')).toBeDisabled();
    expect(screen.getByText('Save or discard settings changes to change the horizon.')).toBeInTheDocument();
    expect(await repository.load()).toEqual(baseline);
    await user.click(screen.getByRole('button', { name: 'Discard settings changes' }));
    expect(screen.getByLabelText('Projection horizon')).toBeEnabled();
    await user.selectOptions(screen.getByLabelText('Projection horizon'), '6');
    await waitFor(() => expect(screen.getByLabelText('Forecast length')).toHaveValue('6'));
    expect((await repository.load())?.displayName).toBe(baseline.displayName);
  });

  it('keeps the saved horizon and shows an inline error when persistence fails', async () => {
    const user = userEvent.setup();
    const { baseline, repository } = await setup();
    vi.spyOn(repository, 'save').mockRejectedValue(new Error('Synthetic storage failure'));
    await user.selectOptions(screen.getByLabelText('Projection horizon'), '3');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save changes');
    expect(screen.getByLabelText('Projection horizon')).toHaveValue('12');
    expect(screen.getByLabelText('Projection horizon')).toHaveAttribute('aria-describedby', 'projection-error');
    expect(await repository.load()).toEqual(baseline);
  });

  it('opens a scenario in one action, moves focus, and preserves unapplied comparison work', async () => {
    const user = userEvent.setup();
    const { baseline, repository } = await setup();
    await user.click(screen.getByRole('button', { name: 'Explore scenario' }));
    const summary = screen.getByText('Explore a scenario', { selector: 'summary', exact: false });
    expect(summary).toHaveFocus();
    await waitFor(() => expect(summary.closest('details')).toHaveAttribute('open'));
    await user.clear(screen.getByLabelText('Scenario amount (USD)'));
    await user.type(screen.getByLabelText('Scenario amount (USD)'), '250');
    await user.click(screen.getByRole('button', { name: 'Update scenario comparison' }));
    expect(screen.getByRole('region', { name: 'Scenario comparison' })).toBeInTheDocument();
    await user.click(summary);
    await user.click(screen.getByRole('button', { name: 'Explore scenario' }));
    expect(screen.getByLabelText('Scenario amount (USD)')).toHaveValue('250');
    expect(await repository.load()).toEqual(baseline);
  });

  it('surfaces funding risk before the chart and focuses its detailed warning on request', async () => {
    const user = userEvent.setup();
    await setup();
    const warning = screen.getByRole('button', { name: 'Cash shortfall details' });
    const chart = screen.getByRole('img', { name: /cumulative balance projection/ });
    expect(warning.compareDocumentPosition(chart) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await user.click(warning);
    expect(screen.getByRole('heading', { name: 'Check funding' })).toHaveFocus();
  });

  it('keeps explanations and exact samples behind clearly labelled details', async () => {
    const user = userEvent.setup();
    await setup();
    expect(screen.getByRole('slider', { name: 'Projection sample', hidden: true })).not.toBeVisible();
    expect(screen.getByText(/Monthly closing samples, not daily balances/)).not.toBeVisible();
    expect(screen.getByText(/No fees, taxes, dividends or cash interest/)).not.toBeVisible();
    expect(screen.getByText('Projected spendable cash goes below zero.')).not.toBeVisible();
    expect(screen.getByRole('button', { name: 'Cash shortfall details' })).toBeVisible();
    await user.click(screen.getByText('How this projection works', { selector: 'summary' }));
    expect(screen.getByText(/Monthly closing samples, not daily balances/)).toBeVisible();
    await user.click(screen.getByText('Inspect monthly balances', { selector: 'summary' }));
    expect(screen.getByRole('slider', { name: 'Projection sample' })).toBeVisible();
  });
});
