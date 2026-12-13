// Screenshots of rendered emails (test/email-render.mjs output): each in light and dark, at 600 px and 375 px wide, full
// height, headless Chromium. The hosted logo (https://www.powalifta.com/email/mark.png) is served from this repo's
// email/mark.png; every other request is refused (no network). Dark = prefers-color-scheme: dark, which is what Apple
// Mail and iOS Mail apply; Gmail's own inversion is not reproduced here.
//   NODE_PATH=…/node_modules CHROME_PATH=… node test/email-shots.mjs <html-dir> <out-dir> [prefix]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const [dir, outDir, prefix = ''] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const LOGO = fs.readFileSync(path.join(HERE, '..', 'email', 'mark.png'));
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const files = fs.readdirSync(dir).filter(f => f.endsWith('.html')).sort();
let n = 0;
for (const f of files) {
  for (const scheme of ['light', 'dark']) for (const width of [600, 375]) {
    const ctx = await browser.newContext({ viewport: { width, height: 800 }, colorScheme: scheme, deviceScaleFactor: 1, serviceWorkers: 'block' });
    await ctx.route('**/*', r => {
      const u = r.request().url();
      if (u.startsWith('file:')) return r.continue();
      if (u === 'https://www.powalifta.com/email/mark.png') return r.fulfill({ status: 200, contentType: 'image/png', body: LOGO });
      return r.abort();
    });
    const page = await ctx.newPage();
    await page.goto(pathToFileURL(path.join(dir, f)).href);
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(outDir, prefix + f.replace(/\.html$/, '') + '-' + scheme + '-' + width + '.png'), fullPage: true });
    await ctx.close();
    n++;
  }
}
await browser.close();
console.log('email-shots: ' + n + ' screenshots of ' + files.length + ' emails in ' + outDir);
