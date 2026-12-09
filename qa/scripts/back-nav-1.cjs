// Browser check of the Back buttons: pages and page sections.
// Usage: node qa1.cjs <frontend dir>
const path = require('path');
const fs = require('fs');
const { chromium } = require(path.join(process.argv[2], 'node_modules', 'playwright'));

const BASE = 'http://localhost:5185';
const SP = path.resolve(__dirname, '../evidence');
const PW = fs.readFileSync(process.env.QA_PASSWORD_FILE, 'utf8').trim();
const results = [];
const check = (name, ok, extra = '') => {
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`);
};

async function pressed(page) {
  return page.$$eval('main [aria-pressed="true"]', (els) =>
    els.map((e) => (e.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40)),
  );
}
const pathOf = (page) => new URL(page.url()).pathname + new URL(page.url()).search;
const back = async (page) => {
  await page.getByTestId('page-back').click();
  await page.waitForTimeout(500);
};
const nav = async (page, label) => {
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: label, exact: true }).click();
  await page.waitForTimeout(800);
};

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1366, height: 860 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/status of 401/.test(m.text())) errors.push(m.text()); }); // 401: the sign-in page's own session probe before login

  await page.goto(BASE + '/login');
  await page.locator('input[autocomplete="username"]').fill('demo_admin');
  await page.locator('input[autocomplete="current-password"]').fill(PW);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((u) => new URL(u).pathname === '/', { timeout: 20000 });
  await page.waitForTimeout(1500);
  check('Overview has no page Back', (await page.getByTestId('page-back').count()) === 0);

  // ---- Schemes: sections then previous page
  await nav(page, 'Schemes');
  await page.waitForSelector('main [aria-pressed]');
  check('Schemes shows page Back', await page.getByTestId('page-back').isVisible());
  await page.screenshot({ path: path.join(SP, 'shot-schemes.png') });
  const tiles = page.locator('main button[aria-pressed]');
  await page.locator('main button[aria-pressed]', { hasText: 'Completed' }).first().click();
  await page.waitForTimeout(400);
  const p1 = await pressed(page);
  await page.locator('main button[aria-pressed]', { hasText: 'Delayed' }).first().click();
  await page.waitForTimeout(400);
  const p2 = await pressed(page);
  await back(page);
  const b1 = await pressed(page);
  check('Schemes Back → previous metric', JSON.stringify(b1) === JSON.stringify(p1), `${JSON.stringify(p2)} → ${JSON.stringify(b1)}`);
  await back(page);
  const b2 = await pressed(page);
  check('Schemes Back → no section', b2.length === 0, JSON.stringify(b2));
  await back(page);
  check('Schemes Back → previous page (Overview)', pathOf(page) === '/', pathOf(page));

  // ---- Scheme card drill-in then Back
  await nav(page, 'Schemes');
  await page.waitForSelector('main [aria-pressed]');
  const cardCount = await tiles.count();
  // scheme cards come after the 5 metric tiles
  await tiles.nth(5).click();
  await page.waitForTimeout(600);
  const c1 = await pressed(page);
  await tiles.nth(6).click();
  await page.waitForTimeout(600);
  const c2 = await pressed(page);
  await back(page);
  check('Scheme card Back → previous scheme', JSON.stringify(await pressed(page)) === JSON.stringify(c1), `${JSON.stringify(c2)} → ${JSON.stringify(await pressed(page))} (cards ${cardCount})`);
  await back(page);
  check('Scheme card Back → none', (await pressed(page)).length === 0);

  // ---- Sectors
  await nav(page, 'Sectors');
  await page.waitForSelector('main [aria-pressed]');
  check('Sectors shows page Back', await page.getByTestId('page-back').isVisible());
  await page.locator('main button[aria-pressed]').nth(5).click();
  await page.waitForTimeout(500);
  const s1 = await pressed(page);
  await back(page);
  check('Sectors Back → no section', (await pressed(page)).length === 0, `${JSON.stringify(s1)} → ${JSON.stringify(await pressed(page))}`);
  await back(page);
  check('Sectors Back → previous page (Schemes)', pathOf(page) === '/schemes', pathOf(page));

  // ---- Divisions: region chip + metric
  await nav(page, 'Divisions');
  await page.waitForSelector('main [aria-pressed]');
  await page.locator('main button[aria-pressed]').first().click();
  await page.waitForTimeout(500);
  const d1 = await pressed(page);
  await page.locator('main button[aria-pressed]', { hasText: 'Completed' }).first().click();
  await page.waitForTimeout(500);
  const d2 = await pressed(page);
  await back(page);
  check('Divisions Back → previous section', JSON.stringify(await pressed(page)) === JSON.stringify(d1), `${JSON.stringify(d2)} → ${JSON.stringify(await pressed(page))}`);
  await back(page);
  check('Divisions Back → none', (await pressed(page)).length === 0, JSON.stringify(await pressed(page)));
  await back(page);
  check('Divisions Back → previous page (Schemes)', pathOf(page) === '/schemes', pathOf(page));

  // ---- Funds & UC: view tabs
  await nav(page, 'Funds Flow & UC');
  await page.waitForSelector('[role="tablist"][aria-label="Funds view"]', { timeout: 20000 });
  const tabsSel = (n) => page.locator('[aria-label="Funds view"] [role="tab"]').nth(n);
  const sel = async () => page.$$eval('[aria-label="Funds view"] [aria-selected="true"]', (e) => e.map((x) => x.textContent.trim()));
  const f0 = await sel();
  await tabsSel(1).click();
  await page.waitForTimeout(500);
  const f1 = await sel();
  await tabsSel(2).click();
  await page.waitForTimeout(500);
  await back(page);
  check('Funds Back → previous view', JSON.stringify(await sel()) === JSON.stringify(f1), JSON.stringify(await sel()));
  await back(page);
  check('Funds Back → first view', JSON.stringify(await sel()) === JSON.stringify(f0), JSON.stringify(await sel()));
  await back(page);
  check('Funds Back → previous page (Schemes)', pathOf(page) === '/schemes', pathOf(page));

  // ---- Every other module shows a page Back
  for (const label of ['Projects', 'CoS / EoT', 'Management Action', 'Outstanding Gaps', 'Pre-Monsoon Prep']) {
    await nav(page, label);
    check(`${label} shows page Back`, await page.getByTestId('page-back').isVisible(), pathOf(page));
  }
  await nav(page, 'Overview');
  check('Overview (after nav) has no page Back', (await page.getByTestId('page-back').count()) === 0);

  // ---- Fallback: deep link with no in-app history
  const p2page = await browser.newPage({ viewport: { width: 1366, height: 860 } });
  await p2page.context().addCookies(await page.context().cookies());
  await p2page.goto(BASE + '/gaps');
  await p2page.waitForTimeout(2500);
  if (pathOf(p2page) === '/gaps') {
    await p2page.getByTestId('page-back').click();
    await p2page.waitForTimeout(800);
    check('Fresh tab Back on /gaps → Overview fallback', pathOf(p2page) === '/', pathOf(p2page));
  } else {
    check('Fresh tab reached /gaps', false, pathOf(p2page));
  }
  await p2page.close();

  check('No page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
  fs.writeFileSync(path.join(SP, 'qa1.result.txt'), results.join('\n') + '\n');
  console.log(results.join('\n'));
  await browser.close();
})().catch((e) => {
  console.error('SCRIPT ERROR', e.message);
  fs.writeFileSync(path.join(SP, 'qa1.result.txt'), results.join('\n') + '\nSCRIPT ERROR ' + e.message + '\n');
  process.exit(1);
});
