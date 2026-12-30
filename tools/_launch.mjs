// One place to launch the browser for the tools. On a Mac, Chrome with Metal; anywhere else (a CI box, a
// Linux container with no GPU) the bundled Chromium on SwiftShader, which is slow but draws the same picture.
import { chromium } from 'playwright';
import { existsSync } from 'fs';
// SLOW=3: a busy machine, or one with no GPU: everything that waits on the page may take three times as long.
const SLOW = +(process.env.SLOW || 1);
export async function launch(extra = []) {
  const browser = await open(extra);
  if (SLOW > 1) { const np = browser.newPage.bind(browser); browser.newPage = async (...a) => { const page = await np(...a), wait = page.waitForFunction.bind(page); page.setDefaultTimeout(30000 * SLOW); page.waitForFunction = (f, arg, o = {}) => wait(f, arg, { ...o, timeout: (o.timeout ?? 30000) * SLOW }); return page; }; }
  return browser;
}
async function open(extra) {
  if (process.platform === 'darwin') return chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', ...extra] });
  return chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', ...extra] });
}
