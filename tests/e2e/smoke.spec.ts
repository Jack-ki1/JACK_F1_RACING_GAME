import { expect, test } from '@playwright/test';

test('Quick Race at Monza starts, runs 10s cleanly without console errors or third-party fetches', async ({
  page,
}) => {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const externalRequests: string[] = [];

  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('request', (req) => {
    const url = req.url();
    if (
      url.startsWith('https://raw.githubusercontent.com') ||
      url.startsWith('https://api.open-meteo.com')
    ) {
      externalRequests.push(url);
    }
  });

  await page.goto('/?perf=1', { waitUntil: 'domcontentloaded' });

  const quickRaceBtn = page.getByRole('button', { name: /Quick Race/i });
  await expect(quickRaceBtn).toBeVisible({ timeout: 20_000 });
  await quickRaceBtn.click();

  // Wait for grid countdown / lights out and confirm canvas + perf overlay are active
  await expect(page.getByLabel('Performance Telemetry Overlay')).toBeVisible({
    timeout: 25_000,
  });

  // Wait through the 5-light start sequence into active green-flag racing
  await page.waitForTimeout(7_000);

  // Hold throttle and steer gently through Curva Grande for 10 seconds
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(4_000);
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(1_000);
  await page.keyboard.up('ArrowRight');
  await page.waitForTimeout(3_000);
  await page.keyboard.down('ArrowLeft');
  await page.waitForTimeout(600);
  await page.keyboard.up('ArrowLeft');
  await page.waitForTimeout(1_400);
  await page.keyboard.up('ArrowUp');

  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
  expect(externalRequests).toEqual([]);
});
