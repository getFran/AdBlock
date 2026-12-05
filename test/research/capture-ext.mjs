// research probe: what the extension really sends for a backup asked as an app. Loads dist/ in Playwright's Chromium,
// opens a channel and prints every gql PlaybackAccessToken request (its Client-ID, whether it carries Authorization,
// the variables) with the token it got (platform, player_type, device and user), and every usher request.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
const login = process.argv[2];
const DIST = path.resolve('dist');
const userDataDir = path.resolve('test', 'profiles', `capture-${Date.now()}`);
fs.mkdirSync(userDataDir, { recursive: true });
const context = await chromium.launchPersistentContext(userDataDir, { channel: 'chromium', headless: false, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`, '--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
try {
  let sw = context.serviceWorkers()[0];
  if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 20000 }).catch(() => null);
  for (let i = 0; sw && i < 100; i++) {
    const ids = await sw.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).map((s) => s.id)).catch(() => []);
    if (ids.includes('twitch')) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  const page = await context.newPage();
  const rows = [];
  context.on('request', (r) => {
    const url = r.url();
    if (url.startsWith('https://gql.twitch.tv/gql')) {
      let body = null;
      try { body = JSON.parse(r.postData() || 'null'); } catch { /* not json */ }
      const ops = Array.isArray(body) ? body : body ? [body] : [];
      for (const op of ops) if (String(op.operationName || '').startsWith('PlaybackAccessToken')) rows.push({ kind: 'token', at: Date.now(), frame: r.frame() ? 'page' : 'worker?', headers: r.headers(), variables: op.variables, request: r });
    } else if (url.includes('usher.ttvnw.net')) rows.push({ kind: 'usher', at: Date.now(), url });
  });
  await page.goto(`https://www.twitch.tv/${login}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(14000);
  for (const row of rows) {
    if (row.kind === 'usher') {
      const u = new URL(row.url);
      let t = {};
      try { t = JSON.parse(u.searchParams.get('token')); } catch { /* none */ }
      console.log(`usher ${u.pathname.split('/').slice(1, 4).join('/')} params=[${[...u.searchParams.keys()].filter((k) => k !== 'token' && k !== 'sig').join(',')}] token: platform=${t.platform} player_type=${t.player_type} device=${t.device_id ? 'yes' : 'no'} user=${t.user_id ? 'yes' : 'no'}`);
      continue;
    }
    const h = row.headers;
    let answer = '';
    try {
      const res = await row.request.response();
      const j = JSON.parse(await res.text());
      const a = (Array.isArray(j) ? j[0] : j).data.streamPlaybackAccessToken;
      const t = JSON.parse(a.value);
      answer = `-> token platform=${t.platform} player_type=${t.player_type} device=${t.device_id ? 'yes' : 'no'} user=${t.user_id ? 'yes' : 'no'}`;
    } catch (e) { answer = '-> (answer not read: ' + e.message.slice(0, 50) + ')'; }
    console.log(`token request  Client-ID=${h['client-id']}  authorization=${h.authorization ? 'yes' : 'no'}  device-id=${h['x-device-id'] ? 'yes' : 'no'}  variables=${JSON.stringify({ playerType: row.variables && row.variables.playerType, platform: row.variables && row.variables.platform })}  ${answer}`);
  }
} finally {
  await context.close();
  fs.rmSync(userDataDir, { recursive: true, force: true });
}
