import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { createLedgerRepository } from '../src/storage/ledgerRepository';
import type { PlanRepository } from '../src/storage/repository';

function untouchedPlanningRepository(): PlanRepository {
  return {
    load: vi.fn(async () => undefined),
    save: vi.fn(async () => {}),
    replace: vi.fn(async () => {}),
  };
}

describe('account-free bookkeeping workspace', () => {
  it('opens directly to the ledger without loading a plan or showing account setup', async () => {
    const user = userEvent.setup();
    const repository = untouchedPlanningRepository();
    const ledgerRepository = createLedgerRepository(crypto.randomUUID());
    render(<App repository={repository} ledgerRepository={ledgerRepository} initialWorkspace="bookkeeping" today="2027-01-15" />);

    expect(await screen.findByRole('heading', { name: 'Bookkeeping' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Bookkeeping' })).toHaveAttribute('aria-current', 'page');
    await screen.findByLabelText('Amount (USD)');
    expect(screen.getByRole('button', { name: 'Save entry' })).toBeDisabled();
    await user.type(await screen.findByLabelText('Amount (USD)'), '1.00');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save entry' })).toBeEnabled());
    expect(screen.queryByText(/Set up accounts/)).not.toBeInTheDocument();
    expect(repository.load).not.toHaveBeenCalled();
  });

  it('saves exact cents once per submit and updates the recorded monthly net', async () => {
    const user = userEvent.setup();
    const repository = createLedgerRepository(crypto.randomUUID());
    render(<App repository={untouchedPlanningRepository()} ledgerRepository={repository} initialWorkspace="bookkeeping" today="2027-01-15" />);
    await screen.findByRole('heading', { name: 'Bookkeeping' });

    const amount = await screen.findByLabelText('Amount (USD)');
    await user.type(amount, '0.10{Enter}{Enter}');
    await waitFor(() => { expect(amount).toBeEnabled(); expect(amount).toHaveValue(''); });
    await user.type(amount, '0.20{Enter}');
    expect(await within(screen.getByLabelText('January 2027 recorded totals')).findByText('$0.30')).toBeInTheDocument();
    expect((await repository.load()).transactions).toHaveLength(2);
  });

  it('keeps a backdated entry in its actual month and offers a link to view that month', async () => {
    const user = userEvent.setup();
    const repository = createLedgerRepository(crypto.randomUUID());
    render(<App repository={untouchedPlanningRepository()} ledgerRepository={repository} initialWorkspace="bookkeeping" today="2027-02-01" />);
    await screen.findByRole('heading', { name: 'Bookkeeping' });

    await user.type(await screen.findByLabelText('Amount (USD)'), '12.25');
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2027-01-31' } });
    await user.click(screen.getByRole('button', { name: 'Save entry' }));
    expect(await screen.findByRole('button', { name: 'View January 2027' })).toBeInTheDocument();
    expect((await repository.load()).transactions[0].localDate).toBe('2027-01-31');
    await user.click(screen.getByRole('button', { name: 'View January 2027' }));
    expect(await screen.findByText('January 2027 entries')).toBeInTheDocument();
  });

  it('edits, deletes, and undoes an entry without requiring a plan', async () => {
    const user = userEvent.setup();
    const repository = createLedgerRepository(crypto.randomUUID());
    render(<App repository={untouchedPlanningRepository()} ledgerRepository={repository} initialWorkspace="bookkeeping" today="2027-01-15" />);
    await screen.findByRole('heading', { name: 'Bookkeeping' });
    await user.type(await screen.findByLabelText('Amount (USD)'), '18.50');
    await user.type(screen.getByLabelText('Description (optional)'), 'Synthetic lunch');
    await user.click(screen.getByRole('button', { name: 'Save entry' }));

    const row = await within(await screen.findByRole('list', { name: 'January 2027 entries' })).findByRole('listitem');
    await user.click(within(row).getByRole('button', { name: 'Edit Synthetic lunch' }));
    await user.clear(screen.getByLabelText('Amount (USD)'));
    await user.type(screen.getByLabelText('Amount (USD)'), '19.50');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await within(screen.getByRole('list', { name: 'January 2027 entries' })).findByText('−$19.50')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete Synthetic lunch' }));
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(await within(await screen.findByRole('list', { name: 'January 2027 entries' })).findByText('−$19.50')).toBeInTheDocument();
    expect((await repository.load()).transactions).toHaveLength(1);
  });

  it('clears an unsaved new-entry draft back to today', async () => {
    const user = userEvent.setup();
    render(<App repository={untouchedPlanningRepository()} ledgerRepository={createLedgerRepository(crypto.randomUUID())}
      initialWorkspace="bookkeeping" today="2027-01-15" />);
    await screen.findByRole('heading', { name: 'Bookkeeping' });
    await user.type(await screen.findByLabelText('Amount (USD)'), '4.00');
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2027-01-02' } });
    await user.click(await screen.findByRole('button', { name: 'Clear draft' }));
    expect(screen.getByLabelText('Amount (USD)')).toHaveValue('');
    expect(screen.getByLabelText('Date')).toHaveValue('2027-01-15');
    expect(screen.queryByRole('button', { name: 'Clear draft' })).not.toBeInTheDocument();
  });

  it('offers quick dates, drops a stale entry error on switching views, and returns to capture from the Bookkeeping tab', async () => {
    const user = userEvent.setup();
    render(<App repository={untouchedPlanningRepository()} ledgerRepository={createLedgerRepository(crypto.randomUUID())}
      initialWorkspace="bookkeeping" today="2027-03-01" />);
    await screen.findByLabelText('Amount (USD)');
    await user.click(screen.getByRole('button', { name: 'Yesterday' }));
    expect(screen.getByLabelText('Date')).toHaveValue('2027-02-28');
    expect(screen.getByText(/Not today/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Today' }));
    expect(screen.queryByText(/Not today/)).not.toBeInTheDocument();

    await user.type(screen.getByLabelText('Amount (USD)'), '-5{Enter}');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Calendar' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Bookkeeping' }));
    await waitFor(() => expect(screen.getByLabelText('Amount (USD)')).toHaveFocus());
  });

  it('keeps hidden imported metadata when an entry is edited', async () => {
    const user = userEvent.setup();
    const repository = createLedgerRepository(crypto.randomUUID());
    const categoryId = (await repository.load()).categories.find((category) => category.name === 'Dining')!.id;
    await repository.createTransaction({
      id: 'imported-entry', localDate: '2027-01-15', type: 'expense', amount: '8.00', categoryId, tagIds: [],
      note: 'Imported dinner', accountId: 'synthetic-account', splitGroupId: 'synthetic-split',
      createdAt: '2027-01-15T12:00:00.000Z', updatedAt: '2027-01-15T12:00:00.000Z',
    });
    render(<App repository={untouchedPlanningRepository()} ledgerRepository={repository} initialWorkspace="bookkeeping" today="2027-01-15" />);
    await user.click(await screen.findByRole('button', { name: 'Edit Imported dinner' }));
    await user.clear(screen.getByLabelText('Amount (USD)'));
    await user.type(screen.getByLabelText('Amount (USD)'), '9.00');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(async () => expect((await repository.load()).transactions[0]).toMatchObject({
      amount: '9.00', accountId: 'synthetic-account', splitGroupId: 'synthetic-split',
    }));
  });
});
