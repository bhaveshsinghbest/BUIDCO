// Browser check: Funds card, CoS dialog, Input Sheet sections, MD briefing, mobile layout.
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

async function signIn(browser, user, viewport) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.__errors = errors;
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE + '/login');
  await page.locator('input[autocomplete="username"]').fill(user);
  await page.locator('input[autocomplete="current-password"]').fill(PW);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((u) => new URL(u).pathname === '/', { timeout: 20000 });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await wait(page, 1500);
  return page;
}

(async () => {
  const browser = await chromium.launch();
  const page = await signIn(browser, 'demo_admin', { width: 1366, height: 860 });
  const primary = page.getByRole('navigation', { name: 'Primary' });

  // ---- Funds: fund card → profile → Back → card → Back → tracker
  await primary.getByRole('link', { name: 'Funds Flow & UC', exact: true }).click();
  await page.waitForSelector('[aria-label="Funds view"]', { timeout: 20000 });
  const row = page.locator(`[title="Show this project's fund position"]`).first();
  await row.click();
  await page.getByTestId('fund-card-back').waitFor({ timeout: 10000 });
  await wait(page, 600);
  await page.screenshot({ path: path.join(SP, 'shot-fundcard.png') });
  check('Fund card shows Back', await page.getByTestId('fund-card-back').isVisible());
  const openProfile = page.getByRole('button', { name: /Open project profile/ });
  if (await openProfile.count()) {
    await openProfile.click();
    await page.getByTestId('profile-back').waitFor({ timeout: 10000 });
    await wait(page, 600);
    check('Profile opened from fund card (card hidden)', (await page.getByTestId('fund-card-back').count()) === 0);
    await page.getByTestId('profile-back').click();
    await wait(page, 600);
    check('Profile Back → returns to the fund card', (await page.getByTestId('profile-back').count()) === 0 && await page.getByTestId('fund-card-back').isVisible());
  } else check('Open project profile button present', false);
  await page.getByTestId('fund-card-back').click();
  await wait(page);
  check('Fund card Back → tracker, same page', (await page.getByTestId('fund-card-back').count()) === 0 && pathOf(page) === '/funds-uc', pathOf(page));

  // ---- CoS / EoT detail dialog
  await primary.getByRole('link', { name: 'CoS / EoT', exact: true }).click();
  await wait(page, 1500);
  const cosBtn = page.locator('button[title="View CoS / EoT details"]').first();
  if (await cosBtn.count()) {
    await cosBtn.click();
    await page.getByTestId('cos-back').waitFor({ timeout: 10000 });
    await wait(page, 600);
    await page.screenshot({ path: path.join(SP, 'shot-cos.png') });
    await page.getByTestId('cos-back').click();
    await wait(page);
    check('CoS dialog Back closes dialog, stays on CoS list', (await page.getByTestId('cos-back').count()) === 0 && pathOf(page) === '/cos-eot', pathOf(page));
  } else check('CoS rows present', false);

  // ---- Input Sheet: groups and sections, then previous page
  await primary.getByRole('link', { name: 'Projects', exact: true }).click();
  await page.waitForSelector('main table tbody tr', { timeout: 20000 });
  await page.locator('a[href="/input-sheet"]').first().click();
  await page.waitForSelector('[aria-label="Input group"]', { timeout: 20000 });
  await wait(page, 1200);
  check('Input Sheet shows page Back', await page.getByTestId('page-back').isVisible(), pathOf(page));
  const selected = async () => page.locator('main [role="tab"][aria-selected="true"]').allTextContents();
  const g = page.locator('[aria-label="Input group"] [role="tab"]');
  const s0 = await selected();
  await g.nth(1).click(); // Fixed
  await wait(page);
  const s1 = await selected();
  const sub = page.locator('[aria-label$="input sub-sections"] [role="tab"]');
  await sub.nth(1).click();
  await wait(page);
  const s2 = await selected();
  await page.getByTestId('page-back').click();
  await wait(page);
  check('Input Sheet Back → previous sub-section', JSON.stringify(await selected()) === JSON.stringify(s1), `${JSON.stringify(s2)} → ${JSON.stringify(await selected())}`);
  await page.getByTestId('page-back').click();
  await wait(page);
  check('Input Sheet Back → ALL Fields', JSON.stringify(await selected()) === JSON.stringify(s0), JSON.stringify(await selected()));
  await page.getByTestId('page-back').click();
  await wait(page, 1000);
  check('Input Sheet Back → previous page (Projects)', pathOf(page) === '/projects', pathOf(page));
  check('No page errors (admin)', page.__errors.length === 0, page.__errors.slice(0, 4).join(' | '));
  await page.close();

  // ---- MD briefing (auto-opens on MD sign-in)
  const md = await signIn(browser, 'demo_md', { width: 1366, height: 860 });
  const brief = md.getByTestId('md-briefing-back');
  try { await brief.waitFor({ timeout: 15000 }); } catch {}
  if (await brief.count()) {
    await md.screenshot({ path: path.join(SP, 'shot-md.png') });
    await brief.click();
    await wait(md, 600);
    check('MD briefing Back closes briefing, stays on Overview', (await md.getByRole('dialog', { name: 'MD Scheme Summary' }).count()) === 0 && pathOf(md) === '/', pathOf(md));
  } else check('MD briefing opened on MD sign-in', false);
  check('No page errors (MD)', md.__errors.length === 0, md.__errors.slice(0, 4).join(' | '));
  await md.close();

  // ---- Mobile viewport
  const m = await signIn(browser, 'demo_admin', { width: 390, height: 844 });
  await m.goto(BASE + '/');
  await wait(m, 1500);
  // open nav via hamburger, go to Schemes
  const burger = m.getByRole('button', { name: /navigation|menu/i }).first();
  await burger.click();
  await wait(m, 500);
  await m.getByRole('link', { name: 'Schemes', exact: true }).click();
  await wait(m, 1200);
  const pb = await m.getByTestId('page-back').boundingBox();
  check('Mobile: page Back visible on Schemes', !!pb && pb.x >= 0 && pb.x + pb.width <= 390, JSON.stringify(pb));
  const overflow = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('Mobile: no horizontal overflow on Schemes', overflow <= 0, String(overflow));
  await m.screenshot({ path: path.join(SP, 'shot-mobile-schemes.png') });
  await m.getByTestId('page-back').click();
  await wait(m, 1000);
  check('Mobile: page Back → Overview', pathOf(m) === '/', pathOf(m));
  // Projects → profile on mobile
  await burger.click();
  await wait(m, 500);
  await m.getByRole('link', { name: 'Projects', exact: true }).click();
  await wait(m, 2000);
  const firstRow = m.locator('main table tbody tr').first();
  if (await firstRow.count()) {
    await firstRow.click();
    await m.getByTestId('profile-back').waitFor({ timeout: 10000 });
    await wait(m, 800);
    await m.screenshot({ path: path.join(SP, 'shot-mobile-profile.png') });
    const bb = await m.getByTestId('profile-back').boundingBox();
    check('Mobile: profile Back within viewport', !!bb && bb.x >= 0 && bb.x + bb.width <= 390, JSON.stringify(bb));
    await m.getByTestId('profile-back').click();
    await wait(m);
    check('Mobile: profile Back closes dialog', (await m.getByTestId('profile-back').count()) === 0);
  } else check('Mobile: projects table rows', false);
  // Tender panel on mobile
  await burger.click();
  await wait(m, 500);
  await m.getByRole('button', { name: 'Tender Dashboard', exact: true }).click();
  await wait(m, 1500);
  await m.screenshot({ path: path.join(SP, 'shot-mobile-tender.png') });
  const tb = await m.getByTestId('tender-back').boundingBox();
  check('Mobile: Tender Back within viewport', !!tb && tb.x >= 0 && tb.x + tb.width <= 390, JSON.stringify(tb));
  await m.getByTestId('tender-back').click();
  await wait(m, 600);
  check('Mobile: Tender Back closes panel', (await m.getByRole('dialog', { name: 'Tender Dashboard' }).count()) === 0);
  await burger.click();
  await wait(m, 500);
  await m.getByRole('button', { name: 'Pre-Tender Dashboard', exact: true }).click();
  await wait(m, 1500);
  await m.screenshot({ path: path.join(SP, 'shot-mobile-pretender.png') });
  const ptb = await m.getByTestId('pre-tender-back').boundingBox();
  check('Mobile: Pre-Tender Back within viewport', !!ptb && ptb.x >= 0 && ptb.x + ptb.width <= 390, JSON.stringify(ptb));
  check('No page errors (mobile)', m.__errors.length === 0, m.__errors.slice(0, 4).join(' | '));

  fs.writeFileSync(path.join(SP, 'qa3.result.txt'), results.join('\n') + '\n');
  console.log(results.join('\n'));
  await browser.close();
})().catch((e) => {
  console.error(results.join('\n'));
  console.error('SCRIPT ERROR', e.message);
  process.exit(1);
});
