// research probe: a session asked as the Android app, from a browser page and from node, opened before or inside a
// real pod, read before it or not. Which of them list ad segments while the web control is in its pod?
//   node .cache/matrix.mjs <login> <seconds>
import { chromium } from 'playwright';
const [login, sArg] = process.argv.slice(2);
const SECONDS = Number(sArg || 900);
const WEB = 'kimne78kx3ncx6brgo4mv6wki5h1ko';
const ANDROID = 'kd1unb4b3q4t58fwlpcbzcbnm76a8fp';
const QUERY = 'query PlaybackAccessToken_Template($login: String!, $isLive: Boolean!, $vodID: ID!, $isVod: Boolean!, $playerType: String!, $platform: String!) { streamPlaybackAccessToken(channelName: $login, params: {platform: $platform, playerBackend: "mediaplayer", playerType: $playerType}) @include(if: $isLive) { value signature __typename } videoPlaybackAccessToken(id: $vodID, params: {platform: $platform, playerBackend: "mediaplayer", playerType: $playerType}) @include(if: $isVod) { value signature __typename }}';
const stamp = () => new Date().toISOString().slice(11, 19);
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
await page.goto(`https://www.twitch.tv/${login}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(5000);
// the same two steps in either place
const openIn = {
  node: async (client, platform) => {
    const j = await (await fetch('https://gql.twitch.tv/gql', { method: 'POST', headers: { 'Client-ID': client, 'Content-Type': 'text/plain;charset=UTF-8' }, body: JSON.stringify({ operationName: 'PlaybackAccessToken_Template', query: QUERY, variables: { login, isLive: true, isVod: false, vodID: '', playerType: 'site', platform } }) })).json();
    const a = j.data.streamPlaybackAccessToken;
    const m = await (await fetch(`https://usher.ttvnw.net/api/channel/hls/${login}.m3u8?allow_source=true&fast_bread=true&p=${Math.floor(Math.random() * 1e7)}&player_backend=mediaplayer&playlist_include_framerate=true&reassignments_supported=false&sig=${a.signature}&supported_codecs=av1%2Ch265%2Ch264&token=${encodeURIComponent(a.value)}`)).text();
    const urls = m.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('https://'));
    return { url: urls[1] || urls[0], ip: JSON.parse(a.value).user_ip };
  },
  page: (client, platform) =>
    page.evaluate(
      async ({ login, client, platform, QUERY }) => {
        const j = await (await fetch('https://gql.twitch.tv/gql', { method: 'POST', credentials: 'omit', headers: { 'Client-ID': client, 'Content-Type': 'text/plain;charset=UTF-8' }, body: JSON.stringify({ operationName: 'PlaybackAccessToken_Template', query: QUERY, variables: { login, isLive: true, isVod: false, vodID: '', playerType: 'site', platform } }) })).json();
        const a = j.data.streamPlaybackAccessToken;
        const m = await (await fetch(`https://usher.ttvnw.net/api/channel/hls/${login}.m3u8?allow_source=true&fast_bread=true&p=${Math.floor(Math.random() * 1e7)}&player_backend=mediaplayer&playlist_include_framerate=true&reassignments_supported=false&sig=${a.signature}&supported_codecs=av1%2Ch265%2Ch264&token=${encodeURIComponent(a.value)}`)).text();
        const urls = m.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('https://'));
        return { url: urls[1] || urls[0], ip: JSON.parse(a.value).user_ip };
      },
      { login, client, platform, QUERY },
    ),
};
const readIn = { node: async (url) => (await fetch(url)).text(), page: (url) => page.evaluate(async (u) => (await fetch(u)).text(), url) };
const sessions = [];
async function open(where, client, platform, label, late) {
  try {
    const s = await openIn[where](client, platform);
    sessions.push({ label: `${where.padEnd(4)} ${label}`, where, url: s.url, ip: s.ip, late, polls: 0, ads: 0, first: null, firstRead: null });
  } catch (e) { console.log(`${stamp()} ${where} ${label}: ${e.message}`); }
}
await open('node', WEB, 'web', 'web control', false);
for (const where of ['node', 'page']) {
  await open(where, ANDROID, 'android', 'app, opened before, read all along', false);
  await open(where, ANDROID, 'android', 'app, opened before, first read inside the pod', true);
}
const ips = [...new Set(sessions.map((s) => s.where + ':' + (String(s.ip).includes(':') ? 'IPv6' : 'IPv4')))];
console.log(`${stamp()} ${sessions.length} sessions open; the token's user_ip by place: ${ips.join(', ')}; same address in both: ${new Set(sessions.map((s) => s.ip)).size === 1}`);
let pod = null;
let opened = false;
const end = Date.now() + SECONDS * 1000;
while (Date.now() < end) {
  const t0 = Date.now();
  await Promise.all(sessions.map(async (s) => {
    if (s.late && !pod) return;
    try {
      const text = await readIn[s.where](s.url);
      s.polls++;
      const lines = text.split('\n').map((l) => l.trim());
      const ad = lines.find((l) => l.includes('twitch-stitched-ad'));
      const notLive = lines.filter((l) => /^#EXTINF:[^,]*,(?!live)/.test(l)).length;
      if (!s.firstRead) s.firstRead = `MEDIA-SEQUENCE ${(/#EXT-X-MEDIA-SEQUENCE:(\d+)/.exec(text) || [])[1]}${ad ? ', stitched ad of ' + ((/DURATION=([\d.]+)/.exec(ad) || [])[1] || '?') + ' s ' + ((/POD-LENGTH="(\d+)"/.exec(ad) || [])[1] ? 'pod ' + (/POD-LENGTH="(\d+)"/.exec(ad) || [])[1] : '') + ' ' + ((/ROLL-TYPE="([^"]+)"/.exec(ad) || [])[1] || '') : ''} at ${stamp()}`;
      if (ad && notLive) { s.ads++; s.first = s.first || stamp(); s.last = stamp(); }
    } catch (e) { s.errors = (s.errors || 0) + 1; }
  }));
  if (!pod && sessions[0].ads) { pod = Date.now(); console.log(`${stamp()} the web control is inside a pod`); }
  if (pod && !opened && Date.now() - pod > 6000) {
    opened = true;
    for (const where of ['node', 'page']) await open(where, ANDROID, 'android', 'app, opened inside the pod', false);
    await open('page', WEB, 'web', 'web, opened inside the pod', false);
  }
  if (pod && Date.now() - pod > 190000) break;
  await new Promise((r) => setTimeout(r, Math.max(0, 4000 - (Date.now() - t0))));
}
await browser.close();
console.log('');
for (const s of sessions) console.log(`${s.label.padEnd(52)} polls ${String(s.polls).padStart(3)}  with ad segments ${String(s.ads).padStart(3)}${s.ads ? `  ${s.first}-${s.last}` : ''}  | first read: ${s.firstRead}${s.errors ? ` | errors ${s.errors}` : ''}`);
