import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { createEmptyPlan } from '../src/domain/plan';
import type { PlanRepository } from '../src/storage/repository';
import { syntheticPlan } from './fixtures';

beforeEach(() => localStorage.clear());

function repositoryFor(plan = syntheticPlan()): PlanRepository {
  return {
    load: vi.fn(async () => structuredClone(plan)),
    save: vi.fn(async () => {}),
    replace: vi.fn(async () => {}),
  };
}

describe('Wealthflow help page', () => {
  it('opens from the logo control, explains the product, and returns by keyboard without saving', async () => {
    const user = userEvent.setup();
    const repository = repositoryFor();
    render(<App repository={repository} today="2028-02-01" />);
    const trigger = await screen.findByRole('button', { name: 'Help about Wealthflow' });
    await screen.findByRole('heading', { name: 'Your savings plan' });
    trigger.focus();
    await user.keyboard('{Enter}');
    const help = screen.getByRole('article', { name: 'A guide to Wealthflow' });
    expect(within(help).getByRole('heading', { level: 1 })).toHaveFocus();
    for (const name of ['What Wealthflow is', 'What it is not', 'How to use it',
      'Read forecasts as estimates, not promises', 'Your data stays local. Keep a backup.']) {
      expect(within(help).getByRole('heading', { name, level: 2 })).toBeVisible();
    }
    expect(within(help).getByText(/not safe to spend/)).toBeVisible();
    expect(within(help).getByText(/does not sync accounts/)).toBeVisible();
    expect(within(help).getByText(/manual asset prices stay fixed/)).toBeVisible();
    expect(screen.getByRole('navigation', { name: 'Workspaces' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Backup & settings' })).toBeVisible();
    await user.tab();
    expect(within(help).getAllByRole('button', { name: 'Back to your workspace' })[1]).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(screen.getByRole('tab', { name: 'Projection' })).toHaveAttribute('aria-selected', 'true');
    expect(repository.save).not.toHaveBeenCalled();
    expect(repository.replace).not.toHaveBeenCalled();
  });

  it('preserves the selected task and unfinished editor when opening and leaving help', async () => {
    const user = userEvent.setup();
    render(<App repository={repositoryFor()} today="2028-02-01" />);
    await user.click(await screen.findByRole('tab', { name: 'Accounts' }));
    await user.click(screen.getByRole('button', { name: 'Add account' }));
    await user.type(screen.getByLabelText('Account name'), 'Synthetic help draft');
    await user.click(screen.getByRole('button', { name: 'Help about Wealthflow' }));
    expect(screen.queryByLabelText('Account name')).not.toBeVisible();
    await user.click(screen.getAllByRole('button', { name: 'Back to your workspace' })[0]);
    expect(screen.getByRole('tab', { name: 'Accounts' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByLabelText('Account name')).toHaveValue('Synthetic help draft');
    expect(screen.getByText('draft kept')).toBeVisible();
  });

  it('suspends an open first-run guide while reading help and resumes the same tip on return', async () => {
    const user = userEvent.setup();
    const repository = repositoryFor(createEmptyPlan('2028-02-01', 'synthetic-help'));
    render(<App repository={repository} today="2028-02-01" />);
    await user.click(await screen.findByRole('button', { name: 'Next tip' }));
    await user.click(screen.getByRole('button', { name: 'Help about Wealthflow' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.getByRole('article')).toBeVisible();
    await user.click(screen.getAllByRole('button', { name: 'Back to your workspace' })[0]);
    expect(screen.getByRole('dialog', { name: 'Add your take-home pay' })).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Income Sources' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: 'Help about Wealthflow' })).toHaveFocus();
    expect(repository.save).not.toHaveBeenCalled();
  });
});
