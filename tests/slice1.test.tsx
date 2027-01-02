import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { createEmptyPlan } from '../src/domain/plan';
import { createPlanRepository } from '../src/storage/repository';
import { syntheticPlan } from './fixtures';
import { openSection } from './ui-helpers';

describe('Slice 1 workflows', () => {
  it('reopens and focuses the next-paycheck shortcut after each cancellation without saving', async () => {
    const user = userEvent.setup();
    const repository = createPlanRepository(crypto.randomUUID());
    const baseline = syntheticPlan();
    await repository.save(baseline);
    render(<App repository={repository} today="2028-02-01" />);
    for (let attempt = 0; attempt < 3; attempt++) {
      await user.click(await screen.findByRole('button', { name: 'Adjust forecast paycheck' }));
      const amount = await screen.findByLabelText('Actual take-home pay (USD)');
      expect(amount).toHaveValue('3000.00');
      expect(amount).toHaveFocus();
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Adjust forecast paycheck' })).toBeEnabled());
    }
    expect(await repository.load()).toEqual(baseline);
  });

  it('creates account and income, records a paycheck, pauses/resumes, and persists across reload', async () => {
    const user = userEvent.setup();
    const databaseName = crypto.randomUUID();
    const repository = createPlanRepository(databaseName);
    await repository.save(createEmptyPlan('2027-07-01', 'slice1-fixture'));
    const { unmount } = render(<App repository={repository} today="2027-07-01" />);
    await user.click(await screen.findByRole('button', { name: 'Set up accounts' }));
    await user.click(screen.getByRole('button', { name: 'Add account' }));
    const accountName = screen.getByLabelText('Account name');
    expect(accountName).toHaveFocus();
    await user.type(accountName, 'Synthetic checking');
    await user.clear(screen.getByLabelText('Starting cash (USD)'));
    await user.type(screen.getByLabelText('Starting cash (USD)'), '1250.29');
    await user.click(screen.getByRole('button', { name: 'Save account' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Account saved');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add account' })).toHaveFocus());
    expect(within(screen.getByRole('region', { name: 'Accounts' })).getByText('$1,250.29')).toBeInTheDocument();
    await openSection(user, 'Income Sources');
    await user.click(screen.getByRole('button', { name: 'Add income' }));
    await user.type(screen.getByLabelText('Income name'), 'Synthetic salary');
    await user.type(screen.getByLabelText('Usual take-home pay (USD)'), '3000');
    expect(screen.getByText(/Next dates:/).closest('p')).toHaveTextContent('Jul 15, 2027');
    await user.click(screen.getByRole('button', { name: 'Save income schedule' }));
    const totals = () => within(screen.getByLabelText('Income totals for 2027-07'));
    await waitFor(() => expect(totals().getAllByText('$6,000.00')).toHaveLength(2));
    await user.click(screen.getByRole('button', { name: 'Adjust forecast paycheck Synthetic salary 2027-07-15' }));
    const actual = screen.getByLabelText('Actual take-home pay (USD)');
    expect(actual).toHaveValue('3000.00');
    expect(actual).toHaveFocus();
    await user.clear(actual);
    await user.type(actual, '3200');
    await user.click(screen.getByRole('button', { name: 'Save actual paycheck' }));
    await waitFor(() => expect(totals().getByText('$6,200.00')).toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit forecast paycheck Synthetic salary 2027-07-15' })).toHaveFocus());
    await user.click(screen.getByRole('button', { name: 'Pause Synthetic salary' }));
    await screen.findByRole('button', { name: 'Resume Synthetic salary' });
    expect(totals().getAllByText('$3,200.00')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Adjust forecast paycheck Synthetic salary 2027-07-31' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Resume Synthetic salary' }));
    await waitFor(() => expect(totals().getByText('$6,200.00')).toBeInTheDocument());
    const saved = await repository.load();
    expect(saved?.accounts[0].startingCashCents).toBe(125029);
    expect(saved?.paycheckActuals[0].amountCents).toBe(320000);
    expect(saved?.incomeSchedules[0].amountCents).toBe(300000);
    unmount();
    render(<App repository={createPlanRepository(databaseName)} today="2027-07-01" />);
    await user.click(await screen.findByRole('button', { name: 'Adjust forecast paycheck' }));
    expect(await screen.findByLabelText('Actual take-home pay (USD)')).toHaveValue('3000.00');
    expect(screen.getByText(/Scheduled for Jul 31, 2027/)).toBeInTheDocument();
  }, 15000);

  it('edits and reverts an actual without modifying future scheduled amounts', async () => {
    const user = userEvent.setup();
    const repository = createPlanRepository(crypto.randomUUID());
    await repository.save(syntheticPlan());
    render(<App repository={repository} today="2028-02-01" />);
    await openSection(user, 'Income Sources');
    await user.click(await screen.findByRole('button', { name: 'Edit forecast paycheck Income 2028-02-15' }));
    const amount = screen.getByLabelText('Actual take-home pay (USD)');
    await user.clear(amount);
    await user.type(amount, '3100');
    await user.click(screen.getByRole('button', { name: 'Save actual paycheck' }));
    await screen.findByRole('button', { name: 'Edit forecast paycheck Income 2028-02-15' });
    expect((await repository.load())?.paycheckActuals).toHaveLength(1);
    expect((await repository.load())?.paycheckActuals[0].amountCents).toBe(310000);
    await user.click(screen.getByRole('button', { name: 'Edit forecast paycheck Income 2028-02-15' }));
    await user.click(screen.getByRole('button', { name: 'Revert to planned' }));
    expect((await repository.load())?.paycheckActuals).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Confirm revert' }));
    await screen.findByRole('button', { name: 'Adjust forecast paycheck Income 2028-02-15' });
    expect((await repository.load())?.paycheckActuals).toEqual([]);
    expect((await repository.load())?.incomeSchedules[0].amountCents).toBe(300000);
  });

  it('edits account cash precisely and blocks deletion of an account referenced by income', async () => {
    const user = userEvent.setup();
    const repository = createPlanRepository(crypto.randomUUID());
    await repository.save(syntheticPlan());
    render(<App repository={repository} today="2028-02-01" />);
    await openSection(user, 'Accounts');
    await user.click(await screen.findByRole('button', { name: 'Edit account Spendable fixture' }));
    const amount = screen.getByLabelText('Starting cash (USD)');
    await user.clear(amount);
    await user.type(amount, '1000.001');
    await user.click(screen.getByRole('button', { name: 'Save account' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('at most two decimal');
    expect((await repository.load())?.accounts[0].startingCashCents).toBe(100000);
    await user.clear(amount);
    await user.type(amount, '1000.29');
    await user.click(screen.getByRole('button', { name: 'Save account' }));
    await screen.findByRole('status');
    expect((await repository.load())?.accounts[0].startingCashCents).toBe(100029);
    await user.click(screen.getByRole('button', { name: 'Delete account Spendable fixture' }));
    expect(screen.getByRole('heading', { name: 'Delete Spendable fixture?' })).toHaveFocus();
    expect(screen.getByText(/used by a schedule/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm delete account' })).not.toBeInTheDocument();
    expect((await repository.load())?.accounts).toHaveLength(2);
  });

  it('accepts properly grouped starting cash without accepting ambiguous or excessive amounts', async () => {
    const user = userEvent.setup();
    const repository = createPlanRepository(crypto.randomUUID());
    await repository.save(syntheticPlan());
    render(<App repository={repository} today="2028-02-01" />);
    await openSection(user, 'Accounts');
    await user.click(await screen.findByRole('button', { name: 'Edit account Spendable fixture' }));
    const amount = screen.getByLabelText('Starting cash (USD)');
    for (const invalid of ['12,34', '1,,234', '1,234.567', '90,071,992,547,409.92']) {
      await user.clear(amount);
      await user.type(amount, invalid);
      await user.click(screen.getByRole('button', { name: 'Save account' }));
      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect((await repository.load())?.accounts[0].startingCashCents).toBe(100000);
    }
    await user.clear(amount);
    await user.type(amount, '1,234.56');
    await user.click(screen.getByRole('button', { name: 'Save account' }));
    await waitFor(async () => expect((await repository.load())?.accounts[0].startingCashCents).toBe(123456));
    await user.click(screen.getByRole('button', { name: 'Edit account Spendable fixture' }));
    await user.clear(screen.getByLabelText('Starting cash (USD)'));
    await user.type(screen.getByLabelText('Starting cash (USD)'), '1,234');
    await user.click(screen.getByRole('button', { name: 'Save account' }));
    await waitFor(async () => expect((await repository.load())?.accounts[0].startingCashCents).toBe(123400));
  });

  it('edits a schedule and rejects an edit that would orphan a recorded paycheck', async () => {
    const user = userEvent.setup();
    const repository = createPlanRepository(crypto.randomUUID());
    await repository.save(syntheticPlan());
    render(<App repository={repository} today="2028-02-01" />);
    await openSection(user, 'Income Sources');
    await user.click(await screen.findByRole('button', { name: 'Edit income Income' }));
    await user.type(screen.getByLabelText('Income name'), 'Synthetic renamed income');
    const usual = screen.getByLabelText('Usual take-home pay (USD)');
    await user.clear(usual);
    await user.type(usual, '3500');
    await user.selectOptions(screen.getByLabelText('First monthly day'), '16');
    await user.click(screen.getByRole('button', { name: 'Save income schedule' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Revert the actual');
    expect((await repository.load())?.incomeSchedules[0].amountCents).toBe(300000);
    await user.selectOptions(screen.getByLabelText('First monthly day'), '15');
    await user.click(screen.getByRole('button', { name: 'Save income schedule' }));
    await screen.findByRole('button', { name: 'Edit income Synthetic renamed income' });
    expect((await repository.load())?.incomeSchedules[0].amountCents).toBe(350000);
    expect((await repository.load())?.paycheckActuals[0].amountCents).toBe(320000);
  });
});
