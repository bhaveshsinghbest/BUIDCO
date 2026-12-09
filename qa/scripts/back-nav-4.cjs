// Responsive check of dialog headers after the profile header wrap fix.
const path = require('path');
const fs = require('fs');
const { chromium } = require(path.join(process.argv[2], 'node_modules', 'playwright'));

const BASE = 'http://localhost:5185';
const SP = path.resolve(__dirname, '../evidence');
const PW = fs.readFileSync(process.env.QA_PASSWORD_FILE, 'utf8').trim();
const results = [];
const check = (name, ok, extra = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`);
const wait = (page, ms = 500) => page.waitForTimeout(ms);

async function signIn(browser, user, viewport) {
  const page = await browser.newPage({ viewport });
  await page.goto(BASE + '/login');
  await page.locator('input[autocomplete="username"]').fill(user);
  await page.locator('input[autocomplete="current-password"]').fill(PW);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((u) => new URL(u).pathname === '/', { timeout: 20000 });
  await wait(page, 1500);
  return page;
}
// every button in the dialog header must sit inside the viewport
async function headerInView(page, headerLocator, width) {
  const boxes = await headerLocator.locator('button, a').evaluateAll((els) =>
    els.filter((e) => e.offsetParent !== null).map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 14)]; }));
  const bad = boxes.filter(([l, r]) => l < 0 || r > width);
  return { ok: bad.length === 0 && boxes.length > 0, detail: bad.length ? JSON.stringify(bad) : `${boxes.length} controls` };
}

(async () => {
  const browser = await chromium.launch();
  for (const [label, vp] of [['mobile', { width: 390, height: 844 }], ['desktop', { width: 1366, height: 860 }]]) {
    const page = await signIn(browser, 'demo_admin', vp);
    // profile
    await page.goto(BASE + '/projects');
    await wait(page, 2500);
    await page.locator('main table tbody tr').first().click();
    await page.getByTestId('profile-back').waitFor({ timeout: 10000 });
    await wait(page, 800);
    const ph = page.getByTestId('profile-back').locator('xpath=ancestor::header[1]');
    const r1 = await headerInView(page, ph, vp.width);
    check(`${label}: profile header controls inside viewport`, r1.ok, r1.detail);
    const hh = await ph.boundingBox();
    if (label === 'desktop') check('desktop: profile header still one row', hh.height < 80, `height ${hh.height}`);
    await page.screenshot({ path: path.join(SP, `shot4-${label}-profile.png`) });
    await page.getByTestId('profile-back').click();
    await wait(page);
    // fund card
    await page.goto(BASE + '/funds-uc');
    await page.waitForSelector('[aria-label="Funds view"]', { timeout: 20000 });
    await page.locator(`[title="Show this project's fund position"]`).first().click();
    await page.getByTestId('fund-card-back').waitFor({ timeout: 10000 });
    await wait(page, 600);
    const fbb = await page.getByTestId('fund-card-back').boundingBox();
    check(`${label}: fund card Back inside viewport`, fbb.x >= 0 && fbb.x + fbb.width <= vp.width, JSON.stringify(fbb));
    await page.screenshot({ path: path.join(SP, `shot4-${label}-fundcard.png`) });
    await page.getByTestId('fund-card-back').click();
    // CoS
    await page.goto(BASE + '/cos-eot');
    await wait(page, 2500);
    await page.locator('button[title="View CoS / EoT details"]').first().click();
    await page.getByTestId('cos-back').waitFor({ timeout: 10000 });
    await wait(page, 600);
    const cbb = await page.getByTestId('cos-back').boundingBox();
    check(`${label}: CoS Back inside viewport`, cbb.x >= 0 && cbb.x + cbb.width <= vp.width, JSON.stringify(cbb));
    await page.screenshot({ path: path.join(SP, `shot4-${label}-cos.png`) });
    await page.close();
  }
  const md = await signIn(browser, 'demo_md', { width: 390, height: 844 });
  try { await md.getByTestId('md-briefing-back').waitFor({ timeout: 15000 }); } catch {}
  const mbb = await md.getByTestId('md-briefing-back').boundingBox();
  check('mobile: MD briefing Back inside viewport', !!mbb && mbb.x >= 0 && mbb.x + mbb.width <= 390, JSON.stringify(mbb));
  await md.screenshot({ path: path.join(SP, 'shot4-mobile-md.png') });
  fs.writeFileSync(path.join(SP, 'qa4.result.txt'), results.join('\n') + '\n');
  console.log(results.join('\n'));
  await browser.close();
})().catch((e) => {
  console.error(results.join('\n'));
  console.error('SCRIPT ERROR', e.message);
  process.exit(1);
});
