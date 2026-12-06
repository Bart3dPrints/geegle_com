// One-off: remote frames from the shell, and the bundled GUST notice.
import { chromium } from '@playwright/test';

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const failures = [];
page.on('requestfailed', (request) => failures.push(`${request.url().slice(0, 80)} ${request.failure()?.errorText}`));
await page.goto(process.argv[2] ?? 'http://127.0.0.1:5001', { waitUntil: 'networkidle' });

const remote = await page.evaluate(async () => {
  const frame = document.createElement('iframe');
  frame.src = 'https://helios-browser.vercel.app/';
  frame.style.cssText = 'position:fixed;top:0;left:0;width:900px;height:600px;z-index:1;border:0';
  document.body.appendChild(frame);
  const loaded = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 20_000);
    frame.addEventListener('load', () => { clearTimeout(timer); resolve(true); });
    frame.addEventListener('error', () => { clearTimeout(timer); resolve(false); });
  });
  await new Promise((resolve) => setTimeout(resolve, 1500));
  return { loaded, nullSrc: !frame.getAttribute('src') };
});
console.log('REMOTE', JSON.stringify(remote));
console.log('FAILURES', JSON.stringify(failures.slice(0, 6), null, 1));
await browser.close();
