#!/usr/bin/env node
// Do live sessions opened as Twitch's own apps stay out of an ad pod? Opens, for one live channel and with no account,
// an anonymous web session (the control) and one session per app identity (the public client ids of the Android, iOS
// and TV apps, as src/twitch/worker.js asks for them), and reads every playlist each 4 s for --seconds: the
// stitched-ad marker, segments not titled live, how far the newest segment is behind the clock. When the web session
// enters a pod, a new session per identity is opened as well (a token asked inside the pod), and the app session's
// newest segment is placed on the stream's clock against the broadcast's recording. No browser.
// Answers of 2026-12-05: reventxz 16:18Z and 16:33Z (midrolls) and teshrak 16:23Z (a preroll and eight minutes of
// ads on the web session): every app session clean and at the live edge, old or opened inside the pod.
//   node test/twitch-app-sessions.mjs <login> [seconds=600]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [login, secondsArg] = process.argv.slice(2);
if (!login) throw new Error('usage: node test/twitch-app-sessions.mjs <login> [seconds]');
const SECONDS = Number(secondsArg || 600);
const code = fs.readFileSync(path.join(ROOT, 'src', 'twitch', 'worker.js'), 'utf8');
const scope = { fetch: (input, init) => fetch(input, init), postMessage() {}, addEventListener() {} };
new Function('self', 'console', code)(scope, { ...console, log() {} });
const W = scope.__adblockTwitchWorker;
const CLIENTS = { web: 'kimne78kx3ncx6brgo4mv6wki5h1ko', android: 'kd1unb4b3q4t58fwlpcbzcbnm76a8fp', ios: '85lcqzxpb9bqu9z6ga1ol55du', tv: 'ue6666qo983tsx6so1t0vnawi233wa' };
const HASH = 'ed230aa1e33e07eebb8928504583da78a5173989fadfb1ac94be06a04f3cdbe9';
const QUERY = 'query PlaybackAccessToken_Template($login: String!, $isLive: Boolean!, $vodID: ID!, $isVod: Boolean!, $playerType: String!, $platform: String!) { streamPlaybackAccessToken(channelName: $login, params: {platform: $platform, playerBackend: "mediaplayer", playerType: $playerType}) @include(if: $isLive) { value signature __typename } videoPlaybackAccessToken(id: $vodID, params: {platform: $platform, playerBackend: "mediaplayer", playerType: $playerType}) @include(if: $isVod) { value signature __typename }}';
const stamp = () => new Date().toISOString().slice(11, 19);
const sessions = [];
async function open(client, platform, playerType, tag, persisted) {
  const body = persisted
    ? { operationName: 'PlaybackAccessToken', variables: { login, isLive: true, isVod: false, vodID: '', playerType, platform }, extensions: { persistedQuery: { version: 1, sha256Hash: HASH } } }
    : { operationName: 'PlaybackAccessToken_Template', query: QUERY, variables: { login, isLive: true, isVod: false, vodID: '', playerType, platform } };
  const j = await (await fetch('https://gql.twitch.tv/gql', { method: 'POST', headers: { 'Client-ID': CLIENTS[client], 'Content-Type': 'text/plain;charset=UTF-8', Origin: 'https://www.twitch.tv', Referer: 'https://www.twitch.tv/' }, body: JSON.stringify(body) })).json();
  const a = j.data && j.data.streamPlaybackAccessToken;
  const label = `${client}/${platform}/${playerType}${persisted ? '/persisted' : ''} ${tag}`;
  if (!a) return console.log(`${stamp()} ${label}: no token (${JSON.stringify(j).slice(0, 120)})`);
  const master = await (await fetch(`https://usher.ttvnw.net/api/channel/hls/${login}.m3u8?allow_source=true&fast_bread=true&player_backend=mediaplayer&playlist_include_framerate=true&reassignments_supported=false&supported_codecs=avc1&p=${Math.floor(Math.random() * 1e7)}&sig=${a.signature}&token=${encodeURIComponent(a.value)}`)).text();
  const variants = W.parseVariants(master);
  if (!variants.length) return console.log(`${stamp()} ${label}: no master (${master.slice(0, 100).replace(/\s+/g, ' ')})`);
  const variant = variants.find((v) => v.name.startsWith('720p')) || variants[0];
  sessions.push({ label, client, url: variant.url, variant: variant.name, variants: variants.map((v) => v.name).join('/'), opened: Date.now(), polls: 0, ads: 0, marked: 0, notLive: 0, first: null, last: null, classes: new Set(), lagMax: 0, lagMin: Infinity, kept: null });
  console.log(`${stamp()} opened ${label}: ${variants.map((v) => v.name).join('/')} -> watching ${variant.name}`);
}
await open('web', 'web', 'site', 'old');
for (const [client, platform, type] of [['android', 'android', 'site'], ['ios', 'ios', 'site'], ['tv', 'android_tv', 'site']]) await open(client, platform, type, 'old');
await open('android', 'android', 'site', 'old', true);
let podSeen = null;
let fresh = false;
const end = Date.now() + SECONDS * 1000;
while (Date.now() < end) {
  const t0 = Date.now();
  await Promise.all(sessions.map(async (s) => {
    try {
      const text = await (await fetch(s.url)).text();
      const lines = text.split('\n').map((l) => l.trim());
      s.polls++;
      const titles = lines.filter((l) => l.startsWith('#EXTINF:')).map((l) => l.split(',')[1] || '');
      const notLive = titles.filter((t) => t !== 'live').length;
      const marked = lines.some((l) => l.includes('twitch-stitched-ad'));
      for (const l of lines) { const c = /CLASS="([^"]+)"/.exec(l); if (c) s.classes.add(c[1]); }
      const pdts = lines.filter((l) => l.startsWith('#EXT-X-PROGRAM-DATE-TIME:'));
      const lag = pdts.length ? (Date.now() - Date.parse(pdts[pdts.length - 1].slice(25))) / 1000 : NaN;
      if (!Number.isNaN(lag)) { s.lagMax = Math.max(s.lagMax, lag); s.lagMin = Math.min(s.lagMin, lag); }
      if (marked) s.marked++;
      if (notLive) s.notLive++;
      if (W.detectAds(text).class === 'SSAI') { s.ads++; s.first = s.first || stamp(); s.last = stamp(); }
      s.lastText = text;
      if (podSeen && !s.kept && s.client !== 'web' && Date.now() - podSeen > 20000) s.kept = text;
    } catch (e) { s.errors = (s.errors || 0) + 1; }
  }));
  const web = sessions[0];
  if (!podSeen && web.ads) { podSeen = Date.now(); console.log(`${stamp()} the web session is inside a pod`); }
  if (podSeen && !fresh && Date.now() - podSeen > 12000) {
    fresh = true;
    for (const [client, platform, type] of [['android', 'android', 'site'], ['ios', 'ios', 'site'], ['tv', 'android_tv', 'site'], ['web', 'web', 'site']]) await open(client, platform, type, 'NEW inside the pod');
  }
  if (podSeen && !web.clockDone && Date.now() - podSeen > 30000) {
    web.clockDone = true;
    // is the app session's newest segment the live stream right now? its start on the stream's clock against the
    // recording's newest segment
    try {
      const app = sessions.find((s) => s.client === 'android');
      const lines = app.lastText.split('\n').map((l) => l.trim());
      const segs = lines.filter((l) => l && !l.startsWith('#'));
      const start = await W.mediaStart(segs[segs.length - 1], null);
      const info = await (await fetch('https://gql.twitch.tv/gql', { method: 'POST', headers: { 'Client-ID': CLIENTS.web, 'Content-Type': 'application/json' }, body: JSON.stringify({ query: `query{user(login:"${login}"){stream{archiveVideo{id}}}}` }) })).json();
      const id = info.data.user.stream.archiveVideo.id;
      const vt = (await (await fetch('https://gql.twitch.tv/gql', { method: 'POST', headers: { 'Client-ID': CLIENTS.web, 'Content-Type': 'application/json' }, body: JSON.stringify({ operationName: 'PlaybackAccessToken', variables: { login: '', isLive: false, isVod: true, vodID: id, playerType: 'site', platform: 'web' }, extensions: { persistedQuery: { version: 1, sha256Hash: HASH } } }) })).json()).data.videoPlaybackAccessToken;
      const vm = W.parseVariants(await (await fetch(`https://usher.ttvnw.net/vod/${id}.m3u8?allow_source=true&player_backend=mediaplayer&supported_codecs=avc1&p=1&sig=${vt.signature}&token=${encodeURIComponent(vt.value)}`)).text());
      const list = await W.vodList(vm[vm.length - 1]);
      const e = list.entries[list.entries.length - 1];
      const rec = await W.mediaStart(list.base + e.uri, null);
      console.log(`${stamp()} inside the pod: the android session's newest segment starts at ${start} s on the stream clock; the recording's newest runs ${rec} to ${rec + e.duration} s (so the app session is ${(start - rec - e.duration).toFixed(1)} s past the recording's end: live)`);
    } catch (e) { console.log(`${stamp()} clock check failed: ${e.message}`); }
  }
  await new Promise((r) => setTimeout(r, Math.max(0, 4000 - (Date.now() - t0))));
}
console.log('');
for (const s of sessions) console.log(`${s.label.padEnd(38)} ${s.variant.padEnd(7)} polls ${String(s.polls).padStart(3)} | pod (worker's detector) ${String(s.ads).padStart(3)}${s.ads ? ` ${s.first}-${s.last}` : ''} | stitched marker ${s.marked} | a segment not titled live ${s.notLive} | newest segment ${s.lagMin.toFixed(1)}-${s.lagMax.toFixed(1)} s behind the clock | classes ${[...s.classes].join(',')}`);
const kept = sessions.find((s) => s.kept);
if (kept) { fs.mkdirSync(path.join(ROOT, '.cache'), { recursive: true }); fs.writeFileSync(path.join(ROOT, '.cache', 'app-playlist-in-pod-' + login + '.m3u8'), kept.kept); console.log(`\na playlist of ${kept.label} from inside the pod: .cache/app-playlist-in-pod-${login}.m3u8`); }
