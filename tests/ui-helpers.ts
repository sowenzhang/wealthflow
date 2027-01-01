import { screen, waitFor } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';
import { expect } from 'vitest';

export async function openSection(user: ReturnType<typeof userEvent.setup>, name: string) {
  const tab = await screen.findByRole('tab', { name });
  if (tab.getAttribute('aria-selected') !== 'true') await user.click(tab);
  await waitFor(() => expect(tab).toHaveAttribute('aria-selected', 'true'));
}

export async function openSettings(user: ReturnType<typeof userEvent.setup>, showFields = true) {
  const trigger = screen.getByRole('button', { name: 'Backup & settings' });
  await waitFor(() => expect(trigger).toBeEnabled());
  await user.click(trigger);
  await screen.findByRole('heading', { name: 'Backup & settings' });
  if (showFields) {
    const summary = await screen.findByText('Plan details & confidence settings', { selector: 'summary' });
    expect(summary).toBeVisible();
    if (!summary.closest('details')?.open) await user.click(summary);
  }
}
