import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { createLedgerRepository } from '../src/storage/ledgerRepository';
import type { PlanRepository } from '../src/storage/repository';

const planning = (): PlanRepository => ({ load: vi.fn(async () => undefined), save: vi.fn(async () => {}), replace: vi.fn(async () => {}) });

async function addExpected(user: ReturnType<typeof userEvent.setup>, name: string, type: 'income' | 'expense', amount: string, category: string, date: string) {
  const form = await screen.findByRole('form', { name: 'Add expected item' });
  await user.type(within(form).getByLabelText('Name'), name);
  await user.selectOptions(within(form).getByLabelText('Type'), type);
  await user.type(within(form).getByLabelText('Amount (USD)'), amount);
  await user.selectOptions(within(form).getByLabelText('Category'), category);
  await user.selectOptions(within(form).getByLabelText('Repeats'), 'monthly');
  fireEvent.change(within(form).getByLabelText('First date'), { target: { value: date } });
  await user.click(within(form).getByRole('button', { name: 'Add expected item' }));
  await waitFor(() => expect(screen.queryByRole('form', { name: 'Add expected item' })).not.toBeInTheDocument());
}

const result = () => screen.getByLabelText('January 2027 projection');

describe('bookkeeping outlook (B3)', () => {
  it('projects from expected items and an allowance, records an actual and undoes it', async () => {
    const user = userEvent.setup();
    const repository = createLedgerRepository(crypto.randomUUID());
    render(<App repository={planning()} ledgerRepository={repository} initialWorkspace="bookkeeping" today="2027-01-15" />);
    await user.click(await screen.findByRole('button', { name: 'Monthly Forecast' }));

    await addExpected(user, 'Synthetic paycheck', 'income', '1000', 'Salary', '2027-01-20');
    await user.click(screen.getByRole('button', { name: 'Add expected item' }));
    await addExpected(user, 'Synthetic rent', 'expense', '900', 'Housing', '2027-01-25');

    await user.type(screen.getByLabelText('Amount (USD)'), '150');
    await user.click(screen.getByRole('button', { name: 'Save everyday spending' }));
    await waitFor(() => expect(within(result()).getByText('Partial estimate').nextSibling?.textContent).toBe('−$50.00'));
    expect(screen.getByText(/Not a full projection yet/)).toBeInTheDocument();
    expect(screen.queryByText('Projected month', { selector: '.ledger-totals dt' })).not.toBeInTheDocument();

    await user.click(screen.getByLabelText('All expected income for this month is listed'));
    await user.click(screen.getByLabelText('All bills and scheduled expenses for this month are listed'));
    await waitFor(() => expect(screen.getByText(/Expected outflows exceed income by \$50\.00/)).toBeInTheDocument());
    expect(within(screen.getByLabelText('January 2027 recorded totals')).getByText('Projected month')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Record Synthetic rent/ }));
    const amount = screen.getByLabelText('Actual amount');
    await user.clear(amount);
    await user.type(amount, '880');
    await user.click(screen.getByRole('button', { name: 'Save entry' }));
    await waitFor(() => expect(within(result()).getByText('Projected month').nextSibling?.textContent).toBe('−$30.00'));
    const saved = (await repository.load()).transactions;
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ amount: '880.00', type: 'expense', note: 'Synthetic rent' });
    expect(saved[0].occurrenceId).toBeDefined();

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(within(result()).getByText('Projected month').nextSibling?.textContent).toBe('−$50.00'));
    expect((await repository.load()).transactions).toHaveLength(0);
  });
});
