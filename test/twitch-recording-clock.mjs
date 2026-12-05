#!/usr/bin/env node
// Is the broadcast's own recording usable on a channel, and is it on the live stream's clock? For each live channel
// named: the recording the worker would ask for (stream.archiveVideo, a token, its master), where its newest segments
// start, where the live segments of the window start (read with the worker's own mediaStart, from the first bytes of
// each), and which live segment follows the recording's newest one, against what the live count times a segment's
// length would say. No browser: anonymous tokens, as test/twitch-ladders.mjs. Answers of 2026-12-05: reventxz and
// teshrak (fMP4) exact both ways; caedrel and ibai (uneven live segments) exact by the clock and 17 and 6 segments off
// by the count; zeling keeps no archive; esportmaniacos answers 403 (a recording for subscribers).
//   node test/twitch-recording-clock.mjs <login> [<login>...]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const code = fs.readFileSync(path.join(ROOT, 'src', 'twitch', 'worker.js'), 'utf8');
const scope = { fetch: (input, init) => fetch(input, init), postMessage() {}, addEventListener() {} };
new Function('self', 'console', code)(scope, { ...console, log() {} });
const W = scope.__adblockTwitchWorker;
const CLIENT_ID = 'kimne78kx3ncx6brgo4mv6wki5h1ko';
const gql = async (body) => (await fetch('https://gql.twitch.tv/gql', { method: 'POST', headers: { 'Client-ID': CLIENT_ID, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
const HASH = 'ed230aa1e33e07eebb8928504583da78a5173989fadfb1ac94be06a04f3cdbe9';
const token = async (vars) => { const j = await gql({ operationName: 'PlaybackAccessToken', variables: { login: '', vodID: '', isLive: false, isVod: false, playerType: 'site', platform: 'web', ...vars }, extensions: { persistedQuery: { version: 1, sha256Hash: HASH } } }); return j.data.streamPlaybackAccessToken || j.data.videoPlaybackAccessToken; };
const abs = (base, uri) => (/^[a-z][a-z0-9+.-]*:/i.test(uri) ? uri : base + uri);
for (const login of process.argv.slice(2)) {
  try {
    const info = await gql({ query: `query{user(login:"${login}"){stream{id archiveVideo{id status}}}}` });
    const stream = info.data.user && info.data.user.stream;
    if (!stream || !stream.archiveVideo) { console.log(`\n${login}: ${stream ? 'no archive' : 'offline'}`); continue; }
    const vt = await token({ vodID: stream.archiveVideo.id, isVod: true });
    const vmRes = await fetch(`https://usher.ttvnw.net/vod/${stream.archiveVideo.id}.m3u8?allow_source=true&player_backend=mediaplayer&playlist_include_framerate=true&supported_codecs=av1,h265,h264&p=${Math.floor(Math.random() * 1e7)}&sig=${vt.signature}&token=${encodeURIComponent(vt.value)}`);
    const vvs = W.parseVariants(await vmRes.text());
    if (!vvs.length) { console.log(`\n${login}: recording usher ${vmRes.status}`); continue; }
    const lt = await token({ login, isLive: true });
    const lvs = W.parseVariants(await (await fetch(`https://usher.ttvnw.net/api/channel/hls/${login}.m3u8?allow_source=true&fast_bread=true&player_backend=mediaplayer&playlist_include_framerate=true&supported_codecs=av1,h265,h264&p=${Math.floor(Math.random() * 1e7)}&sig=${lt.signature}&token=${encodeURIComponent(lt.value)}`)).text());
    const vv = vvs[vvs.length - 1];
    const lv = lvs.find((v) => v.name === vv.name) || lvs[lvs.length - 1];
    const list = await W.vodList(vv);
    const lp = await (await fetch(lv.url)).text();
    const ll = lp.split('\n').map((l) => l.trim());
    const ls = W.liveSequence(ll);
    const base = lv.url.replace(/[^/]*$/, '');
    const live = [];
    let inf = null, map = null;
    for (const l of ll) {
      if (l.startsWith('#EXT-X-MAP:')) map = abs(base, (/URI="([^"]*)"/.exec(l) || [])[1]);
      else if (l.startsWith('#EXTINF:')) inf = l.slice(8);
      else if (l && !l.startsWith('#')) { live.push({ dur: parseFloat(inf), title: inf.split(',')[1], url: abs(base, l), map }); inf = null; }
    }
    const inPod = ls == null || W.detectAds(lp).class === 'SSAI';
    const n = list.entries.length - 1;
    const e = list.entries[n];
    const vodStarts = [];
    for (const k of [n - 1, n]) vodStarts.push(await W.mediaStart(abs(list.base, list.entries[k].uri), list.entries[k].map ? abs(list.base, list.entries[k].map) : null));
    console.log(`\n${login} ${vv.name}: recording ${n + 1} segments, newest ${e.uri} of ${e.duration}s from ${e.start.toFixed(3)}s on its clock${e.map ? ' (fMP4)' : ''}; live LS ${ls}, ${live.length} segments of ${live[0].dur}s${live[0].map ? ' (fMP4)' : ''}`);
    console.log(`  recording starts: ${n - 1} -> ${vodStarts[0]}  ${n} -> ${vodStarts[1]}  (apart ${vodStarts[0] != null && vodStarts[1] != null ? (vodStarts[1] - vodStarts[0]).toFixed(3) : '?'}s, EXTINF ${list.entries[n - 1].duration})`);
    if (vodStarts[1] == null) continue;
    if (inPod) { console.log('  the live session opened here is inside a pod (a new session often starts with a preroll): its segments are the ad, run this again in a minute'); continue; }
    const vodEnd = vodStarts[1] + e.duration;
    const starts = [];
    for (const [i, seg] of live.entries()) if (i % 3 === 0 || i === live.length - 1) starts.push([i, await W.mediaStart(seg.url, seg.map)]);
    console.log('  live starts: ' + starts.map(([i, p]) => `${ls + i}:${p == null ? '?' : p.toFixed(3)}`).join('  '));
    const [i0, p0] = starts.find(([, p]) => p != null) || [];
    if (p0 == null) continue;
    // every live segment's start from the one measured and the EXTINFs between
    let t = p0;
    const byIndex = new Map([[i0, p0]]);
    for (let i = i0 + 1; i < live.length; i++) { t += live[i - 1].dur; byIndex.set(i, t); }
    t = p0;
    for (let i = i0 - 1; i >= 0; i--) { t -= live[i].dur; byIndex.set(i, t); }
    const check = starts.filter(([i, p]) => p != null && i !== i0).map(([i, p]) => (p - byIndex.get(i)).toFixed(3));
    const after = [...byIndex.entries()].sort((a, b) => a[0] - b[0]).find(([, p]) => p >= vodEnd - 0.05);
    const newestEnd = byIndex.get(live.length - 1) + live[live.length - 1].dur;
    console.log(`  EXTINF sums against measured starts (should be ~0): ${check.join(' ')}`);
    console.log(`  the recording's newest ends at ${vodEnd.toFixed(3)}; live window ${byIndex.get(0).toFixed(3)}..${newestEnd.toFixed(3)} -> the live segment after it: ${after ? `number ${ls + after[0]} (starts ${after[1].toFixed(3)})` : `past the window by ${(vodEnd - newestEnd).toFixed(3)}s`}; by the live count times ${live[0].dur}: number ${Math.round((e.start + e.duration) / live[0].dur)}`);
  } catch (e) { console.log(`\n${login}: ${e.stack || e.message}`); }
}
