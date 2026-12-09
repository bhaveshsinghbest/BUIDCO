// Browser check of Back buttons in dialogs and the Tender / Pre-Tender panels.
const path = require('path');
const fs = require('fs');
const { chromium } = require(path.join(process.argv[2], 'node_modules', 'playwright'));

const BASE = 'http://localhost:5185';
const SP = path.resolve(__dirname, '../evidence');
const PW = fs.readFileSync(process.env.QA_PASSWORD_FILE, 'utf8').trim();
const results = [];
const check = (name, ok, extra = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`);
const pathOf = (page) => new URL(page.url()).pathname;
const wait = (page, ms = 500) => page.waitForTimeout(ms);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1366, height: 860 } });
  const errors = [];
  let loggedIn = false;
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && loggedIn) errors.push(m.text()); });

  await page.goto(BASE + '/login');
  await page.locator('input[autocomplete="username"]').fill('demo_admin');
  await page.locator('input[autocomplete="current-password"]').fill(PW);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((u) => new URL(u).pathname === '/', { timeout: 20000 });
  loggedIn = true;
  await wait(page, 1500);
  const primary = page.getByRole('navigation', { name: 'Primary' });

  // ---- Profile dialog from the Projects table
  await primary.getByRole('link', { name: 'Projects', exact: true }).click();
  await page.waitForSelector('main table tbody tr', { timeout: 20000 });
  await page.locator('main table tbody tr').first().click();
  await page.getByTestId('profile-back').waitFor({ timeout: 10000 });
  await wait(page, 800);
  await page.screenshot({ path: path.join(SP, 'shot-profile.png') });
  const box = await page.getByTestId('profile-back').boundingBox();
  check('Profile Back visible in header', !!box && box.y < 140, JSON.stringify(box));
  await page.getByTestId('profile-back').click();
  await wait(page);
  check('Profile Back closes dialog, stays on Projects', (await page.getByTestId('profile-back').count()) === 0 && pathOf(page) === '/projects', pathOf(page));
  check('Projects listing still shown', (await page.locator('main table tbody tr').count()) > 0);

  // ---- Tender Dashboard panel
  await primary.getByRole('button', { name: 'Tender Dashboard', exact: true }).click();
  const tender = page.getByRole('dialog', { name: 'Tender Dashboard' });
  await tender.waitFor({ timeout: 15000 });
  await wait(page, 1500);
  check('Tender Back visible', await page.getByTestId('tender-back').isVisible());
  await page.screenshot({ path: path.join(SP, 'shot-tender.png') });
  const tabs = tender.getByRole('tablist', { name: 'Tender Dashboard tabs' }).getByRole('tab');
  const selTab = async () => (await tender.locator('[role="tab"][aria-selected="true"]').textContent()).trim();
  const t0 = await selTab();
  await tabs.nth(1).click();
  await wait(page);
  const t1 = await selTab();
  await page.getByTestId('tender-back').click();
  await wait(page);
  check('Tender Back → previous tab', (await selTab()) === t0, `${t1} → ${await selTab()}`);

  // stage card → project → Escape closes only the profile
  const stageCards = tender.locator('button[aria-pressed]');
  const nCards = await stageCards.count();
  let opened = false;
  for (let i = 0; i < nCards && !opened; i++) {
    const card = stageCards.nth(i);
    if (!(await card.isVisible())) continue;
    await card.click();
    await wait(page, 600);
    const link = tender.locator('button[title="Open project details"]').first();
    if (await link.count() && await link.isVisible()) {
      const pressedBefore = await tender.locator('button[aria-pressed="true"]').count();
      await link.click();
      await page.getByTestId('profile-back').waitFor({ timeout: 10000 });
      await wait(page, 800);
      await page.keyboard.press('Escape');
      await wait(page, 600);
      // Escape may or may not close the profile (the profile has its own handling); the dashboard must stay.
      check('Escape inside profile keeps Tender Dashboard open', await tender.isVisible());
      if (await page.getByTestId('profile-back').count()) {
        await page.getByTestId('profile-back').click();
        await wait(page);
      }
      check('Profile Back returns to the Tender stage list', (await page.getByTestId('profile-back').count()) === 0 && await tender.isVisible() &&
        (await tender.locator('button[aria-pressed="true"]').count()) === pressedBefore);
      // section back: stage → none
      await page.getByTestId('tender-back').click();
      await wait(page);
      check('Tender Back → clears stage', (await tender.locator('button[aria-pressed="true"]').count()) < pressedBefore,
        `${pressedBefore} → ${await tender.locator('button[aria-pressed="true"]').count()}`);
      opened = true;
    }
  }
  if (!opened) check('Tender stage drill with a project found', false, `${nCards} cards`);
  // Back until the panel closes
  for (let i = 0; i < 6 && await tender.isVisible(); i++) {
    await page.getByTestId('tender-back').click();
    await wait(page, 400);
  }
  check('Tender Back finally closes the panel, page unchanged', !(await tender.isVisible()) && pathOf(page) === '/projects', pathOf(page));

  // ---- Pre-Tender panel
  await primary.getByRole('button', { name: 'Pre-Tender Dashboard', exact: true }).click();
  const pre = page.getByRole('dialog', { name: 'Pre-Tender Dashboard' });
  await pre.waitFor({ timeout: 15000 });
  await wait(page, 1500);
  await page.screenshot({ path: path.join(SP, 'shot-pretender.png') });
  check('Pre-Tender Back visible', await page.getByTestId('pre-tender-back').isVisible());
  const cards = pre.locator('.ptd-stage-card');
  await cards.nth(0).click();
  await wait(page);
  await cards.nth(2).click();
  await wait(page);
  const on = async () => pre.locator('.ptd-stage-card.on .ptd-stage-name').allTextContents();
  const names = await pre.locator('.ptd-stage-card .ptd-stage-name').allTextContents();
  await page.getByTestId('pre-tender-back').click();
  await wait(page);
  check('Pre-Tender Back → previous stage card', JSON.stringify(await on()) === JSON.stringify([names[0]]), JSON.stringify(await on()));
  await page.getByTestId('pre-tender-back').click();
  await wait(page);
  check('Pre-Tender Back → All projects', (await on()).length === 0 && await pre.locator('.ptd-pending.on').count() === 1);

  // History drawer Back
  const hist = pre.locator('button[title="Stage history"]').first();
  if (await hist.count()) {
    await hist.click();
    await page.getByTestId('history-back').waitFor({ timeout: 10000 });
    await page.getByTestId('history-back').click();
    await wait(page);
    check('History drawer Back closes drawer only', (await page.getByTestId('history-back').count()) === 0 && await pre.isVisible());
  } else check('History button found', false);

  // Project details from Pre-Tender → profile Back → still in panel
  const det = pre.locator('button[title="Project details"]').first();
  if (await det.count()) {
    await det.click();
    await page.getByTestId('profile-back').waitFor({ timeout: 10000 });
    await wait(page, 800);
    await page.getByTestId('profile-back').click();
    await wait(page);
    check('Profile Back from Pre-Tender keeps panel', (await page.getByTestId('profile-back').count()) === 0 && await pre.isVisible());

    // Other Details → page → Back reopens Pre-Tender panel
    await det.click();
    await page.getByTestId('profile-back').waitFor({ timeout: 10000 });
    await wait(page, 800);
    await page.getByRole('link', { name: /Other Details/ }).click();
    await wait(page, 1500);
    const detailPath = pathOf(page);
    check('Other Details opened project page', /^\/projects\/.+/.test(detailPath) && !(await pre.isVisible()), detailPath);
    await page.getByTestId('page-back').click();
    await wait(page, 1500);
    check('Page Back returns to Projects with Pre-Tender reopened', pathOf(page) === '/projects' && await pre.isVisible(), pathOf(page));
    await page.getByTestId('pre-tender-back').click();
    await wait(page, 600);
    check('Pre-Tender Back closes reopened panel', !(await pre.isVisible()));
    // Browser forward/back must not leave the panel stuck open
    await page.goBack();
    await wait(page, 1200);
    check('Browser Back after closing goes to previous page', pathOf(page) !== '/projects' || !(await pre.isVisible()), pathOf(page));
  } else check('Project details button found', false);

  check('No page errors after sign-in', errors.length === 0, errors.slice(0, 5).join(' | '));
  fs.writeFileSync(path.join(SP, 'qa2.result.txt'), results.join('\n') + '\n');
  console.log(results.join('\n'));
  await browser.close();
})().catch((e) => {
  console.error(results.join('\n'));
  console.error('SCRIPT ERROR', e.message);
  process.exit(1);
});
