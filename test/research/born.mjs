// research probe: how is a session asked as the Android app born when the browser asks for it? From a page of
// twitch.tv (Chromium, no extension): the token, the short usher query, the first read of the playlist, and then a
// read every 3 s for a while: does it start with a stitched ad, how long, and is it clean afterwards?
//   node .cache/born.mjs <login> [sessions=3] [seconds=45]
import { chromium } from 'playwright';
const [login, nArg, sArg] = process.argv.slice(2);
const N = Number(nArg || 3);
const SECONDS = Number(sArg || 45);
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await context.newPage();
await page.goto(`https://www.twitch.tv/${login}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(6000);
const run = (label, options) =>
  page.evaluate(
    async ({ login, seconds, options, label }) => {
      const QUERY = 'query PlaybackAccessToken_Template($login: String!, $isLive: Boolean!, $vodID: ID!, $isVod: Boolean!, $playerType: String!, $platform: String!) { streamPlaybackAccessToken(channelName: $login, params: {platform: $platform, playerBackend: "mediaplayer", playerType: $playerType}) @include(if: $isLive) { value signature __typename } videoPlaybackAccessToken(id: $vodID, params: {platform: $platform, playerBackend: "mediaplayer", playerType: $playerType}) @include(if: $isVod) { value signature __typename }}';
      const j = await (await fetch('https://gql.twitch.tv/gql', { method: 'POST', credentials: 'omit', headers: { 'Client-ID': options.client, 'Content-Type': 'text/plain;charset=UTF-8' }, body: JSON.stringify({ operationName: 'PlaybackAccessToken_Template', query: QUERY, variables: { login, isLive: true, isVod: false, vodID: '', playerType: 'site', platform: options.platform } }) })).json();
      const a = j.data && j.data.streamPlaybackAccessToken;
      if (!a) return { label, error: JSON.stringify(j).slice(0, 120) };
      const token = JSON.parse(a.value);
      const m = await (await fetch(`https://usher.ttvnw.net/api/channel/hls/${login}.m3u8?allow_source=true&fast_bread=true&p=${Math.floor(Math.random() * 1e7)}&player_backend=mediaplayer&playlist_include_framerate=true&reassignments_supported=false&sig=${a.signature}&supported_codecs=${options.codecs}&token=${encodeURIComponent(a.value)}`, options.init || {})).text();
      const urls = m.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('https://'));
      if (!urls.length) return { label, error: 'no master: ' + m.slice(0, 80) };
      if (options.waitBeforeFirstRead) await new Promise((r) => setTimeout(r, options.waitBeforeFirstRead));
      const reads = [];
      const end = Date.now() + seconds * 1000;
      while (Date.now() < end) {
        const text = await (await fetch(urls[1] || urls[0], options.init || {})).text();
        const lines = text.split('\n').map((l) => l.trim());
        const titles = lines.filter((l) => l.startsWith('#EXTINF:')).map((l) => l.split(',')[1] || '');
        const ad = lines.find((l) => l.includes('twitch-stitched-ad'));
        reads.push({ ms: Number((/#EXT-X-MEDIA-SEQUENCE:(\d+)/.exec(text) || [])[1]), notLive: titles.filter((t) => t !== 'live').length, segs: titles.length, ad: ad ? ((/DURATION=([\d.]+)/.exec(ad) || [])[1] || 'yes') + ' ' + ((/ROLL-TYPE="([^"]+)"/.exec(ad) || [])[1] || '') : '' });
        await new Promise((r) => setTimeout(r, 3000));
      }
      return { label, flags: { platform: token.platform, device_id: token.device_id, user_id: token.user_id, show_ads: token.show_ads, server_ads: token.server_ads }, reads };
    },
    { login, seconds: SECONDS, options, label },
  );
const ANDROID = 'kd1unb4b3q4t58fwlpcbzcbnm76a8fp';
const jobs = [];
for (let i = 0; i < N; i++) jobs.push(run(`android app, read at once #${i + 1}`, { client: ANDROID, platform: 'android', codecs: 'av1%2Ch265%2Ch264' }));
jobs.push(run('android app, codecs avc1', { client: ANDROID, platform: 'android', codecs: 'avc1' }));
jobs.push(run('android app, no referrer', { client: ANDROID, platform: 'android', codecs: 'av1%2Ch265%2Ch264', init: { referrerPolicy: 'no-referrer' } }));
jobs.push(run('android app, first read 20 s after the master', { client: ANDROID, platform: 'android', codecs: 'av1%2Ch265%2Ch264', waitBeforeFirstRead: 20000 }));
const results = await Promise.all(jobs);
await browser.close();
for (const r of results) {
  if (r.error) { console.log(`${r.label}: ${r.error}`); continue; }
  const first = r.reads[0];
  const adReads = r.reads.filter((x) => x.notLive).length;
  console.log(`${r.label.padEnd(48)} token ${JSON.stringify(r.flags)}`);
  console.log(`    first read: MEDIA-SEQUENCE ${first.ms}, ${first.notLive}/${first.segs} segments not live${first.ad ? ', stitched ad ' + first.ad : ''}; reads with ad segments ${adReads} of ${r.reads.length}; last read: MEDIA-SEQUENCE ${r.reads[r.reads.length - 1].ms}, ${r.reads[r.reads.length - 1].notLive} not live`);
  console.log('    ' + r.reads.map((x) => (x.notLive ? 'AD' : 'ok')).join(' '));
}
