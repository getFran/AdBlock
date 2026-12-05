// what does the page's own usher request carry? (no extension: a plain Chromium)
import { chromium } from 'playwright';
const login = process.argv[2];
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
const seen = [];
page.on('request', (r) => { const u = r.url(); if (u.includes('usher.ttvnw.net') && !seen.length) seen.push(u); });
await page.goto(`https://www.twitch.tv/${login}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
for (let i = 0; i < 40 && !seen.length; i++) await new Promise((r) => setTimeout(r, 500));
await browser.close();
if (!seen.length) { console.log('no usher request seen'); process.exit(1); }
const url = new URL(seen[0]);
console.log(url.origin + url.pathname);
for (const [k, v] of url.searchParams) console.log('  ' + k.padEnd(28) + (k === 'token' || k === 'sig' ? '(' + v.length + ' chars)' : v.slice(0, 110)));
