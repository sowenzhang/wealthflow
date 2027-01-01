import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { createEmptyPlan, type Plan } from '../src/domain/plan';
import type { PlanRepository } from '../src/storage/repository';
import { syntheticPlan } from './fixtures';

function repositoryFor(initial = createEmptyPlan('2028-02-01', 'synthetic-onboarding')) {
  let saved: Plan = structuredClone(initial);
  const repository: PlanRepository = {
    load: vi.fn(async () => structuredClone(saved)),
    save: vi.fn(async (plan) => { saved = structuredClone(plan); }),
    replace: vi.fn(async (plan) => { saved = structuredClone(plan); }),
  };
  return repository;
}

beforeEach(() => localStorage.clear());

describe('first-run guidance', () => {
  it('replaces unusable results and dependent editors with account setup on every empty tab', async () => {
    const user = userEvent.setup();
    render(<App repository={repositoryFor()} today="2028-02-01" />);
    await user.click(await screen.findByRole('button', { name: 'Skip guide' }));
    expect(screen.getByText('Step 1 of 3: Set up accounts')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add account' })).toBeInTheDocument();
    for (const name of ['Projection', 'Income Sources', 'Transfers', 'Recurring Investments']) {
      await user.click(screen.getByRole('tab', { name }));
      const panel = screen.getByRole('tabpanel', { name });
      expect(within(panel).getByRole('heading', { name: 'Start with the account that receives your pay' })).toBeVisible();
      expect(screen.queryByRole('complementary', { name: 'Forecast results' })).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Persistent forecast context')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Add income' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Add transfer' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Add asset reference' })).not.toBeInTheDocument();
      expect(screen.queryByText('Total take-home income')).not.toBeVisible();
      await user.click(within(panel).getByRole('button', { name: 'Go to Accounts' }));
      expect(screen.getByRole('tab', { name: 'Accounts' })).toHaveFocus();
    }
  });

  it('advances setup only after saved input, and preserves drafts while using the guide', async () => {
    const user = userEvent.setup();
    const repository = repositoryFor();
    render(<App repository={repository} today="2028-02-01" />);
    await user.click(await screen.findByRole('button', { name: 'Skip guide' }));
    await user.click(screen.getByRole('button', { name: 'Add account' }));
    await user.type(screen.getByLabelText('Account name'), 'Synthetic checking');
    expect(screen.getByText('Step 1 of 3: Set up accounts')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Setup guide' }));
    await user.click(screen.getByRole('button', { name: 'Next tip' }));
    expect(screen.getByRole('tab', { name: 'Income Sources' })).toHaveAttribute('aria-selected', 'true');
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByLabelText('Account name')).toHaveValue('Synthetic checking');
    expect(repository.save).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Skip guide' }));
    await user.click(screen.getByRole('button', { name: 'Save account' }));
    expect(await screen.findByText('Step 2 of 3: Add income')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Set up income' }));
    await user.click(screen.getByRole('button', { name: 'Add income' }));
    await user.type(screen.getByLabelText('Income name'), 'Synthetic pay');
    await user.type(screen.getByLabelText('Usual take-home pay (USD)'), '1000');
    await user.click(screen.getByRole('button', { name: 'Save income schedule' }));
    expect(await screen.findByText('Step 3 of 3: Plan your savings')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add a savings destination' })).toBeInTheDocument();
  });

  it('shows four optional tips once, supports Escape and replay, and never changes the saved plan', async () => {
    const user = userEvent.setup();
    const repository = repositoryFor();
    const { unmount } = render(<App repository={repository} today="2028-02-01" />);
    const first = await screen.findByRole('dialog', { name: 'Start with your accounts' });
    expect(within(first).getByRole('heading')).toHaveFocus();
    for (const title of ['Add your take-home pay', 'Plan a savings transfer', 'See where your plan leads']) {
      await user.click(screen.getByRole('button', { name: 'Next tip' }));
      expect(screen.getByRole('dialog', { name: title })).toBeInTheDocument();
      expect(within(screen.getByRole('dialog')).getByRole('heading')).toHaveFocus();
    }
    await user.click(screen.getByRole('button', { name: 'Finish guide' }));
    expect(screen.getByRole('button', { name: 'Setup guide' })).toHaveFocus();
    expect(repository.save).not.toHaveBeenCalled();
    unmount();
    render(<App repository={repository} today="2028-02-01" />);
    await screen.findByRole('heading', { name: 'Your savings plan' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Setup guide' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Setup guide' })).toHaveFocus();
  });

  it('does not advance setup when the account cannot be saved', async () => {
    const user = userEvent.setup();
    const repository = repositoryFor();
    vi.mocked(repository.save).mockRejectedValue(new Error('Synthetic storage full'));
    render(<App repository={repository} today="2028-02-01" />);
    await user.click(await screen.findByRole('button', { name: 'Skip guide' }));
    await user.click(screen.getByRole('button', { name: 'Add account' }));
    await user.type(screen.getByLabelText('Account name'), 'Synthetic unsaved checking');
    await user.click(screen.getByRole('button', { name: 'Save account' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save');
    expect(screen.getByText('Step 1 of 3: Set up accounts')).toBeInTheDocument();
    expect(screen.queryByText('Step 2 of 3: Add income')).not.toBeInTheDocument();
    expect((await repository.load())?.accounts).toHaveLength(0);
  });

  it('leaves configured plans on Projection without automatically opening a guide', async () => {
    render(<App repository={repositoryFor(syntheticPlan())} today="2028-02-01" />);
    await screen.findByRole('complementary', { name: 'Forecast results' });
    expect(screen.getByRole('tab', { name: 'Projection' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText('Step 1 of 3: Set up accounts')).not.toBeInTheDocument();
  });

  it('reports preference persistence failures without blocking setup', async () => {
    const user = userEvent.setup();
    const write = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('Synthetic storage denied'); });
    try {
      render(<App repository={repositoryFor()} today="2028-02-01" />);
      expect(await screen.findByRole('alert')).toHaveTextContent('Cannot save the guide preference');
      await user.click(screen.getByRole('button', { name: 'Skip guide' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(screen.getByRole('button', { name: 'Add account' })).toBeEnabled();
    } finally { write.mockRestore(); }
  });
});
