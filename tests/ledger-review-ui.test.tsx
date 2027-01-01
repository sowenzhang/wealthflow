import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { createLedgerRepository, type LedgerRepository } from '../src/storage/ledgerRepository';
import type { PlanRepository } from '../src/storage/repository';

const planning = (): PlanRepository => ({ load: vi.fn(async () => undefined), save: vi.fn(async () => {}), replace: vi.fn(async () => {}) });

async function seeded() {
  const repository = createLedgerRepository(crypto.randomUUID());
  const { categories } = await repository.load();
  const id = (name: string) => categories.find((category) => category.name === name)!.id;
  await repository.createTag({ id: 'tag-trip', name: 'Synthetic trip', kind: 'trip', archived: false });
  const add = (entryId: string, localDate: string, amount: string, category: string, note: string, tagIds: string[] = []) =>
    repository.createTransaction({
      id: entryId, localDate, type: 'expense', amount, categoryId: id(category), tagIds, note,
      createdAt: '2027-01-01T00:00:00.000Z', updatedAt: '2027-01-01T00:00:00.000Z',
    });
  await add('e1', '2027-01-05', '40.00', 'Groceries', 'Synthetic groceries');
  await add('e2', '2027-01-09', '25.00', 'Dining', 'Synthetic trip dinner', ['tag-trip']);
  await add('e3', '2027-01-09', '10.00', 'Dining', 'Synthetic coffee');
  return { repository, id };
}

function renderApp(repository: LedgerRepository) {
  return render(<App repository={planning()} ledgerRepository={repository} initialWorkspace="bookkeeping" today="2027-01-15" />);
}

const entries = () => screen.findByRole('list', { name: 'January 2027 entries' });

describe('bookkeeping review (B2)', () => {
  it('adds a calculator expression and saves the exact total', async () => {
    const user = userEvent.setup();
    const repository = createLedgerRepository(crypto.randomUUID());
    renderApp(repository);
    const amount = await screen.findByLabelText('Amount (USD)');
    await user.type(amount, '12.50+15');
    expect(screen.getByText('Total $27.50')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save entry' }));
    await waitFor(async () => expect((await repository.load()).transactions.map((entry) => entry.amount)).toEqual(['27.50']));
  });

  it('filters by category bar, reconciles the subset, and clears filters without changing month totals', async () => {
    const user = userEvent.setup();
    const { repository } = await seeded();
    renderApp(repository);
    await user.click(await screen.findByRole('button', { name: /^Dining: \$35\.00/ }));
    const list = await entries();
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText(/Showing 2 of 3 entries/)).toBeInTheDocument();
    expect(within(screen.getByLabelText('January 2027 recorded totals')).getByText('$75.00')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(within(await entries()).getAllByRole('listitem')).toHaveLength(3);
  });

  it('excludes a trip tag and shows the trip total across all dates', async () => {
    const user = userEvent.setup();
    const { repository } = await seeded();
    renderApp(repository);
    const leaveOut = await screen.findByRole('group', { name: 'Leave out' });
    await user.click(within(leaveOut).getByLabelText('Synthetic trip'));
    expect(within(await entries()).queryByText('Synthetic trip dinner')).not.toBeInTheDocument();
    expect(screen.getByText(/Filtered net expenses/).textContent).toContain('$50.00');
    expect(screen.getByText(/\$25\.00 all dates/)).toBeInTheDocument();
  });

  it('repeats an entry into the form for today without saving it', async () => {
    const user = userEvent.setup();
    const { repository } = await seeded();
    renderApp(repository);
    await user.click(await screen.findByRole('button', { name: 'Repeat Synthetic coffee' }));
    expect(screen.getByLabelText('Amount (USD)')).toHaveValue('10.00');
    expect(screen.getByLabelText('Date')).toHaveValue('2027-01-15');
    expect(screen.getByRole('button', { name: 'Save entry' })).toBeInTheDocument();
    expect((await repository.load()).transactions).toHaveLength(3);
  });

  it('splits an entry exactly and undoes the split', async () => {
    const user = userEvent.setup();
    const { repository, id } = await seeded();
    renderApp(repository);
    await user.click(await screen.findByRole('button', { name: 'Split Synthetic groceries' }));
    const save = screen.getByRole('button', { name: 'Save split' });
    expect(save).toBeDisabled();
    await user.clear(screen.getByLabelText('Amount (USD)', { selector: '#split-amount-0' }));
    await user.type(screen.getByLabelText('Amount (USD)', { selector: '#split-amount-0' }), '30');
    await user.type(screen.getByLabelText('Amount (USD)', { selector: '#split-amount-1' }), '10');
    fireEvent.change(screen.getByLabelText('Category', { selector: '#split-category-1' }), { target: { value: id('Dining') } });
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);
    await waitFor(async () => {
      const parts = (await repository.load()).transactions.filter((entry) => entry.splitGroupId);
      expect(parts.map((entry) => entry.amount).sort()).toEqual(['10.00', '30.00']);
    });
    expect((await repository.load()).transactions.some((entry) => entry.id === 'e1')).toBe(false);
    await user.click(await screen.findByRole('button', { name: 'Undo split' }));
    await waitFor(async () => {
      const restored = (await repository.load()).transactions;
      expect(restored).toHaveLength(3);
      expect(restored.find((entry) => entry.id === 'e1')?.amount).toBe('40.00');
    });
  });

  it('tags new entries during trip mode and lets the user untick it', async () => {
    const user = userEvent.setup();
    const { repository } = await seeded();
    renderApp(repository);
    await user.click(await screen.findByRole('button', { name: 'Start trip mode' }));
    expect(await screen.findByText(/this entry will be tagged Synthetic trip/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Amount (USD)'), '7.00');
    await user.click(screen.getByRole('button', { name: 'Save entry' }));
    await waitFor(async () => expect((await repository.load()).transactions.find((entry) => entry.amount === '7.00')?.tagIds).toEqual(['tag-trip']));

    await user.type(screen.getByLabelText('Amount (USD)'), '8.00');
    await user.click(within(screen.getByRole('group', { name: 'Tags (optional)' })).getByLabelText('Synthetic trip'));
    await user.click(screen.getByRole('button', { name: 'Save entry' }));
    await waitFor(async () => expect((await repository.load()).transactions.find((entry) => entry.amount === '8.00')?.tagIds).toEqual([]));
  });

  it('drills from a calendar day and from the year view into the ledger', async () => {
    const user = userEvent.setup();
    const { repository } = await seeded();
    renderApp(repository);
    await user.click(await screen.findByRole('button', { name: 'Calendar' }));
    await user.click(await screen.findByRole('button', { name: /: net expenses \$35\.00, 2 entries$/ }));
    const list = await screen.findByRole('list', { name: /9 entries$/ });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: 'Yearly Review' }));
    expect(await screen.findByRole('heading', { name: '2027 recorded and projected net' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'January 2027' }));
    expect(within(await entries()).getAllByRole('listitem')).toHaveLength(3);
  });

  it('renames and archives a category from settings while keeping totals', async () => {
    const user = userEvent.setup();
    const { repository, id } = await seeded();
    renderApp(repository);
    await screen.findByRole('list', { name: 'January 2027 entries' });
    await user.click(screen.getByRole('button', { name: 'Backup & settings' }));
    await user.click(await screen.findByRole('button', { name: 'Rename Dining' }));
    const input = screen.getByLabelText('New name for Dining');
    await user.clear(input);
    await user.type(input, 'Eating out');
    await user.click(screen.getByRole('button', { name: 'Save name' }));
    await user.click(await screen.findByRole('button', { name: 'Archive Eating out' }));
    await waitFor(async () => expect((await repository.load()).categories.find((category) => category.id === id('Dining'))).toMatchObject({
      name: 'Eating out', archived: true,
    }));
    expect((await repository.load()).transactions).toHaveLength(3);
  });

  it('permanently deletes a tag after confirmation without changing entry amounts', async () => {
    const user = userEvent.setup();
    const { repository } = await seeded();
    renderApp(repository);
    await screen.findByRole('list', { name: 'January 2027 entries' });
    await user.click(screen.getByRole('button', { name: 'Backup & settings' }));
    await user.click(await screen.findByRole('button', { name: 'Delete Synthetic trip' }));
    const confirm = screen.getByRole('group', { name: 'Delete Synthetic trip' });
    expect(within(confirm).getByText(/removed from 1 entry/)).toBeInTheDocument();
    await user.click(within(confirm).getByRole('button', { name: 'Keep tag' }));
    expect((await repository.load()).tags).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Delete Synthetic trip' }));
    await user.click(screen.getByRole('button', { name: 'Delete permanently' }));
    await waitFor(async () => expect((await repository.load()).tags).toEqual([]));
    const entriesAfter = (await repository.load()).transactions;
    expect(entriesAfter.map((entry) => entry.amount).sort()).toEqual(['10.00', '25.00', '40.00']);
    expect(entriesAfter.every((entry) => entry.tagIds.length === 0)).toBe(true);
    expect(await screen.findAllByText(/Tag Synthetic trip deleted and removed from 1 entry/)).not.toHaveLength(0);
  });

  it('keeps an open edit draft and a split draft when a tag is deleted or the view changes', async () => {
    const user = userEvent.setup();
    const { repository } = await seeded();
    renderApp(repository);
    await user.click(await screen.findByRole('button', { name: 'Edit Synthetic trip dinner' }));
    const amount = screen.getByLabelText('Amount (USD)');
    await user.clear(amount);
    await user.type(amount, '26.00');
    await user.click(screen.getByRole('button', { name: 'Backup & settings' }));
    await user.click(await screen.findByRole('button', { name: 'Delete Synthetic trip' }));
    await user.click(screen.getByRole('button', { name: 'Delete permanently' }));
    await waitFor(async () => expect((await repository.load()).tags).toEqual([]));
    await user.click(screen.getByRole('button', { name: 'Back to Bookkeeping' }));
    expect(await screen.findByLabelText('Amount (USD)')).toHaveValue('26.00');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(async () => expect((await repository.load()).transactions.find((entry) => entry.id === 'e2')).toMatchObject({ amount: '26.00', tagIds: [] }));

    await user.click(await screen.findByRole('button', { name: 'Split Synthetic groceries' }));
    await user.type(screen.getByLabelText('Amount (USD)', { selector: '#split-amount-1' }), '10');
    await user.click(screen.getByRole('button', { name: 'Calendar' }));
    await user.click(screen.getByRole('button', { name: 'Ledger' }));
    expect(await screen.findByLabelText('Amount (USD)', { selector: '#split-amount-1' })).toHaveValue('10');
  });

  it('keeps transfer tags when a transfer is edited', async () => {
    const user = userEvent.setup();
    const repository = createLedgerRepository(crypto.randomUUID());
    await repository.load();
    await repository.createTag({ id: 'tag-move', name: 'Synthetic move', kind: 'general', archived: false });
    await repository.createTransaction({
      id: 't1', localDate: '2027-01-06', type: 'transfer', amount: '50.00', tagIds: ['tag-move'], note: 'Synthetic transfer',
      createdAt: '2027-01-01T00:00:00.000Z', updatedAt: '2027-01-01T00:00:00.000Z',
    });
    renderApp(repository);
    await user.click(await screen.findByRole('button', { name: /^Edit Synthetic transfer/ }));
    const amount = screen.getByLabelText('Amount (USD)');
    await user.clear(amount);
    await user.type(amount, '55.00');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(async () => expect((await repository.load()).transactions[0]).toMatchObject({ amount: '55.00', tagIds: ['tag-move'] }));
  });

  it('explains instead of splitting an entry that replaces an expected item', async () => {
    const user = userEvent.setup();
    const { repository, id } = await seeded();
    await repository.saveExpectation({
      id: 'weekly-food', name: 'Synthetic food run', type: 'expense', amount: '40.00', categoryId: id('Groceries'),
      recurrence: { type: 'monthly', anchorDate: '2027-01-05', weekendPolicy: 'none', day: 5 }, skippedDates: [],
      revision: 1, createdAt: '2027-01-01T00:00:00.000Z', updatedAt: '2027-01-01T00:00:00.000Z',
    }, 'create');
    const groceries = (await repository.load()).transactions.find((entry) => entry.id === 'e1')!;
    await repository.linkTransaction('e1', groceries.revision, JSON.stringify(['weekly-food', '2027-01-05']));
    renderApp(repository);
    await user.click(await screen.findByRole('button', { name: 'Split Synthetic groceries' }));
    expect(await screen.findByText(/Unlink it in Monthly Forecast before splitting it/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save split' })).not.toBeInTheDocument();
  });
});
