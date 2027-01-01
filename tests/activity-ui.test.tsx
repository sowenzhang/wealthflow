import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { createActivityLog } from '../src/storage/activityLog';
import { createLedgerRepository } from '../src/storage/ledgerRepository';
import type { PlanRepository } from '../src/storage/repository';

const planRepository = (): PlanRepository => ({ load: vi.fn(async () => undefined), save: vi.fn(async () => {}), replace: vi.fn(async () => {}) });

describe('activity log (settings third level)', () => {
  it('records adds, deletes and failures without amounts or names, and is reached from Backup & settings', async () => {
    const user = userEvent.setup();
    const ledgerRepository = createLedgerRepository(crypto.randomUUID());
    const activityLog = createActivityLog(crypto.randomUUID());
    const create = ledgerRepository.createTransaction.bind(ledgerRepository);
    let failNext = false;
    ledgerRepository.createTransaction = async (transaction) => {
      if (failNext) { failNext = false; throw new TypeError('Cannot store "Synthetic lunch" of $18.50'); }
      return create(transaction);
    };
    render(<App repository={planRepository()} ledgerRepository={ledgerRepository} activityLog={activityLog} initialWorkspace="bookkeeping" today="2027-01-15" />);
    await screen.findByRole('heading', { name: 'Bookkeeping' });

    await user.type(await screen.findByLabelText('Amount (USD)'), '18.50');
    await user.type(screen.getByLabelText('Description (optional)'), 'Synthetic lunch');
    await user.click(screen.getByRole('button', { name: 'Save entry' }));
    await user.click(await screen.findByRole('button', { name: 'Delete Synthetic lunch' }));
    await screen.findByRole('button', { name: 'Undo' });

    failNext = true;
    await user.type(screen.getByLabelText('Amount (USD)'), '18.50');
    await user.type(screen.getByLabelText('Description (optional)'), 'Synthetic lunch');
    await user.click(screen.getByRole('button', { name: 'Save entry' }));
    expect(await screen.findByText(/Cannot store/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Backup & settings' }));
    expect(screen.getByLabelText('Keep activity for')).toHaveValue('3');
    expect(screen.queryByRole('list', { name: /activity/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'View activity log' }));
    expect(await screen.findByRole('heading', { name: 'Activity log' })).toHaveFocus();

    const page = screen.getByRole('article', { name: 'Activity log' });
    expect(await within(page).findAllByText('Add an entry')).toHaveLength(2);
    expect(within(page).getByText('Delete an entry')).toBeInTheDocument();
    expect(within(page).getByText('TypeError: Cannot store “…” of [positive number]')).toBeInTheDocument();
    expect(within(page).getByText(/type: expense · amount: positive/)).toBeInTheDocument();
    expect(page.textContent).not.toMatch(/18\.50|Synthetic/);

    await user.click(within(page).getByRole('button', { name: /^Problems/ }));
    expect(within(page).queryByText('Delete an entry')).not.toBeInTheDocument();
    expect(within(page).getByText('Error')).toBeInTheDocument();

    await user.click(within(page).getByRole('button', { name: 'Back to Backup & settings' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'View activity log' })).toHaveFocus());
  });
});
