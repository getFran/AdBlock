// research probe: what makes a session asked as the Android app get the pod when the browser asks for it? Several
// arms through one real midroll, each an android-app token of its own; the request headers are written by hand
// (node:https), so what is sent is what is listed here.
//   node .cache/arms.mjs <login> <seconds>
import https from 'node:https';
import zlib from 'node:zlib';
const [login, secondsArg] = process.argv.slice(2);
const SECONDS = Number(secondsArg || 900);
const WEB = 'kimne78kx3ncx6brgo4mv6wki5h1ko';
const ANDROID = 'kd1unb4b3q4t58fwlpcbzcbnm76a8fp';
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36';
const BROWSER = { 'User-Agent': CHROME, Origin: 'https://www.twitch.tv', Referer: 'https://www.twitch.tv/', Accept: '*/*', 'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8', 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'cors', 'Sec-Fetch-Dest': 'empty', 'sec-ch-ua': '"Chromium";v="156", "Not_A Brand";v="24"', 'sec-ch-ua-mobile': '?0', 'sec-ch-ua-platform': '"Windows"' };
const NONE = {};
const stamp = () => new Date().toISOString().slice(11, 19);
function call(url, { method = 'GET', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = https.request({ hostname: u.hostname, path: u.pathname + u.search, method, headers: { ...headers, ...(body ? { 'Content-Length': Buffer.byteLength(body) } : {}) } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        let buf = Buffer.concat(chunks);
        const enc = res.headers['content-encoding'];
        try { if (enc === 'gzip') buf = zlib.gunzipSync(buf); else if (enc === 'br') buf = zlib.brotliDecompressSync(buf); } catch { /* as it came */ }
        resolve({ status: res.statusCode, text: buf.toString('utf8') });
      });
    });
    req.on('error', reject);
    req.setTimeout(15000, () => req.destroy(new Error('timeout')));
    if (body) req.write(body);
    req.end();
  });
}
const QUERY = 'query PlaybackAccessToken_Template($login: String!, $isLive: Boolean!, $vodID: ID!, $isVod: Boolean!, $playerType: String!, $platform: String!) { streamPlaybackAccessToken(channelName: $login, params: {platform: $platform, playerBackend: "mediaplayer", playerType: $playerType}) @include(if: $isLive) { value signature __typename } videoPlaybackAccessToken(id: $vodID, params: {platform: $platform, playerBackend: "mediaplayer", playerType: $playerType}) @include(if: $isVod) { value signature __typename }}';
const arms = [];
// headers at each of the three steps; `late`: the playlist is not read until the control is inside the pod
async function arm(name, { client = ANDROID, platform = 'android', token = NONE, usher = NONE, poll = NONE, late = false } = {}) {
  try {
    const body = JSON.stringify({ operationName: 'PlaybackAccessToken_Template', query: QUERY, variables: { login, isLive: true, isVod: false, vodID: '', playerType: 'site', platform } });
    const t = JSON.parse((await call('https://gql.twitch.tv/gql', { method: 'POST', headers: { 'Client-ID': client, 'Content-Type': 'text/plain;charset=UTF-8', ...token }, body })).text);
    const a = t.data && t.data.streamPlaybackAccessToken;
    if (!a) return console.log(`${stamp()} ${name}: no token ${JSON.stringify(t).slice(0, 100)}`);
    const m = await call(`https://usher.ttvnw.net/api/channel/hls/${login}.m3u8?allow_source=true&fast_bread=true&p=${Math.floor(Math.random() * 1e7)}&player_backend=mediaplayer&playlist_include_framerate=true&reassignments_supported=false&sig=${a.signature}&supported_codecs=av1%2Ch265%2Ch264&token=${encodeURIComponent(a.value)}`, { headers: usher });
    const urls = m.text.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('https://'));
    if (!urls.length) return console.log(`${stamp()} ${name}: no master (${m.status} ${m.text.slice(0, 80).replace(/\s+/g, ' ')})`);
    arms.push({ name, url: urls[1] || urls[0], poll, late, polls: 0, ads: 0, first: null, last: null });
  } catch (e) { console.log(`${stamp()} ${name}: ${e.message}`); }
}
await arm('web control (web client id)', { client: WEB, platform: 'web' });
await arm('A  no browser header anywhere');
await arm('B  browser headers on the playlist polls', { poll: BROWSER });
await arm('C  browser headers on the usher request', { usher: BROWSER });
await arm('D  browser headers on the token request', { token: BROWSER });
await arm('E  browser headers on all three', { token: BROWSER, usher: BROWSER, poll: BROWSER });
await arm('F  Chrome User-Agent alone on the polls', { poll: { 'User-Agent': CHROME } });
await arm('G  Origin and Referer alone on the polls', { poll: { Origin: BROWSER.Origin, Referer: BROWSER.Referer } });
await arm('H  no header, playlist first read inside the pod', { late: true });
await arm('I  all browser headers, playlist first read inside the pod', { token: BROWSER, usher: BROWSER, poll: BROWSER, late: true });
console.log(`${stamp()} ${arms.length} arms open on ${login}`);
let pod = null;
const end = Date.now() + SECONDS * 1000;
while (Date.now() < end) {
  const t0 = Date.now();
  await Promise.all(arms.map(async (s) => {
    if (s.late && !pod) return;
    try {
      const text = (await call(s.url, { headers: s.poll })).text;
      s.polls++;
      if (text.includes('twitch-stitched-ad') && text.split('\n').some((l) => /^#EXTINF:[^,]*,(?!live)/.test(l.trim()))) { s.ads++; s.first = s.first || stamp(); s.last = stamp(); }
    } catch { s.errors = (s.errors || 0) + 1; }
  }));
  if (!pod && arms[0].ads) { pod = Date.now(); console.log(`${stamp()} the web control is inside a pod`); }
  if (pod && !arms[0].done && Date.now() - pod > 200000) break;
  await new Promise((r) => setTimeout(r, Math.max(0, 4000 - (Date.now() - t0))));
}
console.log('');
for (const s of arms) console.log(`${s.name.padEnd(56)} polls ${String(s.polls).padStart(3)}  with ad segments ${String(s.ads).padStart(3)}${s.ads ? `  ${s.first}-${s.last}` : ''}${s.errors ? `  errors ${s.errors}` : ''}`);
