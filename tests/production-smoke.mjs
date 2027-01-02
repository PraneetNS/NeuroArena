import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const site = 'https://www.neuroarena.in';
const api = 'https://neuroarena.savantpraneet.workers.dev';
const accountEndpoint = `${api}/v1/me`;
const playerName = `Smoke ${randomUUID().slice(0, 8)}`;
const markerKey = 'na_production_smoke';
const marker = randomUUID();
let recoveryCode;
let browser;
let stage = 'launching Chrome';

async function openOnlinePanel(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(25_000);
  const loaded = await page.goto('https://neuroarena.in/', { timeout: 45_000 });
  assert.equal(loaded?.status(), 200);
  assert.equal(new URL(page.url()).origin, site);
  assert.equal(await page.evaluate(() => crossOriginIsolated), true);
  await page.locator('.na-title summary').filter({ hasText: /^Online save/ }).click();
  return { page, panel: page.locator('.na-title .na-online') };
}

async function deleteTestAccount() {
  const headers = { Authorization: `Bearer ${recoveryCode}` };
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const deleted = await fetch(accountEndpoint, { method: 'DELETE', headers, signal: AbortSignal.timeout(10_000) });
      if (deleted.status === 204 || deleted.status === 401) {
        const account = await fetch(accountEndpoint, { headers, signal: AbortSignal.timeout(10_000) });
        if (account.status === 401) return;
      }
    } catch {
      // Retry transient network failures before reporting that cleanup could not be verified.
    }
    if (attempt < 2) await delay(1000 * (attempt + 1));
  }
  throw new Error('The disposable account could not be confirmed deleted.');
}

try {
  browser = await chromium.launch({ channel: 'chrome' });
  const first = await browser.newContext();
  stage = 'opening the live game';
  const { page, panel } = await openOnlinePanel(first);

  stage = 'creating a disposable account through the live Worker';
  await panel.getByRole('textbox', { name: 'Your name in the rankings' }).fill(playerName);
  const created = page.waitForResponse((response) => response.url() === `${api}/v1/players` && response.request().method() === 'POST');
  const creation = await Promise.allSettled([
    created.then(async (response) => {
      assert.equal(response.status(), 201);
      const { token, name } = await response.json();
      assert.ok(/^[0-9a-f]{64}$/.test(token), 'Expected a recovery code.');
      recoveryCode = token;
      assert.equal(name, playerName);
    }),
    panel.getByRole('button', { name: 'Create account', exact: true }).click()
  ]);
  assert.ok(creation.every(({ status }) => status === 'fulfilled'), 'Account creation and browser submit must both succeed.');
  const displayedCode = await panel.getByTestId('recovery-code').textContent();
  assert.ok(displayedCode?.replace(/\s/g, '') === recoveryCode, 'The UI displayed the account recovery code.');

  stage = 'saving from the game';
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [markerKey, marker]);
  await panel.getByRole('button', { name: 'Save online now', exact: true }).click();
  await panel.getByRole('status').filter({ hasText: 'Saved online.' }).waitFor();
  console.log('Saved browser data through the production game.');
  await first.close();

  stage = 'signing in from a fresh browser context';
  const second = await browser.newContext();
  const { page: cleanPage, panel: cleanPanel } = await openOnlinePanel(second);
  assert.ok(await cleanPage.evaluate((key) => localStorage.getItem('na_online_account') === null && localStorage.getItem(key) === null, markerKey));
  await cleanPanel.getByRole('textbox', { name: 'Recovery code', exact: true }).fill(recoveryCode);
  await cleanPanel.getByRole('button', { name: 'Open account', exact: true }).click();
  await cleanPanel.getByText(playerName, { exact: true }).waitFor();
  console.log('The recovery code signed in from an empty browser context.');

  stage = 'restoring the cloud save';
  await cleanPanel.getByRole('button', { name: 'Load online save', exact: true }).click();
  await cleanPanel.getByRole('button', { name: 'Load it', exact: true }).click();
  await cleanPage.waitForFunction(([key, value]) => localStorage.getItem(key) === value, [markerKey, marker], { timeout: 30_000 });
  console.log('The restored save contained the original browser data.');
} catch {
  // Browser error messages may contain field values, including the recovery code.
  console.error(`Production browser smoke test failed while ${stage}.`);
  process.exitCode = 1;
} finally {
  try {
    if (recoveryCode) {
      await deleteTestAccount();
      console.log('Deleted the disposable account and verified its recovery code returns HTTP 401.');
    }
  } catch {
    console.error(`Could not verify cleanup for disposable account ${playerName}.`);
    process.exitCode = 1;
  } finally {
    await browser?.close();
  }
}
