import { expect, test } from '@playwright/test';
import { freshStart, id, onboardHome } from './helpers';

test('backup: export on one phone, restore during setup on another; a wrong file is refused', async ({ page }) => {
  await freshStart(page);
  await onboardHome(page);
  await id(page, 'water-add-500').click();
  await id(page, 'open-settings').click();
  await id(page, 'settings-privacy').click();
  const download = page.waitForEvent('download');
  await id(page, 'export-json').click();
  const file = await (await download).path();

  // Same phone: everything is already here.
  let chooser = page.waitForEvent('filechooser');
  await id(page, 'restore-pick').click();
  await (await chooser).setFiles({ name: 'b.json', mimeType: 'application/json', buffer: (await import('node:fs')).readFileSync(file) });
  await expect(id(page, 'restore-nothing')).toBeVisible();
  await id(page, 'sheet-close').click();

  // "New phone": erase, then restore from the first setup step.
  await id(page, 'erase-local').click();
  await id(page, 'dialog-confirm').click();
  await expect(id(page, 'onboarding')).toBeVisible();
  chooser = page.waitForEvent('filechooser');
  await id(page, 'restore-pick').click();
  await (await chooser).setFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('not a backup') });
  await expect(id(page, 'toast')).toContainText('not a Kinset backup');
  chooser = page.waitForEvent('filechooser');
  await id(page, 'restore-pick').click();
  await (await chooser).setFiles({ name: 'b.json', mimeType: 'application/json', buffer: (await import('node:fs')).readFileSync(file) });
  await expect(id(page, 'restore-adds')).toContainText('Water');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/restore.png` });
  await id(page, 'restore-confirm').click();

  // Straight to Today, with the plan and the water back.
  await expect(id(page, 'today-screen')).toBeVisible();
  await expect(id(page, 'today-start')).toBeVisible();
  await expect(id(page, 'today-screen').getByText('500 mL', { exact: true }).first()).toBeVisible();
  await page.reload();
  await expect(id(page, 'today-start')).toBeVisible();
});

test('an app left open overnight moves on to the new day', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-19T21:00:00+01:00') });
  await freshStart(page);
  await onboardHome(page);
  await id(page, 'water-add-500').click();
  await expect(page.getByText('Thursday 19 November')).toBeVisible();
  await page.clock.fastForward('10:00:00');
  await expect(page.getByText('Friday 20 November')).toBeVisible();
  await expect(id(page, 'today-start')).toBeVisible();
});
