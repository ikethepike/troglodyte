// One place to launch the browser for the tools. On a Mac, Chrome with Metal; anywhere else (a CI box, a
// Linux container with no GPU) the bundled Chromium on SwiftShader, which is slow but draws the same picture.
import { chromium } from 'playwright';
import { existsSync } from 'fs';
export async function launch(extra = []) {
  if (process.platform === 'darwin') return chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', ...extra] });
  return chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', ...extra] });
}
