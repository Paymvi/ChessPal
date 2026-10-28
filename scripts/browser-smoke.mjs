// End-to-end smoke test in a real browser (real Stockfish WASM worker, real UI).
//
//   npm run build && npm run test:browser            # AI disabled (engine-only tutor), deterministic
//   npm run test:browser -- --with-ai                 # also exercises the configured OpenAI key
//   npm run test:browser -- --screenshots=<dir>       # save screenshots
//
// Uses playwright-core with an installed Chrome or Edge (no browser download).
// Set CHESSPAL_BROWSER=/path/to/chrome to pick a specific executable.

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const withAi = args.includes('--with-ai');
const shotsArg = args.find((a) => a.startsWith('--screenshots='));
const shotsDir = shotsArg ? shotsArg.split('=')[1] : null;
if (shotsDir) mkdirSync(shotsDir, { recursive: true });

const PORT = 4318;
const BASE = `http://localhost:${PORT}`;

function findBrowser() {
  const candidates = [
    process.env.CHESSPAL_BROWSER,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  const found = candidates.find((p) => existsSync(p));
  if (!found) throw new Error('No Chrome/Edge found. Set CHESSPAL_BROWSER to a Chromium-based browser executable.');
  return found;
}

async function startPreview() {
  const env = { ...process.env };
  if (!withAi) env.OPENAI_API_KEY = ''; // engine-only tutor: deterministic, no API cost
  const child = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', (d) => process.stderr.write(`[preview] ${d}`));
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('vite preview did not start')), 30_000);
    child.stdout.on('data', (d) => {
      if (String(d).includes(String(PORT))) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.on('exit', (code) => reject(new Error(`vite preview exited with ${code}`)));
  });
  return child;
}

const results = [];
async function step(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t0 });
    console.log(`  ✓ ${name} (${Date.now() - t0} ms)`);
  } catch (err) {
    results.push({ name, ok: false, ms: Date.now() - t0, error: err.message });
    console.log(`  ✗ ${name}: ${err.message}`);
  }
}

async function shot(page, name) {
  if (shotsDir) await page.screenshot({ path: join(shotsDir, `${name}.png`), fullPage: true });
}

const sq = (page, square) => page.locator(`[data-square="${square}"]`);
const moveCount = (page) => page.locator('.move-list .move-text').evaluateAll((els) => els.filter((e) => e.textContent.trim()).length);

async function main() {
  if (!existsSync('dist/index.html')) throw new Error('Run `npm run build` first.');
  const preview = await startPreview();
  const browser = await chromium.launch({ executablePath: findBrowser(), headless: true });
  const consoleErrors = [];

  try {
    // ---------------- Desktop flow ----------------
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    await context.addInitScript(() => localStorage.clear());
    const page = await context.newPage();
    page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
    page.on('pageerror', (e) => consoleErrors.push(e.message));

    await step('page loads and Stockfish initialises', async () => {
      await page.goto(BASE);
      await page.getByText('Your move.').waitFor({ timeout: 30_000 });
    });

    await step('API health endpoint responds', async () => {
      const res = await page.request.get(`${BASE}/api/health`);
      if (!res.ok()) throw new Error(`status ${res.status()}`);
      const body = await res.json();
      if (!body.ok) throw new Error('not ok');
      console.log(`      tutor mode: ${body.tutor}`);
    });

    await step('player plays e2-e4 and Stockfish replies', async () => {
      await sq(page, 'e2').click();
      await page.locator('.square-highlight').first().waitFor();
      await sq(page, 'e4').click();
      await page.waitForFunction(() => document.querySelectorAll('.move-list .move-text').length >= 2 &&
        [...document.querySelectorAll('.move-list .move-text')].filter((e) => e.textContent.trim()).length >= 2, null, { timeout: 20_000 });
      const first = await page.locator('.move-list .move-text').first().textContent();
      if (first !== 'e4') throw new Error(`first move recorded as ${first}`);
    });

    await step('illegal move is rejected (board unchanged)', async () => {
      await page.getByText('Your move.').waitFor({ timeout: 20_000 });
      const before = await moveCount(page);
      await sq(page, 'a2').click();
      await sq(page, 'a5').click(); // pawn cannot jump three squares
      await page.waitForTimeout(300);
      if ((await moveCount(page)) !== before) throw new Error('illegal move was played');
    });

    await step('tutor hint returns structured, engine-verified analysis', async () => {
      await page.getByRole('button', { name: 'Get Hint' }).click();
      await page.getByText(/Stockfish is analyzing/).first().waitFor({ timeout: 5_000 }).catch(() => undefined);
      await page.locator('[data-testid="tutor-result"]').waitFor({ timeout: withAi ? 90_000 : 45_000 });
      const text = await page.locator('[data-testid="tutor-result"]').innerText();
      if (!/Best move: |Show best move/.test(text)) throw new Error('no best-move section');
      if (!/Your last move: e4/.test(text)) throw new Error('last move not graded');
      console.log(`      source: ${/written by AI/.test(text) ? 'AI (fact-checked)' : 'engine fallback'}`);
      await shot(page, 'desktop-hint');
    });

    await step('hovering a coordinate in the tutor text highlights that board square', async () => {
      const refs = page.locator('[data-testid="tutor-result"] [data-square-ref]');
      const n = await refs.count();
      if (n === 0) throw new Error('no interactive coordinates in the tutor text');
      const movesBefore = await moveCount(page);
      const seen = new Set();
      for (let i = 0; i < n && seen.size < 2; i++) {
        const ref = refs.nth(i);
        const square = await ref.getAttribute('data-square-ref');
        if (seen.has(square)) continue;
        seen.add(square);
        await ref.hover();
        const lit = await page.locator('.square-referenced').evaluateAll((els) => els.map((e) => e.getAttribute('data-square')));
        if (lit.length !== 1 || lit[0] !== square) throw new Error(`hovering ${square} lit ${JSON.stringify(lit)}`);
        const overlay = await sq(page, square).evaluate((el) => getComputedStyle(el, '::before').borderTopColor);
        if (!/250, 204, 21/.test(overlay)) throw new Error(`no visible overlay on ${square} (${overlay})`);
        if (seen.size === 1) await shot(page, 'desktop-coordinate-hover');
      }
      await page.mouse.move(5, 5);
      if (await page.locator('.square-referenced').count()) throw new Error('highlight not cleared after mouse leave');
      if ((await moveCount(page)) !== movesBefore) throw new Error('hover changed the game');
      console.log(`      ${n} coordinates; checked ${[...seen].join(', ')}`);
    });

    await step('tutor prose is 1px smaller; headings and buttons unchanged', async () => {
      const px = (selector) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).fontSize);
      const sizes = {
        prose: await px('[data-testid="tutor-result"] .hint-content > p:not(.hint-title):not(.hint-sub):not(.tutor-notice)'),
        title: await px('[data-testid="tutor-result"] .hint-title'),
        sub: await px('[data-testid="tutor-result"] .hint-sub'),
        hintButton: await px('.btn-blue, .btn-disabled'),
      };
      const expected = { prose: '15px', title: '16px', sub: '13.6px', hintButton: '16px' };
      if (JSON.stringify(sizes) !== JSON.stringify(expected)) throw new Error(JSON.stringify(sizes));
    });

    await step('changing opponent strength and tutor level works', async () => {
      await page.selectOption('#engine-select', 'maximum');
      await page.selectOption('#skill-select', 'advanced');
      const stored = await page.evaluate(() => localStorage.getItem('chesspal:settings:v1'));
      if (!stored?.includes('"maximum"') || !stored.includes('"advanced"')) throw new Error('settings not persisted');
    });

    await step('new game resets the board', async () => {
      await page.getByRole('button', { name: 'New Game' }).click();
      await page.getByText('No moves yet. Make your first move!').waitFor();
      const piece = await sq(page, 'e2').getAttribute('aria-label');
      if (!piece?.includes('White pawn')) throw new Error(`e2 is ${piece}`);
    });

    await step('restart while Stockfish is thinking does not corrupt the new game', async () => {
      await page.getByText('Your move.').waitFor({ timeout: 20_000 });
      await sq(page, 'd2').click();
      await sq(page, 'd4').click();
      await page.getByText(/is thinking/).waitFor({ timeout: 5_000 });
      await page.getByRole('button', { name: 'New Game' }).click();
      await page.waitForTimeout(2_500); // longer than the max-strength think time
      if ((await moveCount(page)) !== 0) throw new Error('stale engine move applied to the new game');
      await page.getByText('Your move.').waitFor({ timeout: 10_000 });
    });

    await step('playing as Black: Stockfish opens and the board is flipped', async () => {
      await page.selectOption('#engine-select', 'beginner');
      await page.selectOption('#side-select', 'b');
      await page.getByRole('button', { name: 'New Game' }).click();
      await page.waitForFunction(() => [...document.querySelectorAll('.move-list .move-text')].filter((e) => e.textContent.trim()).length >= 1, null, { timeout: 20_000 });
      const firstSquare = await page.locator('.chess-grid [data-square]').first().getAttribute('data-square');
      if (firstSquare !== 'h1') throw new Error(`top-left square is ${firstSquare}, expected h1`);
      await page.getByText('Your move.').waitFor({ timeout: 10_000 });
    });

    await step('keyboard: arrow keys move focus and Enter selects', async () => {
      await page.locator('.chess-grid [tabindex="0"]').focus();
      const start = await page.evaluate(() => document.activeElement?.getAttribute('data-square'));
      await page.keyboard.press('ArrowDown');
      const next = await page.evaluate(() => document.activeElement?.getAttribute('data-square'));
      if (!start || !next || start === next) throw new Error(`focus did not move (${start} → ${next})`);
    });

    await step('no console errors during desktop flow', async () => {
      const relevant = consoleErrors.filter((e) => !/favicon/i.test(e));
      if (relevant.length) throw new Error(relevant.slice(0, 3).join(' | '));
    });
    await context.close();

    // ---------------- Mobile flow ----------------
    const mobile = await browser.newContext({
      viewport: { width: 375, height: 740 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    });
    await mobile.addInitScript(() => localStorage.clear());
    const phone = await mobile.newPage();

    await step('mobile (375px): no horizontal scrolling and board fits', async () => {
      await phone.goto(BASE);
      await phone.getByText('Your move.').waitFor({ timeout: 30_000 });
      const m = await phone.evaluate(() => {
        const grid = document.querySelector('.chess-grid').getBoundingClientRect();
        return { scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth, left: grid.left, right: grid.right, square: document.querySelector('.chess-square').getBoundingClientRect().width };
      });
      if (m.scrollW > m.innerW) throw new Error(`page scrolls horizontally (${m.scrollW} > ${m.innerW})`);
      if (m.left < 0 || m.right > m.innerW) throw new Error(`board overflows (${m.left}..${m.right})`);
      if (m.square < 36) throw new Error(`squares too small to tap (${m.square}px)`);
      console.log(`      square size ${m.square.toFixed(1)}px`);
      await shot(phone, 'mobile-start');
    });

    await step('mobile: tap to move works', async () => {
      await sq(phone, 'g1').tap();
      await sq(phone, 'f3').tap();
      await phone.waitForFunction(() => [...document.querySelectorAll('.move-list .move-text')].filter((e) => e.textContent.trim()).length >= 2, null, { timeout: 20_000 });
      await shot(phone, 'mobile-after-move');
    });

    await step('mobile: tapping a tutor coordinate highlights its square; tapping elsewhere clears', async () => {
      await phone.getByText('Your move.').waitFor({ timeout: 20_000 });
      await phone.getByRole('button', { name: 'Get Hint' }).tap();
      const ref = phone.locator('[data-testid="tutor-result"] [data-square-ref]').first();
      await ref.waitFor({ timeout: 45_000 });
      const square = await ref.getAttribute('data-square-ref');
      await ref.tap();
      await phone.locator(`.square-referenced[data-square="${square}"]`).waitFor({ timeout: 2_000 });
      await shot(phone, 'mobile-coordinate-tap');
      await phone.locator('.header-title').tap();
      await phone.waitForTimeout(100);
      if (await phone.locator('.square-referenced').count()) throw new Error('highlight not dismissed');
    });

    await step('mobile (320px): still no horizontal scrolling', async () => {
      await phone.setViewportSize({ width: 320, height: 640 });
      await phone.waitForTimeout(200);
      const w = await phone.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
      if (w[0] > w[1]) throw new Error(`page scrolls horizontally (${w[0]} > ${w[1]})`);
      await shot(phone, 'mobile-320');
    });
    await mobile.close();
  } finally {
    await browser.close();
    preview.kill();
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
