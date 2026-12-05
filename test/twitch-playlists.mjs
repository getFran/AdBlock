#!/usr/bin/env node
// Checks of the pure playlist pieces of src/twitch/worker.js on synthetic playlists shaped like the ones Purple's
// findings describe (a stitched midroll announced past the last segment, a preroll at MEDIA-SEQUENCE 0, a clean
// backup numbered from another base). No browser, no network:  node test/twitch-playlists.mjs
//
// The worker file is an IIFE over `self`; it is run here with a fake scope and the pieces it exports for tests.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const code = fs.readFileSync(path.join(ROOT, 'src', 'twitch', 'worker.js'), 'utf8');
// `network` answers what the worker asks for itself (tokens' masters, backup playlists) and `toWorker` hands it a
// message as the page would: the last block below plays a whole break against a fake Twitch with them
let network = async () => new Response('');
const listeners = [];
const scope = {
  fetch: (input, init) => network(input, init),
  postMessage() {},
  addEventListener(type, fn) {
    if (type === 'message') listeners.push(fn);
  },
};
const toWorker = (data) => listeners.forEach((fn) => fn({ data }));
const quiet = { ...console, log() {} };
new Function('self', 'console', code)(scope, quiet);
const W = scope.__adblockTwitchWorker;
assert.ok(W, 'the worker did not export its pieces');

let checks = 0;
const check = (name, fn) => {
  fn();
  checks++;
  console.log('ok  ' + name);
};

const t0 = Date.parse('2026-10-15T18:00:00.000Z');
const iso = (ms) => new Date(ms).toISOString();
const HOST = 'https://sae12.playlist.ttvnw.net/v1/playlist/';
const CDN = 'https://video-edge-abc.sae12.abs.hls.ttvnw.net/v1/segment/';

// a live playlist: `count` segments of 2 s from `seq` at `start`, two prefetch lines, the usual DATERANGEs; `liveSeq`
// is Twitch's own count of the window's first segment (EXT-X-TWITCH-LIVE-SEQUENCE), the same as `seq` on a fresh token
function live({ seq, liveSeq = seq, start, count = 14, prefetch = 2, extra = '', dur = 2 }) {
  const lines = ['#EXTM3U', '#EXT-X-VERSION:3', '#EXT-X-TARGETDURATION:6', '#EXT-X-MEDIA-SEQUENCE:' + seq, '#EXT-X-TWITCH-LIVE-SEQUENCE:' + liveSeq];
  lines.push('#EXT-X-DATERANGE:ID="source-1",CLASS="twitch-stream-source",START-DATE="' + iso(start) + '",END-ON-NEXT="YES",X-TV-TWITCH-STREAM-SOURCE="live"');
  lines.push('#EXT-X-DATERANGE:ID="trigger-1",CLASS="twitch-trigger",START-DATE="' + iso(start) + '",END-ON-NEXT="YES",X-TV-TWITCH-TRIGGER-URL="https://video-weaver.example/trigger"');
  for (let i = 0; i < count; i++) {
    lines.push('#EXT-X-PROGRAM-DATE-TIME:' + iso(start + i * dur * 1000));
    lines.push('#EXTINF:' + dur.toFixed(3) + ',live');
    lines.push(CDN + 'live-' + (seq + i) + '.ts');
  }
  for (let i = 0; i < prefetch; i++) lines.push('#EXT-X-TWITCH-PREFETCH:' + CDN + 'live-' + (seq + count + i) + '.ts');
  if (extra) lines.push(extra);
  return lines.join('\n') + '\n';
}

// the same with the last `ads` segments stitched: titles Amazon|..., inside a twitch-stitched-ad range, source Amazon
function stitched({ seq, start, liveCount, ads, podId = 'pod-1' }) {
  const adStart = start + liveCount * 2000;
  const lines = ['#EXTM3U', '#EXT-X-VERSION:3', '#EXT-X-TARGETDURATION:6', '#EXT-X-MEDIA-SEQUENCE:' + seq, '#EXT-X-TWITCH-LIVE-SEQUENCE:' + seq];
  lines.push('#EXT-X-DATERANGE:ID="source-1",CLASS="twitch-stream-source",START-DATE="' + iso(start) + '",END-ON-NEXT="YES",X-TV-TWITCH-STREAM-SOURCE="live"');
  lines.push('#EXT-X-DATERANGE:ID="stitched-ad-' + podId + '",CLASS="twitch-stitched-ad",START-DATE="' + iso(adStart) + '",DURATION=' + (ads * 2 + 0.234).toFixed(3) + ',X-TV-TWITCH-AD-ROLL-TYPE="MIDROLL",X-TV-TWITCH-AD-POD-LENGTH="1",X-TV-TWITCH-AD-AD-SESSION-ID="s1"');
  lines.push('#EXT-X-DATERANGE:ID="quartile-1",CLASS="twitch-ad-quartile",START-DATE="' + iso(adStart) + '",DURATION=1.000,X-TV-TWITCH-AD-QUARTILE="1"');
  lines.push('#EXT-X-DATERANGE:ID="source-2",CLASS="twitch-stream-source",START-DATE="' + iso(adStart) + '",END-ON-NEXT="YES",X-TV-TWITCH-STREAM-SOURCE="Amazon|123"');
  for (let i = 0; i < liveCount; i++) {
    lines.push('#EXT-X-PROGRAM-DATE-TIME:' + iso(start + i * 2000));
    lines.push('#EXTINF:2.000,live');
    lines.push(CDN + 'live-' + (seq + i) + '.ts');
  }
  lines.push('#EXT-X-DISCONTINUITY');
  for (let i = 0; i < ads; i++) {
    lines.push('#EXT-X-PROGRAM-DATE-TIME:' + iso(adStart + i * 2000));
    lines.push('#EXTINF:2.000,Amazon|123');
    lines.push(CDN + 'ad-' + i + '.ts');
  }
  return lines.join('\n') + '\n';
}

check('a live playlist has no ads and no marker', () => {
  const d = W.detectAds(live({ seq: 4680, start: t0 }));
  assert.equal(d.class, 'NONE');
  assert.deepEqual(d.adSegments, []);
  assert.equal(W.newestNumber(live({ seq: 4680, start: t0 })), 4680 + 14 + 2 - 1);
});

check('a twitch-maf-ad slot over live segments is MARKED_LIVE and a clean backup', () => {
  const text = live({ seq: 10, start: t0, extra: '#EXT-X-DATERANGE:ID="maf-1",CLASS="twitch-maf-ad",START-DATE="' + iso(t0) + '",PLANNED-DURATION=60.000,END-ON-NEXT="YES",X-TTV-MAF-AD-PRIMARY-POD="6"' });
  assert.equal(W.detectAds(text).class, 'MARKED_LIVE');
  assert.equal(W.isCleanBackup(text), true);
  assert.deepEqual(W.blankAds(text, [], HOST + 'x.m3u8').uris, []);
});

check('a stitched midroll: the ad segments by title, range and source; the backup with its own announcement is not clean', () => {
  const text = stitched({ seq: 100, start: t0, liveCount: 10, ads: 4 });
  const d = W.detectAds(text);
  assert.equal(d.class, 'SSAI');
  assert.deepEqual(d.adSegments, [10, 11, 12, 13]);
  assert.equal(W.isCleanBackup(text), false);
  // the same break announced past the last segment (B-034): live segments only, prefetch lines to the first ad segments
  const announced = live({ seq: 100, start: t0, count: 14, prefetch: 0 }) + '#EXT-X-TWITCH-PREFETCH:' + CDN + 'live-114.ts\n' + '#EXT-X-DATERANGE:ID="stitched-ad-pod-2",CLASS="twitch-stitched-ad",START-DATE="' + iso(t0 + 15 * 2000) + '",DURATION=8.234,X-TV-TWITCH-AD-ROLL-TYPE="MIDROLL"\n' + '#EXT-X-DISCONTINUITY\n' + '#EXT-X-TWITCH-PREFETCH:' + CDN + 'ad-0.ts\n' + '#EXT-X-TWITCH-PREFETCH:' + CDN + 'ad-1.ts\n';
  const da = W.detectAds(announced);
  assert.equal(da.class, 'MARKED_LIVE');
  assert.equal(W.isCleanBackup(announced), false);
  const blanked = W.blankAds(announced, [], HOST + 'x.m3u8');
  assert.deepEqual(blanked.uris, [CDN + 'ad-0.ts', CDN + 'ad-1.ts']);
  assert.ok(!blanked.text.includes('ad-0.ts') && blanked.text.includes('live-114.ts'), 'only the prefetch lines after the announcement go');
  assert.ok(!blanked.text.includes('#EXT-X-DISCONTINUITY'), "the ad's DISCONTINUITY after the announcement goes too");
  const inside = W.blankAds(stitched({ seq: 100, start: t0, liveCount: 10, ads: 4 }), [10, 11, 12, 13], HOST + 'x.m3u8');
  assert.ok(inside.text.includes('#EXT-X-DISCONTINUITY'), 'a DISCONTINUITY before listed segments stays');
  assert.ok(W.stripAdDateranges(blanked.text).includes('twitch-trigger') && !W.stripAdDateranges(blanked.text).includes('twitch-stitched-ad'));
});

check('merge by date-time replaces every ad segment that a backup covers, keeps the count and the tags', () => {
  const main = stitched({ seq: 100, start: t0, liveCount: 10, ads: 4 });
  // the backup numbers the same moments from another base and its boundaries are 0.9 s earlier (B-054)
  const backup = live({ seq: 5000, start: t0 + 8 * 2000 - 900, count: 14 });
  const merged = W.mergeWithBackups([main, backup]);
  assert.equal(merged.replaced, 4);
  assert.deepEqual(merged.remaining, []);
  // the replaced segments still sit inside the stitched-ad range and under the Amazon stream source: the delivered text
  // is the merge with the ad's own DATERANGE lines stripped (F-20), and only then no segment reads as an ad
  assert.equal(W.detectAds(merged.text).class, 'SSAI', 'before the strip, range and source still mark them');
  assert.equal(W.detectAds(W.stripAdDateranges(merged.text)).class, 'NONE');
  assert.equal(merged.text.split('\n').filter((l) => l.startsWith('#EXTINF')).length, 14);
  assert.ok(merged.text.includes('#EXT-X-DISCONTINUITY') && merged.text.includes('#EXT-X-MEDIA-SEQUENCE:100'));
  assert.ok(!merged.text.includes('Amazon|123\n' + CDN + 'ad-'), 'no ad URI listed');
  // a backup that starts after the ads covers none of them: all remain, and blankAds lists their URIs
  const late = live({ seq: 5000, start: t0 + 20 * 2000, count: 14 });
  const none = W.mergeWithBackups([main, late]);
  assert.equal(none.replaced, 0);
  assert.deepEqual(none.remaining, [10, 11, 12, 13]);
  const blanked = W.blankAds(none.text, none.remaining, HOST + 'x.m3u8');
  assert.deepEqual(blanked.uris, [0, 1, 2, 3].map((i) => CDN + 'ad-' + i + '.ts'));
  assert.equal(blanked.segments, 4);
  assert.ok(blanked.text.includes(CDN + 'ad-0.ts'), 'the lines stay: the URI is answered blank by the fetch hook');
});

check('sequence alignment: the backup gets the numbers the page gives the same moment', () => {
  const page = live({ seq: 4700, start: t0, count: 14 });
  const reference = W.sequenceReference(page);
  assert.deepEqual(reference, { sequence: 4713, time: t0 + 13 * 2000, duration: 2 });
  // backup from a base 3 segments lower, segment boundaries 0.9 s later (B-054, soak h)
  const backup = live({ seq: 4700 + 10 - 3, start: t0 + 10 * 2000 + 900, count: 14 });
  const shift = W.sequenceShift(backup, reference);
  assert.equal(shift, 4, 'the backup segment starting inside page segment 4723 gets 4724: +4 over its own 4720');
  const shifted = W.shiftSequence(backup, shift);
  assert.ok(shifted.includes('#EXT-X-MEDIA-SEQUENCE:' + (4707 + 4)) && shifted.includes('#EXT-X-TWITCH-LIVE-SEQUENCE:4707'));
  assert.equal(W.sequenceShift(live({ seq: 4700, start: t0, count: 14 }), reference), 0, 'same base: no shift');
  // a preroll at MEDIA-SEQUENCE 0 with ad segments only has no reference
  const preroll = stitched({ seq: 0, start: t0, liveCount: 0, ads: 3 });
  assert.equal(W.sequenceReference(preroll, true), null);
  assert.equal(W.newestNumber(preroll), 2);
});

check('page rebase: after a break the page gets the numbers that continue the last delivery', () => {
  // caedrel247, 2026-10-19 15:07: live segments of 1 s, ad segments of 2 s; the last backup delivered ends at 91146
  // (15:07:15.890) and the page comes back with its 91127 at 15:07:17.595, 19 numbers behind
  const t = Date.parse('2026-10-19T15:06:47.890Z');
  const delivered = live({ seq: 91118, start: t, count: 29, dur: 1 });
  const page = live({ seq: 91098, start: t + 705, count: 30, dur: 1 });
  assert.equal(W.pageRebase(page, delivered), 21, 'the page segment starting inside 91147 gets 91148: +21 over its own 91127');
  const rebased = W.shiftSequence(page, 21);
  assert.ok(rebased.includes('#EXT-X-MEDIA-SEQUENCE:' + (91098 + 21)) && rebased.includes('#EXT-X-TWITCH-LIVE-SEQUENCE:91098'));
  assert.equal(W.newestNumber(rebased), 91148 + 2, 'two prefetch lines past 91148');
  // ibai, 2026-10-18 18:46: segments of 2 s on both sides, the page two numbers past the delivery as live HLS goes
  const same = live({ seq: 2129, start: t0, count: 29 });
  assert.equal(W.pageRebase(live({ seq: 2130, start: t0 + 840, count: 30 }), same), 0, 'the page already continues the delivery');
  // caedrel, 2026-10-22 13:04: a pod of 5 with short ad segments left the page 3 numbers ahead of the delivery
  const ahead = live({ seq: 6352, start: t0, count: 29 });
  assert.equal(W.pageRebase(live({ seq: 6356, start: t0 + 1557, count: 30 }), ahead), -3, 'pulled back to the delivery');
  // nothing to go by: no dated segment on one side
  assert.equal(W.pageRebase(page, '#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:5\n'), null);
});

check('variants: the page v2 master and a backup v1 master, picked by quality and codec family', () => {
  const v2 = ['#EXTM3U', '#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1280x720,CODECS="avc1.4D401F,mp4a.40.2",IVS-NAME="720p60",FRAME-RATE=60', HOST + 'a.m3u8', '#EXT-X-STREAM-INF:BANDWIDTH=1000000,RESOLUTION=640x360,CODECS="avc1.4D401F,mp4a.40.2",IVS-NAME="360p30"', HOST + 'b.m3u8'].join('\n');
  const v1 = ['#EXTM3U', '#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID="chunked",NAME="1080p60 (source)",AUTOSELECT=YES,DEFAULT=YES', '#EXT-X-STREAM-INF:BANDWIDTH=6000000,RESOLUTION=1920x1080,CODECS="avc1.64002A,mp4a.40.2",VIDEO="chunked"', HOST + 'c.m3u8', '#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID="720p60",NAME="720p60",AUTOSELECT=YES,DEFAULT=YES', '#EXT-X-STREAM-INF:BANDWIDTH=3200000,RESOLUTION=1280x720,CODECS="avc1.4D401F,mp4a.40.2",VIDEO="720p60"', HOST + 'd.m3u8'].join('\n');
  const page = W.parseVariants(v2);
  assert.deepEqual(page.map((v) => v.name), ['720p60', '360p30']);
  const backup = W.parseVariants(v1);
  assert.deepEqual(backup.map((v) => v.name), ['1080p60 (source)', '720p60']);
  assert.equal(W.pickVariant(backup, { quality: page[0].name, resolution: page[0].resolution, codecs: page[0].codecs }).url, HOST + 'd.m3u8');
  assert.equal(W.pickVariant(backup, { quality: '1080p60' }).url, HOST + 'c.m3u8', 'the (source) suffix does not matter');
  assert.equal(W.pickVariant(backup, { quality: '480p30', resolution: '852x480', codecs: 'avc1.4D401F' }).url, HOST + 'c.m3u8', 'no match: the best of the same family');
});

check('summarize reports the roll type and the ad segment count for the logs', () => {
  const s = W.summarize(stitched({ seq: 100, start: t0, liveCount: 10, ads: 4 }));
  assert.equal(s.cls, 'SSAI');
  assert.equal(s.rollType, 'MIDROLL');
  assert.equal(s.adSegments, 4);
  assert.equal(s.segments, 14);
  assert.equal(s.mediaSequence, 100);
});

// the wait for the tokens in flight when a break finds no backup master (2026-10-25, the preroll at a channel change
// that left 38 s of black screen; 2026-10-31, the same with popout's master in first and the other five 0 to 290 ms
// behind it): it ends when every token settled or when autoplay's master is in, or at the cap, never with the first
// web master alone
{
  const S = W.state;
  const later = (ms, fn) => new Promise((resolve) => setTimeout(() => resolve(fn && fn()), ms));
  S.backups.clear();
  S.pendingAccess.clear();
  assert.equal(await W.awaitBackupMasters(500), null, 'nothing in flight: no wait');
  S.backups.set('site', { variants: [] });
  S.pendingAccess.set('popout', new Promise(() => {}));
  assert.equal(await W.awaitBackupMasters(500), null, 'a master already stored: no wait');
  S.backups.clear();
  S.pendingAccess.clear();
  S.pendingAccess.set('popout', later(40, () => S.backups.set('popout', { variants: [] })));
  S.pendingAccess.set('site', later(120, () => S.backups.set('site', { variants: [] })));
  const all = await W.awaitBackupMasters(2500);
  assert.ok(all >= 110 && all < 1000, 'the first web master does not end the wait, every token settled does: ' + all + ' ms');
  S.backups.clear();
  S.pendingAccess.clear();
  S.pendingAccess.set('popout', later(40, () => S.backups.set('popout', { variants: [] })));
  S.pendingAccess.set('autoplay', later(120, () => S.backups.set('autoplay', { variants: [] })));
  S.pendingAccess.set('site', new Promise(() => {}));
  const low = await W.awaitBackupMasters(2500);
  assert.ok(low >= 110 && low < 1000, "autoplay's master ends the wait with a token still in flight: " + low + ' ms');
  S.backups.clear();
  S.pendingAccess.clear();
  S.pendingAccess.set('site', later(60));
  const failed = await W.awaitBackupMasters(2500);
  assert.ok(failed >= 50 && failed < 1000, 'every token settled without a master: no more waiting: ' + failed + ' ms');
  S.pendingAccess.set('site', later(40, () => S.backups.set('site', { variants: [] })));
  S.pendingAccess.set('popout', new Promise(() => {}));
  const capped = await W.awaitBackupMasters(150);
  assert.ok(capped >= 140 && capped < 1000, 'a web master in and a token hanging: capped by the timeout: ' + capped + ' ms');
  S.backups.clear();
  S.pendingAccess.clear();
  checks++;
  console.log("ok  the wait for the tokens in flight ends with every token settled, with autoplay's master, or at the cap");
}

// Twitch's own count: since 2026-11-19 the page's MEDIA-SEQUENCE grows by the pod at every stitched break and its
// PROGRAM-DATE-TIME runs ahead of the clock by the pod's length (esportmaniacos, 2026-11-20 14:51: a 30 s pod of 16
// numbers over 2 segments of content; the page came back as 4384..4398 dated 14:51:50..14:52:18 at 14:51:54, with
// LIVE-SEQUENCE 4370, while the last backup delivered ended at 4383 dated 14:51:50). EXT-X-TWITCH-LIVE-SEQUENCE is
// the same count on every token (a backup's MEDIA-SEQUENCE equals it), so it numbers the page exactly
check('live sequence: a backup numbers as the stream, the page after a pod 14 above it, nothing without the tag', () => {
  assert.equal(W.liveShift(live({ seq: 4368, start: t0 , count: 15, prefetch: 0 })), 0);
  assert.equal(W.liveShift(live({ seq: 4384, liveSeq: 4370, start: t0 + 32261, count: 15, prefetch: 0 })), -14);
  assert.equal(W.liveShift('#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:5\n'), null);
  assert.equal(W.liveSequence(['#EXT-X-TWITCH-LIVE-SEQUENCE:12']), 12);
});

{
  const S = W.state;
  const posted = [];
  const PAGE = 'https://eus23.playlist.ttvnw.net/v1/playlist/page.m3u8';
  const BACKUP = 'https://eus23.playlist.ttvnw.net/v1/playlist/backup-site.m3u8';
  const reset = () => {
    S.channel = 'esportmaniacos';
    S.pageShift = 0;
    S.pageLive = false;
    S.pageSequence = null;
    S.sequenceShifts.clear();
    S.delivered = null;
    S.lastDelivered = null;
    S.lastBackup = null;
    S.break = null;
    S.adState = 'idle';
    posted.length = 0;
  };
  scope.postMessage = (message) => posted.push(message);
  const restarts = () => posted.filter((m) => m.adblock === 'pause').length;

  // the page before the pod (14:51:18.031 is its 4367 = 4352 + 15), the last backup delivered during it, the page back
  reset();
  const T = Date.parse('2026-11-20T14:50:48.031Z');
  const before = await W.onFetch(live({ seq: 4352, start: T, count: 15, prefetch: 0 }), PAGE);
  assert.ok(before.includes('#EXT-X-MEDIA-SEQUENCE:4352'), 'a page that already counts as the stream keeps its numbers');
  assert.equal(S.pageLive, true);
  assert.deepEqual(S.delivered, { source: 'page', newest: 4366 });
  const delivered = live({ seq: 4369, start: T + 34000, count: 15, prefetch: 0 }); // frontpage at 14:51:52.9: 4369..4383, 14:51:22..14:51:50
  S.source = BACKUP;
  S.delivered = { source: BACKUP, newest: 4383 };
  S.lastDelivered = delivered;
  // the page at 14:51:54.8: numbered 4384..4398 by its own count, dated 14:51:50.261..14:52:18.261, LIVE-SEQUENCE 4370
  const back = live({ seq: 4384, liveSeq: 4370, start: T + 62230, count: 15, prefetch: 0 });
  assert.equal(W.pageRebase(back, delivered), 0, 'by date-time the page looks to continue the delivery: that is the 26 s re-play of the 19th to the 21st');
  const out = await W.onFetch(back, PAGE);
  assert.ok(out.includes('#EXT-X-MEDIA-SEQUENCE:4370'), 'numbered by LIVE-SEQUENCE: ' + out.split('\n')[3]);
  assert.equal(S.pageShift, -14);
  assert.equal(W.newestNumber(out), 4384, 'its newest is the segment after the last one delivered');
  assert.deepEqual(S.delivered, { source: 'page', newest: 4384 });
  assert.equal(restarts(), 0, 'no restart on the way back');
  assert.ok(posted.some((m) => m.adblock === 'event' && m.event.type === 'pageRebased' && m.event.shift === -14 && m.event.live === true), 'the rebase is reported with its source');
  // the next page poll keeps the count without a new report
  posted.length = 0;
  const next = await W.onFetch(live({ seq: 4385, liveSeq: 4371, start: T + 64230, count: 15, prefetch: 0 }), PAGE);
  assert.ok(next.includes('#EXT-X-MEDIA-SEQUENCE:4371'));
  assert.equal(posted.filter((m) => m.adblock === 'event' && m.event.type === 'pageRebased').length, 0);
  checks++;
  console.log('ok  after a pod the page comes back numbered by LIVE-SEQUENCE and continues the delivery, not 26 s behind it');

  // the pod's own window keeps the shift read before it: its first number is the one of the segment it replaced
  const pod = stitched({ seq: 4367, start: T + 30000, liveCount: 0, ads: 3 }).replace('#EXT-X-TWITCH-LIVE-SEQUENCE:4367', '#EXT-X-TWITCH-LIVE-SEQUENCE:4369');
  S.pageShift = -14;
  W.followLiveSequence(pod);
  assert.equal(S.pageShift, -14, 'a window pinned at the pod does not move the page shift');
  checks++;
  console.log("ok  a stitched window does not move the page's shift");

  // the next break, 40 minutes on (15:31:18): the page's dates run 24 s ahead of the clock; the backup polled at
  // 15:31:18.75 lists 5552..5566 (its 5566 dated 15:31:16.031) and the page's last content segment is the same one.
  // By date-time the backup read 12 behind the page (shift +1, newest 5567 against 5579) and F-24 restarted the player
  reset();
  const T2 = Date.parse('2026-11-20T15:30:48.031Z');
  const page = await W.onFetch(live({ seq: 5566, liveSeq: 5552, start: T2 + 24000, count: 15, prefetch: 0 }), PAGE);
  assert.equal(W.newestNumber(page), 5566, "the page's newest in the stream's own count");
  const backup = live({ seq: 5552, start: T2, count: 15, prefetch: 0 });
  const aligned = W.alignSequence(backup, { url: BACKUP + '?token=1' }, page);
  assert.equal(aligned.shift, 0);
  assert.equal(W.newestNumber(aligned.text), 5566, 'the backup lists the same newest segment: parity, no restart');
  S.pageLive = false;
  S.sequenceShifts.clear();
  S.pageSequence = { sequence: 5579, time: T2 + 24000 + 28000, duration: 2 }; // what the date-time path had: 5579 dated 15:31:40
  const dated = W.alignSequence(backup, { url: BACKUP + '?token=2' }, page);
  assert.equal(dated.shift, 1, 'the date-time alignment of the 19th to the 21st');
  assert.equal(W.newestNumber(dated.text), 5567, '12 behind: what restarted the player');
  checks++;
  console.log("ok  at the next break's first poll the backup numbers level with the page by LIVE-SEQUENCE");

  // F-24 with slack: the page's two prefetch numbers and a poll of jitter are not a restart; an unrelated count is
  reset();
  S.source = 'page';
  S.delivered = { source: 'page', newest: 5568 };
  S.source = BACKUP;
  W.followSequence(live({ seq: 5552, start: T2, count: 15, prefetch: 0 })); // newest 5566, two below
  assert.equal(restarts(), 0, 'two numbers back: within the slack');
  assert.deepEqual(S.delivered, { source: BACKUP, newest: 5566 });
  assert.ok(posted.some((m) => m.adblock === 'event' && m.event.type === 'sequenceBack' && m.event.from === 5568 && m.event.to === 5566));
  S.source = 'page';
  S.delivered = { source: 'page', newest: 5570 };
  S.source = BACKUP;
  W.followSequence(live({ seq: 5552, start: T2, count: 15, prefetch: 0 })); // newest 5566, four below
  assert.equal(restarts(), 1, 'four numbers back: restarted as before');
  assert.ok(posted.some((m) => m.adblock === 'event' && m.event.type === 'sequenceRestart'));
  reset();
  scope.postMessage = () => {};
  checks++;
  console.log('ok  a step back within the prefetch slack is not restarted, a larger one is');
}

// Since about 2026-12-01 a stitched midroll reaches every token of the viewer at once, autoplay included, so the
// player sits through the pod on the page's own playlist with its ad segments answered blank. The shape is the break
// of reventxz, 2026-12-05 11:33:09Z (pod of 4, 46 ad segments numbered 4607..4652 while the stream moved 37): before
// it the page counts 4 above the stream; the pod stays listed with the live content under it from 4653; when Twitch
// drops it the page reads 4654..4668 with LIVE-SEQUENCE 4641, 13 above. The player had been given up to 4663 in the
// page's numbers (its 4667 less 4): renumbered to the live count the page ended at 4655 and the player waited 8
// segments, 16 s of buffering until the guardian's pause/play (7 s after the break before it). And a backup that came
// back clean while the player was already on the live content under the pod restarted it (2026-12-04,
// esportmaniacos: sequence back 3839 -> 3831)
{
  const S = W.state;
  const posted = [];
  const asked = [];
  const PAGE = 'https://eus23.playlist.ttvnw.net/v1/playlist/page.m3u8';
  const WEB = ['site', 'popout', 'frontpage', 'mobile_web', 'embed'];
  const LOW = ['autoplay', 'picture-by-picture'];
  const variantUrl = (type) => HOST + 'backup-' + type + '.m3u8';
  const master = (type) => {
    const low = LOW.includes(type);
    return [
      '#EXTM3U',
      '#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID="v",NAME="' + (low ? '360p30' : '1080p60') + '",AUTOSELECT=YES,DEFAULT=YES',
      '#EXT-X-STREAM-INF:BANDWIDTH=' + (low ? 700000 : 6000000) + ',RESOLUTION=' + (low ? '640x360' : '1920x1080') + ',CODECS="avc1.64002A,mp4a.40.2",VIDEO="v"',
      variantUrl(type),
    ].join('\n');
  };
  // the fake Twitch: every token asked through the page is granted, its master lists one variant, and that variant's
  // playlist is whatever `playlists` holds for the type right now
  const playlists = new Map();
  const usher = (type) => 'https://usher.ttvnw.net/api/channel/hls/reventxz.m3u8?sig=s&token=' + encodeURIComponent(JSON.stringify({ player_type: type, platform: 'web' }));
  network = async (input) => {
    const url = String((input && input.url) || input);
    asked.push(url);
    if (url.startsWith('https://usher.ttvnw.net/')) return new Response(master(JSON.parse(new URL(url).searchParams.get('token')).player_type));
    const type = [...WEB, ...LOW].find((t) => url === variantUrl(t));
    return type && playlists.has(type) ? new Response(playlists.get(type)) : new Response('', { status: 404 });
  };
  scope.postMessage = (message) => {
    posted.push(message);
    if (message.adblock !== 'gql') return;
    const variables = JSON.parse(message.body).variables;
    const body = JSON.stringify({ data: { streamPlaybackAccessToken: { value: JSON.stringify({ player_type: variables.playerType, platform: variables.platform }), signature: 'sig' } } });
    queueMicrotask(() => toWorker({ funcName: 'adblockGqlResponse', value: { id: message.id, status: 200, body } }));
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  const events = (type) => posted.filter((m) => m.adblock === 'event' && m.event.type === type).map((m) => m.event);
  const restarts = () => posted.filter((m) => m.adblock === 'pause').length;
  const store = (types) => {
    for (const type of types) S.backups.set(type, { variants: W.parseVariants(master(type)), origin: 'token' });
  };
  const reset = () => {
    S.channel = 'reventxz';
    S.quality = '1080p60';
    S.usherUrl = null;
    S.pageShift = 0;
    S.pageLive = false;
    S.liveAhead = 0;
    S.pageSequence = null;
    S.sequenceShifts.clear();
    S.delivered = null;
    S.lastDelivered = null;
    S.lastBackup = null;
    S.pinnedType = null;
    S.break = null;
    S.adState = 'idle';
    S.source = 'page';
    S.backups.clear();
    S.pendingAccess.clear();
    S.contaminatedUntil.clear();
    S.blankUris.clear();
    S.lastPrewarm = Date.now(); // no prewarm of its own in these checks
    playlists.clear();
    posted.length = 0;
    asked.length = 0;
  };

  // a window pinned at the pod: `ads` ad segments from `seq`, then `liveAfter` live segments under them
  const podWindow = ({ seq, liveSeq, start, ads, liveAfter = 0 }) => {
    const lines = ['#EXTM3U', '#EXT-X-VERSION:3', '#EXT-X-TARGETDURATION:6', '#EXT-X-MEDIA-SEQUENCE:' + seq, '#EXT-X-TWITCH-LIVE-SEQUENCE:' + liveSeq];
    lines.push('#EXT-X-DATERANGE:ID="stitched-ad-pod",CLASS="twitch-stitched-ad",START-DATE="' + iso(start) + '",DURATION=' + (ads * 2).toFixed(3) + ',X-TV-TWITCH-AD-ROLL-TYPE="MIDROLL",X-TV-TWITCH-AD-POD-LENGTH="4",X-TV-TWITCH-AD-AD-SESSION-ID="s1"');
    lines.push('#EXT-X-DATERANGE:ID="source-ad",CLASS="twitch-stream-source",START-DATE="' + iso(start) + '",END-ON-NEXT="YES",X-TV-TWITCH-STREAM-SOURCE="Amazon|123"');
    lines.push('#EXT-X-DISCONTINUITY');
    for (let i = 0; i < ads; i++) {
      lines.push('#EXT-X-PROGRAM-DATE-TIME:' + iso(start + i * 2000));
      lines.push('#EXTINF:2.000,Amazon|123');
      lines.push(CDN + 'ad-' + (seq + i) + '.ts');
    }
    if (liveAfter) {
      lines.push('#EXT-X-DATERANGE:ID="source-live",CLASS="twitch-stream-source",START-DATE="' + iso(start + ads * 2000) + '",END-ON-NEXT="YES",X-TV-TWITCH-STREAM-SOURCE="live"');
      lines.push('#EXT-X-DISCONTINUITY');
    }
    for (let i = 0; i < liveAfter; i++) {
      lines.push('#EXT-X-PROGRAM-DATE-TIME:' + iso(start + (ads + i) * 2000));
      lines.push('#EXTINF:2.000,live');
      lines.push(CDN + 'live-' + (seq + ads + i) + '.ts');
    }
    return lines.join('\n') + '\n';
  };
  const firstNumber = (text) => Number(/#EXT-X-MEDIA-SEQUENCE:(\d+)/.exec(text)[1]);
  const T = Date.parse('2026-12-05T11:32:39.231Z');
  const withAds = podWindow({ seq: 0, liveSeq: 0, start: T, ads: 3 }); // what a token inside the pod lists

  // --- the pod on the page's own playlist, its tail, and the page's numbers when it ends
  reset();
  const before = await W.onFetch(live({ seq: 4592, liveSeq: 4588, start: T, count: 15, prefetch: 0 }), PAGE);
  assert.equal(firstNumber(before), 4588, 'the page before the break, in the stream count');
  assert.deepEqual(S.delivered, { source: 'page', newest: 4602 });
  store([...WEB, ...LOW]);
  for (const type of [...WEB, ...LOW]) playlists.set(type, withAds);
  const pod1 = await W.onFetch(podWindow({ seq: 4607, liveSeq: 4603, start: T + 30000, ads: 20 }), PAGE);
  assert.equal(firstNumber(pod1), 4603, "the pod's first number is the one of the segment it replaced");
  assert.equal(S.break.blanked, 1, 'every type came with ads: the page playlist, its ad segments answered blank');
  assert.deepEqual(S.break.verdicts.site, { ads: 1 });
  assert.deepEqual(S.break.verdicts.autoplay, { ads: 1 });
  assert.deepEqual(S.break.verdicts['picture-by-picture'], { ads: 1 }, 'picture-by-picture is asked too, after autoplay');
  assert.equal(S.delivered.source, 'page');
  await settle();
  // the tail: the whole pod and the live content under it; popout has come back clean, numbered as the stream
  S.contaminatedUntil.clear();
  playlists.set('popout', live({ seq: 4628, start: T + 80000, count: 15, prefetch: 0 })); // newest 4642
  asked.length = 0;
  posted.length = 0;
  const tail = await W.onFetch(podWindow({ seq: 4607, liveSeq: 4640, start: T + 30000, ads: 46, liveAfter: 4 }), PAGE);
  assert.equal(S.delivered.source, 'page', 'the player stays on the page playlist');
  assert.equal(W.newestNumber(tail), 4652, 'with the live segments under the pod, in the numbers it holds');
  assert.equal(asked.length, 0, 'no backup is asked while the player is on the live content under the pod');
  assert.equal(S.break.tail, 1);
  assert.equal(events('pageTail').length, 1);
  assert.equal(restarts(), 0, 'and it is not restarted for a backup that numbers below it');
  await W.onFetch(podWindow({ seq: 4607, liveSeq: 4640, start: T + 30000, ads: 46, liveAfter: 15 }), PAGE);
  assert.deepEqual(S.delivered, { source: 'page', newest: 4663 });
  assert.equal(events('pageTail').length, 1, 'reported once per break');
  // Twitch drops the pod: 4654..4668, LIVE-SEQUENCE 4641
  posted.length = 0;
  const back = await W.onFetch(live({ seq: 4654, liveSeq: 4641, start: T + 122000, count: 15, prefetch: 0 }), PAGE);
  assert.equal(firstNumber(back), 4650, "the page keeps this session's numbers");
  assert.equal(W.newestNumber(back), 4664, 'its newest is the segment after the last one the player was given (by the live count it read 4655, and the player waited 16 s)');
  assert.equal(S.pageShift, -4);
  assert.equal(S.liveAhead, 9, 'the pod put the numbers the player holds 9 ahead of the stream count');
  assert.equal(events('pageRebased').length, 0);
  assert.deepEqual(events('pageKept').map((e) => [e.ahead, e.total]), [[9, 9]]);
  assert.equal(restarts(), 0);
  posted.length = 0;
  const steady = await W.onFetch(live({ seq: 4655, liveSeq: 4642, start: T + 124000, count: 15, prefetch: 0 }), PAGE);
  assert.equal(firstNumber(steady), 4651, 'and goes on with them');
  assert.equal(events('pageKept').length + events('pageRebased').length, 0, 'nothing more to report on the polls after');
  checks++;
  console.log("ok  a pod sat through on the page's playlist: no backup at its tail, and the page keeps its numbers when it ends");

  // --- the break after it: a clean backup numbers level with what the player holds, and the page continues it
  await settle();
  S.adState = 'idle';
  S.break = null;
  S.contaminatedUntil.clear();
  S.backups.clear();
  store(WEB);
  // 15 min on: the page lists 5104..5118 (stream count 5091..5105), then a pod at 5119; site is clean at 5092..5106
  await W.onFetch(live({ seq: 5104, liveSeq: 5091, start: T + 1022000, count: 15, prefetch: 0 }), PAGE);
  assert.deepEqual(S.delivered, { source: 'page', newest: 5114 });
  playlists.set('site', live({ seq: 5092, start: T + 1024000, count: 15, prefetch: 0 }));
  posted.length = 0;
  const swapped = await W.onFetch(podWindow({ seq: 5119, liveSeq: 5106, start: T + 1052000, ads: 2 }), PAGE);
  assert.equal(firstNumber(swapped), 5101, "the backup's stream count plus the 9 the player's numbers run ahead");
  assert.equal(W.newestNumber(swapped), 5115, 'the segment after the last one given: no restart, no wait');
  assert.equal(S.break.backups[0].type, 'site');
  assert.equal(S.break.backups[0].shift, 9);
  assert.equal(restarts(), 0);
  // this pod is 16 numbers for 2 segments of stream: the page comes back 5135..5149 with LIVE-SEQUENCE 5108, 27 above
  S.delivered = { source: variantUrl('site'), newest: 5117 }; // the last backup poll of the break: stream 5108, plus 9
  S.source = variantUrl('site');
  const after = await W.onFetch(live({ seq: 5135, liveSeq: 5108, start: T + 1086000, count: 15, prefetch: 0 }), PAGE);
  assert.equal(S.pageShift, -18, 'back from a backup the page takes the stream count, plus the same 9');
  assert.equal(S.liveAhead, 9);
  assert.equal(firstNumber(after), 5117);
  assert.equal(restarts(), 0);
  checks++;
  console.log('ok  the next break: a clean backup and the page after it number level with what the player holds');

  // --- picture-by-picture: the page's own master is kept, and it is the last resort after autoplay
  reset();
  playlists.set('picture-by-picture', live({ seq: 4590, start: T + 2000, count: 15, prefetch: 0 }));
  const answer = await scope.fetch(usher('picture-by-picture'));
  assert.equal(await answer.text(), '', 'the mini player still gets an empty master');
  assert.equal(S.backups.get('picture-by-picture').origin, 'page', "the page's own picture-by-picture master is kept as a backup");
  await W.onFetch(live({ seq: 4592, liveSeq: 4588, start: T, count: 15, prefetch: 0 }), PAGE);
  store([...WEB, 'autoplay']);
  for (const type of [...WEB, 'autoplay']) playlists.set(type, withAds);
  posted.length = 0;
  const picture = await W.onFetch(podWindow({ seq: 4607, liveSeq: 4603, start: T + 30000, ads: 2 }), PAGE);
  assert.equal(firstNumber(picture), 4590, 'with every other type inside the pod the player gets picture-by-picture');
  assert.deepEqual(S.break.verdicts['picture-by-picture(page)'], { clean: 1 }, "the record says whose master it was: the page's");
  assert.deepEqual(S.break.verdicts.autoplay, { ads: 1 });
  assert.deepEqual(S.break.backups.map((x) => x.type + '@' + x.quality), ['picture-by-picture@360p30']);
  assert.equal(S.pinnedType, null, 'a 360p type is never pinned');
  assert.equal(S.lastBackup, null, 'nor held as the last same-quality playlist');
  await settle();
  // with both 360p types clean, autoplay goes first, as before
  S.contaminatedUntil.clear();
  playlists.set('autoplay', live({ seq: 4591, start: T + 4000, count: 15, prefetch: 0 }));
  await W.onFetch(podWindow({ seq: 4607, liveSeq: 4603, start: T + 30000, ads: 4 }), PAGE);
  assert.equal(S.break.backups[S.break.backups.length - 1].type, 'autoplay');
  await settle();
  reset();
  network = async () => new Response('');
  scope.postMessage = () => {};
  checks++;
  console.log("ok  picture-by-picture: the page's own master is kept and it is the last resort after autoplay");
}

console.log(checks + ' checks passed');
