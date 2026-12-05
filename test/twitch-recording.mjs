#!/usr/bin/env node
// Does the Twitch player take the broadcast's own recording in place of a pod? Loads the development build of dist/ in
// Playwright's Chromium, opens a live channel that keeps its past broadcasts, lets it play, and asks the worker for a
// fake break (window.__adblockTwitch.fakeBreak): for --break seconds every poll is answered with the recording's
// newest segments instead of the page's playlist, as in a pod where no backup is free of ads. The video is sampled
// twice a second through the entry, the stretch on the recording and the way back to the page's playlist.
// --pin=720p60 fixes the player's quality (Twitch's own setting in localStorage) so that it does not change rendition on
// the way in, which is the case of a viewer who chose a quality; --shape='{"disc":true,"pdt":"next"}' asks the worker
// for another shape of the recording's playlist.
//   node test/twitch-recording.mjs --twitch=<login> [--warm=25] [--break=60] [--after=40] [--pin=720p60] [--shape=<json>] [--headed]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = process.env.ADBLOCK_DIST ? path.resolve(process.env.ADBLOCK_DIST) : path.join(ROOT, 'dist');
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const flag = (name) => args.includes(`--${name}`);
const login = opt('twitch', null);
if (!login) throw new Error('--twitch=<login> of a live channel that keeps its past broadcasts');
const WARM = Number(opt('warm', 25));
const BREAK = Number(opt('break', 60));
const AFTER = Number(opt('after', 40));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = (ms) => new Date(ms).toISOString().slice(11, 23);
const say = (line) => console.log(line);

const userDataDir = path.join(ROOT, 'test', 'profiles', `recording-${Date.now()}`);
fs.mkdirSync(userDataDir, { recursive: true });
const context = await chromium.launchPersistentContext(userDataDir, {
  channel: 'chromium',
  headless: !flag('headed'),
  viewport: { width: 1280, height: 800 },
  args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`, '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
});
try {
  let sw = context.serviceWorkers()[0];
  if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 20000 }).catch(() => null);
  for (let i = 0; sw && i < 100; i++) {
    const ids = await sw.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).map((s) => s.id)).catch(() => []);
    if (ids.includes('twitch')) break;
    await sleep(100);
  }
  const page = await context.newPage();
  const pin = opt('pin', null);
  if (pin) await context.addInitScript((quality) => { try { localStorage.setItem('video-quality', JSON.stringify({ default: quality })); } catch { /* not this origin */ } }, pin);
  const lines = [];
  page.on('console', (m) => {
    const t = m.text();
    if (t.includes('[AdBlock/twitch')) lines.push({ at: Date.now(), text: t });
  });
  const media = [];
  page.on('requestfinished', (r) => {
    const url = r.url();
    if (/cloudfront\.net\/.+\.(ts|mp4)(\?|$)/.test(url)) media.push({ at: Date.now(), url: url.split('/').slice(-2).join('/') });
  });
  await page.goto(`https://www.twitch.tv/${login}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const sample = () =>
    page
      .evaluate(() => {
        const v = [...document.querySelectorAll('video')].sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
        if (!v) return { at: Date.now(), none: true };
        const q = v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality() : null;
        const ranges = [];
        for (let i = 0; i < v.buffered.length; i++) ranges.push([Math.round(v.buffered.start(i) * 100) / 100, Math.round(v.buffered.end(i) * 100) / 100]);
        return { at: Date.now(), t: Math.round(v.currentTime * 100) / 100, paused: v.paused, ready: v.readyState, w: v.videoWidth, frames: q ? q.totalVideoFrames : null, rate: v.playbackRate, ranges };
      })
      .catch((e) => ({ at: Date.now(), error: e.message }));
  const samples = [];
  const watch = async (seconds, phase) => {
    const end = Date.now() + seconds * 1000;
    while (Date.now() < end) {
      const s = await sample();
      s.phase = phase;
      samples.push(s);
      await page
        .evaluate(() => {
          const gate = document.querySelector('button[data-a-target="content-classification-gate-overlay-start-watching-button"], button[data-a-target="player-overlay-mature-accept"]');
          if (gate) gate.click();
        })
        .catch(() => {});
      await sleep(500);
    }
  };
  say(`watching https://www.twitch.tv/${login}: ${WARM} s of the page's own playlist, ${BREAK} s on the recording, ${AFTER} s after`);
  await watch(WARM, 'warm');
  const shape = opt('shape', null) ? JSON.parse(opt('shape', null)) : null;
  const armed = await page.evaluate(([seconds, asked]) => (window.__adblockTwitch && window.__adblockTwitch.fakeBreak ? (window.__adblockTwitch.fakeBreak(seconds, asked), true) : false), [BREAK, shape]);
  if (!armed) throw new Error('window.__adblockTwitch.fakeBreak is not there: is dist/ the development build?');
  const from = Date.now();
  await watch(BREAK, 'recording');
  const to = Date.now();
  await watch(AFTER, 'after');

  // --- what the worker said
  say('\n--- worker');
  for (const l of lines) if (/recording|fake break|page playlist (numbered|keeps)|sequence back|pause\/play|master \w+ player_type/.test(l.text)) say(`${stamp(l.at)} ${l.text.replace(/^\[AdBlock\/twitch[^\]]*\]\s*/, '').slice(0, 230)}`);
  const events = await page.evaluate(() => (window.__adblockTwitch ? window.__adblockTwitch.events.filter((e) => /playerState|PlayerError|PlayerRecoverableError|playerError|stallRestart|sequence/.test(e.type)) : [])).catch(() => []);
  say('\n--- player events');
  for (const e of events.filter((e) => e.at >= from - 3000)) say(`${stamp(e.at)} ${e.type} ${JSON.stringify({ ...e, at: undefined, type: undefined }).slice(0, 160)}`);
  say('\n--- recording media fetched (the worker reads the first bytes of one or two itself)');
  for (const m of media) say(`${stamp(m.at)} ${m.url}`);
  // --- the video, run-length encoded: phase, moving or not, the buffer ahead, the number of buffered ranges
  say('\n--- video');
  let run = null;
  const flush = () => run && say(`${stamp(run.from)} ${String(Math.round((run.to - run.from) / 100) / 10).padStart(5)} s  ${run.key}  t ${run.t0} -> ${run.t1}  buffer ahead ${run.b0} -> ${run.b1}`);
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1];
    const s = samples[i];
    if (s.none || s.error || a.none || a.error) continue;
    const moved = s.t - a.t;
    const ahead = s.ranges.length ? Math.round((s.ranges[s.ranges.length - 1][1] - s.t) * 10) / 10 : 0;
    const key = `${s.phase.padEnd(9)} ${s.paused ? 'PAUSED' : 'play  '} ready${s.ready} ${moved < -0.5 ? 'BACK ' + moved.toFixed(1) : moved > 1.5 ? 'JUMP +' + moved.toFixed(1) : moved < 0.1 ? 'STILL' : 'moving'} ranges=${s.ranges.length} w=${s.w} rate=${s.rate}`;
    if (!run || run.key !== key) {
      flush();
      run = { key, from: a.at, to: s.at, t0: a.t, t1: s.t, b0: ahead, b1: ahead };
    } else {
      run.to = s.at;
      run.t1 = s.t;
      run.b1 = ahead;
    }
  }
  flush();
  const inBreak = samples.filter((s) => s.at >= from && s.at <= to + AFTER * 1000 && !s.none && !s.error);
  let still = 0;
  let worst = 0;
  let cur = 0;
  for (let i = 1; i < inBreak.length; i++) {
    if (inBreak[i].t - inBreak[i - 1].t < 0.1) {
      still += 0.5;
      cur += 0.5;
      worst = Math.max(worst, cur);
    } else cur = 0;
  }
  const clock = inBreak.length ? inBreak[inBreak.length - 1].t - inBreak[0].t : 0;
  say(`\nfrom the fake break to the end: ${Math.round((inBreak[inBreak.length - 1].at - inBreak[0].at) / 1000)} s of wall clock, the video clock moved ${clock.toFixed(1)} s, not moving ${still} s in all, ${worst} s at most in a row; recording segments fetched: ${media.length}`);
  fs.mkdirSync(path.join(ROOT, '.cache'), { recursive: true });
  const file = path.join(ROOT, '.cache', `recording-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify({ login, samples, lines, media }, null, 1));
  say('samples written to ' + file);
} finally {
  await context.close();
  fs.rmSync(userDataDir, { recursive: true, force: true });
}
