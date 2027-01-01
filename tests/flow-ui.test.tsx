import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { defaultCategories, type LedgerTransaction } from '../src/domain/ledger';
import type { Plan } from '../src/domain/plan';
import { createLedgerRepository } from '../src/storage/ledgerRepository';
import type { PlanRepository } from '../src/storage/repository';
import { syntheticPlan } from './fixtures';

const stamp = '2027-01-01T12:00:00.000Z';
const category = (name: string) => defaultCategories.find((entry) => entry.name === name)!.id;

function planStore(initial?: Plan) {
  let stored = initial;
  const repository: PlanRepository = {
    load: vi.fn(async () => stored),
    save: vi.fn(async (plan: Plan) => { stored = plan; }),
    replace: vi.fn(async (plan: Plan) => { stored = plan; }),
  };
  return { repository, current: () => stored };
}

async function ledgerWith(entries: [string, LedgerTransaction['type'], string, string][]) {
  const repository = createLedgerRepository(crypto.randomUUID());
  for (const [localDate, type, amount, name] of entries) {
    await repository.createTransaction({ id: crypto.randomUUID(), localDate, type, amount, categoryId: category(name), tagIds: [], createdAt: stamp, updatedAt: stamp });
  }
  return repository;
}

/** Worked example from docs/wealthflow-v2/04-FLOW.md (synthetic USD). */
const worked: [string, LedgerTransaction['type'], string, string][] = [
  ['2027-01-02', 'income', '3000.00', 'Salary'],
  ['2027-01-20', 'income', '200.00', 'Other income'],
  ['2027-01-03', 'expense', '1800.00', 'Housing'],
  ['2027-01-05', 'expense', '400.00', 'Groceries'],
  ['2027-01-09', 'expense', '150.00', 'Dining'],
];

const flowTable = () => screen.getByRole('table', { name: /recorded money went/ });
const amountOf = (table: HTMLElement, label: string) => within(table).getByRole('button', { name: label }).closest('tr')!.querySelector('td')!.textContent;

describe('wealth flow (B4)', () => {
  it('reconciles the recorded worked example and drills down from the table into the ledger', async () => {
    const user = userEvent.setup();
    render(<App repository={planStore().repository} ledgerRepository={await ledgerWith(worked)} initialWorkspace="flow" today="2027-01-31" />);

    const table = await screen.findByRole('table', { name: /recorded money went/ });
    expect(amountOf(table, 'Salary')).toBe('$3,000.00');
    expect(amountOf(table, 'Housing')).toBe('$1,800.00');
    expect(amountOf(table, 'Remainder')).toBe('$850.00');
    expect(within(table).getByText('Total sources').nextSibling?.textContent).toBe('$3,200.00');
    expect(within(table).getByText('Total uses').nextSibling?.textContent).toBe('$3,200.00');
    expect(screen.getByText('Recorded so far')).toBeInTheDocument();

    await user.click(within(flowTable()).getByRole('button', { name: 'Remainder' }));
    expect(screen.getByRole('heading', { name: 'Remainder · $850.00' })).toHaveFocus();
    expect(screen.getByText(/not a bank balance and not confirmed saving/)).toBeInTheDocument();

    await user.click(within(flowTable()).getByRole('button', { name: 'Housing' }));
    expect(within(flowTable()).getByRole('button', { name: 'Housing' })).toHaveAttribute('aria-pressed', 'true');
    const detail = screen.getByRole('region', { name: 'Housing · $1,800.00' });
    expect(within(detail).getByText('1 entry · net spending $1,800.00')).toBeInTheDocument();

    await user.click(within(detail).getByRole('button', { name: 'Open this entry in the ledger' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'January 2027 entries' })).toHaveFocus());
    expect(screen.getByText(/Showing 1 of 5 entries/)).toBeInTheDocument();
  });

  it('puts a deficit on the source side and explains it', async () => {
    const user = userEvent.setup();
    const ledger = await ledgerWith([...worked, ['2027-01-14', 'expense', '1100.00', 'Home repairs']]);
    render(<App repository={planStore().repository} ledgerRepository={ledger} initialWorkspace="flow" today="2027-01-31" />);
    const table = await screen.findByRole('table', { name: /recorded money went/ });
    expect(amountOf(table, 'Unfunded difference')).toBe('$250.00');
    expect(within(table).queryByRole('button', { name: 'Remainder' })).not.toBeInTheDocument();
    await user.click(within(table).getByRole('button', { name: 'Unfunded difference' }));
    expect(screen.getByText(/exceed income and net refunds \$3,200\.00 by \$250\.00/)).toBeInTheDocument();
  });

  it('asks for Planning when there is no saved plan', async () => {
    const user = userEvent.setup();
    render(<App repository={planStore().repository} ledgerRepository={await ledgerWith([])} initialWorkspace="flow" today="2027-01-31" />);
    await user.click(await screen.findByRole('button', { name: 'Planned' }));
    expect(await screen.findByText(/No saved plan yet/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Open Savings Plan' }));
    expect(await screen.findByRole('heading', { name: 'Your savings plan' })).toBeVisible();
  });

  it('shows only new saving from spendable money in the planned flow', async () => {
    const user = userEvent.setup();
    const plan = syntheticPlan();
    render(<App repository={planStore(plan).repository} ledgerRepository={await ledgerWith([])} initialWorkspace="flow" today="2027-01-31" />);
    await user.click(await screen.findByRole('button', { name: 'Planned' }));
    const totals = await screen.findByLabelText('February 2028 planned totals');
    expect(within(totals).getByText('New saving').nextSibling?.textContent).toBe('$400.00');
    const table = screen.getByRole('table', { name: /Planned flow for February 2028/ });
    expect(amountOf(table, 'Essential reserve')).toBe('$3,000.00');
    expect(amountOf(table, 'New saving — Brokerage fixture')).toBe('$400.00');
    const destinations = screen.getByRole('table', { name: 'Inside each destination this month' });
    const row = within(destinations).getByRole('rowheader', { name: 'Brokerage fixture' }).closest('tr')!;
    expect(row.querySelectorAll('td')[0].textContent).toBe('$400.00');
    expect(row.querySelectorAll('td')[1].textContent).not.toBe('$0.00');
    expect(screen.getByRole('heading', { name: 'Projected balances' })).toBeInTheDocument();
  });

  it('estimates a reserve from chosen months and categories, copies it after review and undoes it', async () => {
    const user = userEvent.setup();
    const { settings } = syntheticPlan();
    const plan: Plan = { ...syntheticPlan(), settings: { ...settings, monthlyEssentialReserveCents: undefined, reserveDay: undefined } };
    const store = planStore(plan);
    const ledger = await ledgerWith([
      ['2026-11-03', 'expense', '1800.00', 'Housing'],
      ['2026-11-05', 'expense', '400.00', 'Groceries'],
      ['2026-12-03', 'expense', '1800.00', 'Housing'],
      ['2026-12-05', 'expense', '400.01', 'Groceries'],
      ['2026-12-05', 'refund', '0.02', 'Groceries'],
      ['2026-12-09', 'expense', '150.00', 'Dining'],
    ]);
    render(<App repository={store.repository} ledgerRepository={ledger} initialWorkspace="flow" today="2027-01-15" />);
    await user.click(await screen.findByText('Estimate an essential reserve for Savings Plan (optional)'));
    await user.click(screen.getByRole('checkbox', { name: /November 2026/ }));
    await user.click(screen.getByRole('checkbox', { name: /December 2026/ }));
    await user.click(screen.getByRole('checkbox', { name: 'Housing' }));
    await user.click(screen.getByRole('checkbox', { name: 'Groceries' }));
    // (1800 + 400 + 1800 + 399.99) / 2 = 2199.995, rounded half up.
    expect(await screen.findByRole('heading', { name: 'Estimate: $2,200.00 a month' })).toBeInTheDocument();
    expect(screen.getByText(/Excluded: Dining \+?\$150\.00/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Review copy to Savings Plan' }));
    expect(screen.getByRole('heading', { name: 'Review reserve change' })).toHaveFocus();
    expect(store.repository.save).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Copy to Savings Plan' }));
    await waitFor(() => expect(store.current()?.settings).toMatchObject({ monthlyEssentialReserveCents: 220000, reserveDay: 1 }));
    expect(store.current()?.incomeSchedules).toEqual(plan.incomeSchedules);

    await user.click(await screen.findByRole('button', { name: 'Undo reserve change' }));
    await waitFor(() => expect(store.current()?.settings.monthlyEssentialReserveCents).toBeUndefined());
    expect(store.current()?.settings.reserveDay).toBeUndefined();
    expect(screen.getByText(/Savings Plan has no essential reserve again/)).toBeInTheDocument();
  });

  it('refuses to copy when the saved reserve changed after review', async () => {
    const user = userEvent.setup();
    const { settings } = syntheticPlan();
    const store = planStore({ ...syntheticPlan(), settings: { ...settings, monthlyEssentialReserveCents: undefined, reserveDay: undefined } });
    const ledger = await ledgerWith([['2026-12-03', 'expense', '1800.00', 'Housing']]);
    render(<App repository={store.repository} ledgerRepository={ledger} initialWorkspace="flow" today="2027-01-15" />);
    await user.click(await screen.findByText('Estimate an essential reserve for Savings Plan (optional)'));
    await user.click(screen.getByRole('checkbox', { name: /December 2026/ }));
    await user.click(screen.getByRole('checkbox', { name: 'Housing' }));
    await user.click(screen.getByRole('button', { name: 'Review copy to Savings Plan' }));
    await store.repository.save({ ...store.current()!, settings: { ...settings, monthlyEssentialReserveCents: 100, reserveDay: 2 } });
    vi.mocked(store.repository.save).mockClear();
    await user.click(screen.getByRole('button', { name: 'Copy to Savings Plan' }));
    expect(await screen.findByText(/reserve changed since this was reviewed/)).toBeInTheDocument();
    expect(store.repository.save).not.toHaveBeenCalled();
  });

  it('will not undo into a plan that replaced the one it changed', async () => {
    const user = userEvent.setup();
    const { settings } = syntheticPlan();
    const store = planStore({ ...syntheticPlan(), settings: { ...settings, monthlyEssentialReserveCents: undefined, reserveDay: undefined } });
    const ledger = await ledgerWith([['2026-12-03', 'expense', '1800.00', 'Housing']]);
    render(<App repository={store.repository} ledgerRepository={ledger} initialWorkspace="flow" today="2027-01-15" />);
    await user.click(await screen.findByText('Estimate an essential reserve for Savings Plan (optional)'));
    await user.click(screen.getByRole('checkbox', { name: /December 2026/ }));
    await user.click(screen.getByRole('checkbox', { name: 'Housing' }));
    await user.click(screen.getByRole('button', { name: 'Review copy to Savings Plan' }));
    await user.click(screen.getByRole('button', { name: 'Copy to Savings Plan' }));
    await waitFor(() => expect(store.current()?.settings.monthlyEssentialReserveCents).toBe(180000));
    const replacement = { ...store.current()!, planId: 'replacement-plan' };
    await store.repository.replace(replacement);
    vi.mocked(store.repository.save).mockClear();
    await user.click(await screen.findByRole('button', { name: 'Undo reserve change' }));
    expect(await screen.findByText(/different plan/)).toBeInTheDocument();
    expect(store.repository.save).not.toHaveBeenCalled();
    expect(store.current()).toEqual(replacement);
  });
});
