// research probe: is there a window at the start of a pod in which a session asked as the Android app is born inside
// it? A web control is read every second; at its first sign of the pod (the stitched-ad marker, announced or with
// segments) app sessions are opened and first read at +0, +2, +4, +8 and +16 s, and sessions opened minutes before are
// first read at +0 and +3 s; one more has been read every 8 s all along.
//   node .cache/join.mjs <login> <seconds>
const [login, sArg] = process.argv.slice(2);
const SECONDS = Number(sArg || 900);
const WEB = 'kimne78kx3ncx6brgo4mv6wki5h1ko';
const ANDROID = 'kd1unb4b3q4t58fwlpcbzcbnm76a8fp';
const QUERY = 'query PlaybackAccessToken_Template($login: String!, $isLive: Boolean!, $vodID: ID!, $isVod: Boolean!, $playerType: String!, $platform: String!) { streamPlaybackAccessToken(channelName: $login, params: {platform: $platform, playerBackend: "mediaplayer", playerType: $playerType}) @include(if: $isLive) { value signature __typename } videoPlaybackAccessToken(id: $vodID, params: {platform: $platform, playerBackend: "mediaplayer", playerType: $playerType}) @include(if: $isVod) { value signature __typename }}';
const stamp = () => new Date().toISOString().slice(11, 23);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function open(client, platform) {
  const j = await (await fetch('https://gql.twitch.tv/gql', { method: 'POST', headers: { 'Client-ID': client, 'Content-Type': 'text/plain;charset=UTF-8' }, body: JSON.stringify({ operationName: 'PlaybackAccessToken_Template', query: QUERY, variables: { login, isLive: true, isVod: false, vodID: '', playerType: 'site', platform } }) })).json();
  const a = j.data.streamPlaybackAccessToken;
  const m = await (await fetch(`https://usher.ttvnw.net/api/channel/hls/${login}.m3u8?allow_source=true&fast_bread=true&p=${Math.floor(Math.random() * 1e7)}&player_backend=mediaplayer&playlist_include_framerate=true&reassignments_supported=false&sig=${a.signature}&supported_codecs=av1%2Ch265%2Ch264&token=${encodeURIComponent(a.value)}`)).text();
  const urls = m.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('https://'));
  return urls[1] || urls[0];
}
const look = (text) => {
  const lines = text.split('\n').map((l) => l.trim());
  const ad = lines.find((l) => l.includes('twitch-stitched-ad'));
  return { ms: Number((/#EXT-X-MEDIA-SEQUENCE:(\d+)/.exec(text) || [])[1]), marker: !!ad, notLive: lines.filter((l) => /^#EXTINF:[^,]*,(?!live)/.test(l)).length, roll: ad ? (/ROLL-TYPE="([^"]+)"/.exec(ad) || [])[1] || '?' : '' };
};
const rows = [];
async function watch(label, url, forSeconds) {
  const row = { label, reads: 0, ads: 0, first: null };
  rows.push(row);
  const end = Date.now() + forSeconds * 1000;
  while (Date.now() < end) {
    try {
      const r = look(await (await fetch(url)).text());
      row.reads++;
      if (!row.first) row.first = `${stamp()} MEDIA-SEQUENCE ${r.ms}${r.marker ? ' marker' : ''}${r.notLive ? ' ' + r.notLive + ' ad segments ' + r.roll : ''}`;
      if (r.notLive) row.ads++;
    } catch { /* a read lost */ }
    await sleep(3000);
  }
}
const control = await open(WEB, 'web');
const unreadA = await open(ANDROID, 'android');
const unreadB = await open(ANDROID, 'android');
const alive = await open(ANDROID, 'android');
console.log(`${stamp()} control and three app sessions open on ${login}`);
const jobs = [watch('app, read every 3 s all along', alive, SECONDS)];
let pod = null;
const end = Date.now() + SECONDS * 1000;
while (Date.now() < end && !pod) {
  const r = look(await (await fetch(control)).text());
  if (r.marker) pod = { at: Date.now(), announced: !r.notLive };
  else await sleep(1000);
}
if (!pod) { console.log('no pod in the window'); process.exit(0); }
console.log(`${stamp()} the web control shows the pod (${pod.announced ? 'announced past its last segment, no ad segment yet' : 'with ad segments'})`);
const at = (delay, fn) => sleep(delay).then(fn);
jobs.push(watch('app, opened minutes before, first read at +0 s', unreadA, 150));
jobs.push(at(3000, () => watch('app, opened minutes before, first read at +3 s', unreadB, 147)));
for (const delay of [0, 2000, 4000, 8000, 16000]) jobs.push(at(delay, async () => watch(`app, opened and first read at +${delay / 1000} s`, await open(ANDROID, 'android'), 150 - delay / 1000)));
jobs.push(watch('web control', control, 150));
await Promise.all(jobs.slice(1));
console.log('');
for (const row of rows) console.log(`${row.label.padEnd(48)} reads ${String(row.reads).padStart(3)}  with ad segments ${String(row.ads).padStart(3)}  | first read: ${row.first}`);
process.exit(0);
