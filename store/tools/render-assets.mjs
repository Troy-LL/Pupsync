/**
 * Render real popup UI (dev preview + fake student Juan Dela Cruz) and build
 * the store screenshots and homepage product images from it.
 *
 *   cd pupsync && npm install --no-save playwright@1 && npx playwright install chromium
 *   node ../store/tools/render-assets.mjs
 *
 * Uses fictional data on a fresh dev server. Captures the website product
 * images, then renders five 1280×800 store screenshots. No Google login.
 */
import { renderGallery } from './render-gallery.mjs';
import { createServer } from 'node:net';
import { once } from 'node:events';
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(__dirname, '..', '..');
const ext = path.join(repo, 'pupsync');
const require = createRequire(path.join(ext, 'package.json'));
const { chromium } = require('playwright');

const PRODUCT = path.join(repo, 'site', 'assets', 'product');
const SHOTS = path.join(repo, 'store', 'screenshots');
for (const d of [PRODUCT, SHOTS]) fs.mkdirSync(d, { recursive: true });

const socket = createServer();
socket.listen(0, '127.0.0.1');
await once(socket, 'listening');
const PORT = String(socket.address().port);
socket.close();
await once(socket, 'close');
const BASE = 'http://127.0.0.1:' + PORT;
const server = spawn(process.execPath, ['dev/server.js'], { cwd: ext, env: { ...process.env, PORT } });
let browser;
try {
  await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'exit').then(() => { throw new Error('Preview server exited before startup'); })
  ]);
  browser = await chromium.launch();
  const ctx = await browser.newContext({
    viewport: { width: 1100, height: 1400 }, deviceScaleFactor: 2, reducedMotion: 'reduce'
  });
  await ctx.route('**/*', route => route.request().url().startsWith(BASE + '/') ? route.continue() : route.abort());
  await capture(ctx);
  await renderGallery(browser, repo, PRODUCT, SHOTS);
} finally {
  server.kill();
  await browser?.close();
}

async function capture(ctx) {
  // Deterministic standing line ("Looking good, Juan. On track for ...").
  await ctx.addInitScript(() => {
    Math.random = () => 0;
  });
  const page = await ctx.newPage();

  async function fresh(query) {
    await page.goto(`${BASE}/${query}`);
    await page.evaluate(() => localStorage.clear());
    await page.goto(`${BASE}/${query}`);
    await page.waitForTimeout(1200);
  }

  async function shoot(name, selector = '.popup-frame') {
    const el = page.locator(selector).first();
    await el.screenshot({ path: path.join(PRODUCT, name), animations: 'disabled' });
    console.log('  product/', name);
  }

  /**
   * Screenshot the result banner only. It ends on the banner's own bottom edge:
   * the box is cut to whole device pixels inside the banner, and the actions'
   * top shadow is turned off, so no divider or shaded strip shows under it.
   */
  async function shootBanner(name) {
    const tag = await page.addStyleTag({ content: '#state-d .actions { box-shadow: none !important; }' });
    const dpr = await page.evaluate(() => window.devicePixelRatio || 1);
    const r = await page.locator('#state-d .success-banner').first().evaluate((el) => {
      const b = el.getBoundingClientRect();
      return { x: b.left, y: b.top, right: b.right, bottom: b.bottom };
    });
    const x = Math.ceil(r.x * dpr) / dpr;
    const y = Math.ceil(r.y * dpr) / dpr;
    const clip = { x, y, width: Math.floor(r.right * dpr) / dpr - x, height: Math.floor(r.bottom * dpr) / dpr - y };
    await page.screenshot({ path: path.join(PRODUCT, name), clip, animations: 'disabled' });
    await tag.evaluate((node) => node.remove());
    console.log('  product/', name);
  }

  /**
   * Screenshot the union box of several elements, plus padding (CSS px).
   * A selector starting with "text:" uses the box of the element's text only,
   * not its full block width.
   */
  async function shootUnion(name, selectors, pad = 8, target = page, dir = PRODUCT) {
    const boxes = [];
    for (const sel of selectors) {
      const b = sel.startsWith('text:')
        ? await target.evaluate((q) => {
            const el = document.querySelector(q);
            if (!el) return null;
            const range = document.createRange();
            range.selectNodeContents(el);
            const r = range.getBoundingClientRect();
            return { x: r.x + window.scrollX, y: r.y + window.scrollY, width: r.width, height: r.height };
          }, sel.slice(5))
        : await target.locator(sel).first().boundingBox();
      if (b) boxes.push(b);
    }
    const x = Math.max(0, Math.min(...boxes.map((b) => b.x)) - pad);
    const y = Math.max(0, Math.min(...boxes.map((b) => b.y)) - pad);
    const r = Math.max(...boxes.map((b) => b.x + b.width)) + pad;
    const btm = Math.max(...boxes.map((b) => b.y + b.height)) + pad;
    await target.screenshot({ path: path.join(dir, name), clip: { x, y, width: r - x, height: btm - y }, animations: 'disabled' });
    console.log('  product/', name);
  }

  // Popup renders
  await fresh('?scene=schedule');
  await shoot('popup-week-grid.png');
  await shoot('popup-term-line.png', '.semester-section');
  // Tight crop for the homepage holidays tile: just the term line with the no-class count.
  await shootUnion('popup-term-tight.png', ['#term-detected'], 0);
  await shoot('popup-grid-only.png', '#schedule-grid-scroll');
  await page.click('#btn-preview');
  await page.waitForTimeout(300);
  await shoot('popup-preview.png');
  // Crop inside the popup. The dev harness outside the frame is gray.
  const term = await page.locator('.semester-section').boundingBox();
  const button = await page.locator('#btn-import').boundingBox();
  await page.screenshot({
    path: path.join(PRODUCT, 'popup-events.png'),
    clip: { ...term, height: button.y + button.height - term.y + 10 },
    animations: 'disabled'
  });
  // Homepage "Your data" crop: the event list you confirm, and the Import button.
  await shootUnion('popup-preview-crop.png', ['#preview-panel', '#btn-import'], 0);
  await page.click('#btn-preview');
  await page.locator('g.schedule-block[data-code="COMP 013"]').first().click();
  await page.waitForTimeout(300);
  await shoot('popup-chip-edit.png');
  await shoot('popup-editor.png', '#chip-edit-popover');
  // Homepage step 2 crop: the editor where you rename and color a class.
  await shootUnion('popup-chip-crop.png', ['#chip-edit-popover .chip-edit-header', '#chip-edit-popover .swatch-grid-presets'], 4);
  await page.keyboard.press('Escape');
  await page.click('#view-list');
  await page.waitForTimeout(300);
  await shoot('popup-list.png');
  await page.click('#view-grid');
  await page.click('#btn-import');
  await page.waitForSelector('#state-d:not([hidden])', { timeout: 20000 });
  await page.waitForTimeout(300);
  await shoot('popup-import-success.png');
  // Homepage step 3 crop: the "your classes are in Google Calendar" result.
  await shootBanner('popup-success-crop.png');
  await page.click('#btn-again');
  await page.click('#btn-import');
  await page.waitForSelector('#state-d:not([hidden])', { timeout: 20000 });
  await page.waitForTimeout(300);
  await shoot('popup-reimport-unchanged.png');
  await shootBanner('popup-reimport-crop.png');

  // Phone crops for the homepage under 640px: the popup at its compact 320px width.
  await fresh('?scene=schedule');
  await page.evaluate(() => {
    document.body.style.setProperty('--w-grid', '320px');
    document.body.style.setProperty('--dev-frame-w', '320px');
  });
  await page.waitForTimeout(300);
  await shootUnion('popup-term-phone.png', ['#term-detected'], 0);
  await page.click('#btn-preview');
  await page.waitForTimeout(300);
  await shootUnion('popup-preview-phone.png', ['#preview-header', '#preview-list .preview-item:nth-child(4)'], 0);
  await page.click('#btn-preview');
  await page.click('#view-list');
  await page.waitForTimeout(400);
  await shootUnion('popup-list-phone.png', ['#subject-list .subject-row:nth-child(1)', '#subject-list .subject-row:nth-child(2)'], 0);
  await page.click('#btn-import');
  await page.waitForSelector('#state-d:not([hidden])', { timeout: 20000 });
  await page.waitForTimeout(300);
  await shootBanner('popup-success-phone.png');
  // Homepage step 3 (desktop): the result and its one primary, Open Google Calendar.
  await shootUnion('popup-done-crop.png', ['#state-d .success-banner', '#calendar-link'], 0);
  await page.click('#btn-again');
  await page.click('#btn-import');
  await page.waitForSelector('#state-d:not([hidden])', { timeout: 20000 });
  await page.waitForTimeout(300);
  await shootBanner('popup-reimport-phone.png');

  await fresh('?scene=grades&fixture=magna');
  await shoot('popup-gwa-magna.png');

  // Exported week image (real export code)
  await fresh('?scene=schedule');
  const download = page.waitForEvent('download');
  await page.click('#btn-export');
  await (await download).saveAs(path.join(PRODUCT, 'export-week.png'));
  console.log('  product/ export-week.png');

  // Fake SIAS table (the "before")
  const sias = await ctx.newPage();
  await sias.setViewportSize({ width: 900, height: 700 });
  await sias.goto(`${BASE}/dev/capture/fake-sias-schedule.html`);
  await sias.locator('body').screenshot({ path: path.join(PRODUCT, 'sias-table.png') });
  console.log('  product/ sias-table.png');
  // Homepage step 1 crop: header row plus the first three classes, nothing else.
  await sias.setViewportSize({ width: 500, height: 900 });
  await shootUnion('sias-table-crop.png', ['table tr:nth-child(1)', 'table tr:nth-child(4)'], 0, sias);
  // Phone crop: Subject Code, Description and Schedule only, first four classes.
  await sias.setViewportSize({ width: 320, height: 900 });
  await sias.evaluate(() => {
    document.querySelectorAll('tr').forEach((tr, i) => {
      if (i > 4) tr.style.display = 'none';
      [...tr.children].forEach((cell, c) => {
        if (![1, 2, 6].includes(c)) cell.style.display = 'none';
      });
    });
  });
  await sias.locator('table').screenshot({ path: path.join(PRODUCT, 'sias-table-phone.png') });
  console.log('  product/ sias-table-phone.png');
  // Step 1 on phones: the same columns, first two classes only.
  await sias.evaluate(() => {
    document.querySelectorAll('tr').forEach((tr, i) => {
      if (i > 2) tr.style.display = 'none';
    });
  });
  await sias.locator('table').screenshot({ path: path.join(PRODUCT, 'sias-step-phone.png') });
  console.log('  product/ sias-step-phone.png');
  await sias.close();
}
