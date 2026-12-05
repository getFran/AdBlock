// Twitch ad blocking, worker side. This file is bundled first and prepended by src/twitch/page.js to the player's
// own worker script, so it runs in the player worker before Twitch's code and owns its `fetch`.
//
// Ported from Purple Ads Blocker by Arthur Bolsoni, https://github.com/arthurbolsoni/Purple-adblock
// (Apache License 2.0), serviceWorker/src/ as of 2026-10-10:
//   bootstrap.ts, app.controller.ts      the fetch routes: blank URIs, the usher masters, the player's media playlists
//   modules/player/player.ts             stream swap (E4), pinned and contaminated types (F-10), prewarm at the channel
//                                        load and at the page's picture-by-picture request (F-19, F-22), backup sequence
//                                        numbers (F-23), restart when the numbers go back (F-24), backups behind (F-25),
//                                        the backup types asked together (F-26), blank URIs (F-14)
//   modules/player/ad-detector.ts        the ad markers and the three signals of a stitched break (T-203)
//   modules/player/segments.ts           segments read from the playlist lines
//   modules/player/m3u8.ts               merge by PROGRAM-DATE-TIME (F-13), blankAds (F-14), stripAdDateranges (F-20)
//   modules/player/sequence.ts           MEDIA-SEQUENCE against date-time
//   modules/player/blank-segment.ts      BLANK_MP4, from TwitchAdSolutions (MIT, notice below)
//   modules/player/ad-break.ts           the break state machine
//   modules/stream/master.ts, stream.types.ts   variants of a master, picked by quality and codec family (F-11)
//   modules/twitch/twitch.service.ts, page-gql.ts   PlaybackAccessToken through the page, the usher URL (F-08)
// and its findings docs/findings/2026-10-08-backup-behind.md, -blank-segments.md, -prewarm-backups.md,
// 2026-10-09-sequence-numbering.md, -preroll-numbering.md, -prewarm-at-load.md.
//
// Purple's settings are fixed at its defaults of 2026-10-10 (docs/feat.md) except the backup order, which is the one
// decided for this project on 2026-10-15: site, popout, frontpage, mobile_web, embed, then autoplay (platform android,
// 360p) as the last resort, and since 2026-12-05 picture-by-picture (360p) after it, its master the one the page
// itself asks for before a midroll (Purple's app.controller.ts onChannelPicture; left out here until autoplay stopped
// coming back clean). Not ported: pause/play at the break
// edges (Purple's pausePlayOnBreaks, off by default), the reload after a break (reloadAfterAd, off), the popout token
// for the page's own request (forcePopoutToken) and the whitelist. No settings, no UI.
//
// What reaches the player:
//   - outside a break, every playlist as Twitch sent it (a break announced past the last segment loses only the
//     prefetch lines that point at its first ad segments, and those URIs are answered blank);
//   - on a poll with ad segments, the playlist of the first clean backup of the player's quality, its MEDIA-SEQUENCE
//     aligned to the page's numbering; the type that worked goes first next time, a type that came with ads is left
//     out for 2 s, a type whose playlist only announces its own break gets a new token but its live segments are
//     still usable this poll (announcement stripped), before any drop to 360p;
//   - with no clean backup of the player's quality: the announced one sanitized, else the last same-quality backup
//     again if it is under 3 s old (one poll without new segments beats a resolution switch: the picture froze on
//     2026-10-16 in a break that went 1080p60 <-> 360p five times), else autoplay at 360p;
//   - with none of those, the page's playlist with each ad segment replaced by the backup segment at the same
//     date-time, and the ones left listed as they are but answered with the blank segment when the player asks;
//   - and a poll with ad segments while no backup master is stored yet (the first playlist of a channel load, the
//     tokens of the load still in flight) waits up to 2.5 s for the tokens before any of the above: for every one to
//     settle or for autoplay's master, never just the first web master (2026-10-25: three blank segments to a player
//     that had not started yet left 38 s of black screen; 2026-10-31: popout's master alone, born inside the pod like
//     the other five that landed 0 to 290 ms later, left 5 min 20 s of it);
//   - and a player that has been given nothing since its master (the first poll of a load or of a reload) never gets
//     blank segments: the blank is an init segment with no samples, and a player with nothing appended does not start
//     nor poll again. With nothing clean it gets the page's playlist as it came, ad and all, and the next poll swaps;
//   - and a player that sat through a pod on the page's own playlist (blank segments, since 2026-12 the usual case:
//     the midroll reaches every token of the viewer at once) stays on it once live segments follow the pod, and keeps
//     the page's numbers when the break ends: a backup that comes back clean at that point, or the page renumbered to
//     the live count, both read below what the player holds, and it either restarted or waited 7 to 17 s;
//   - and, not from Purple (this project's own, 2026-12-05): with no backup of the player's quality free of ads, the
//     newest segments of the broadcast's own recording, where the channel keeps one. It is the live stream's media
//     cut in 10 s pieces, written by another path than the one that stitches the ads, 10 to 20 s behind: the
//     player sees the last seconds again and then the stream at its own quality for the rest of the pod, and the
//     page's playlist picks up at the segment where the recording ended (read from the media's own timestamps).
//     Before the 360p types and before blank segments; see VOD_LIST_MS and serveVod.
// Diagnostics: console under [AdBlock/twitch:worker], and window.__adblockTwitch on the page (events, breaks, log).

(function (scope) {
  if (scope.__adblockHooked) return;
  scope.__adblockHooked = true;

  const TAG = '[AdBlock/twitch:worker]';
  // true in a release build (build.mjs --release): no console, no playlists kept for a record, no exports for the tests.
  // typeof because test/twitch-playlists.mjs runs this file unbundled, where __RELEASE__ is not defined
  const RELEASE = typeof __RELEASE__ !== 'undefined' && __RELEASE__;
  const request = scope.fetch.bind(scope);
  const CLIENT_ID = 'kimne78kx3ncx6brgo4mv6wki5h1ko';
  const GQL_URL = 'https://gql.twitch.tv/gql#origin=twilight';
  // persisted query hash and template as used by Brave's vaft scriptlet and Purple (docs/server/tokens.md)
  const PLAYBACK_ACCESS_TOKEN_HASH = 'ed230aa1e33e07eebb8928504583da78a5173989fadfb1ac94be06a04f3cdbe9';
  const PLAYBACK_ACCESS_TOKEN_QUERY =
    'query PlaybackAccessToken_Template($login: String!, $isLive: Boolean!, $vodID: ID!, $isVod: Boolean!, $playerType: String!, $platform: String!) { streamPlaybackAccessToken(channelName: $login, params: {platform: $platform, playerBackend: "mediaplayer", playerType: $playerType}) @include(if: $isLive) { value signature __typename } videoPlaybackAccessToken(id: $vodID, params: {platform: $platform, playerBackend: "mediaplayer", playerType: $playerType}) @include(if: $isVod) { value signature __typename }}';

  // F-09, this project's order: the types that gave the player's quality in the probe of 2026-10-15 first
  // Twitch's own apps (2026-12-05). A live token asked with the client id of the Android, iOS or TV app and no
  // account opens a session that the midroll does not reach: the full ladder, the live edge, no ad segment, while the
  // anonymous web session next to it lists the whole pod (APP_BACKUPS below has the measurements). The platform
  // variable alone does nothing (site@android with the web client id carries the ads, 2026-10-24 and Purple's #113):
  // it is the client id that says which app is asking. These go first in the chain; the web types stay behind them
  const APP_CLIENTS = {
    'app:android': { id: 'kd1unb4b3q4t58fwlpcbzcbnm76a8fp', platform: 'android' },
    'app:ios': { id: '85lcqzxpb9bqu9z6ga1ol55du', platform: 'ios' },
    'app:tv': { id: 'ue6666qo983tsx6so1t0vnawi233wa', platform: 'android_tv' },
  };
  const APP_BACKUPS = Object.keys(APP_CLIENTS);
  const APP_ALIVE_MS = 8000; // the first app session's playlist is read this often from the channel load on
  const BACKUP_TYPES = [...APP_BACKUPS, 'site', 'popout', 'frontpage', 'mobile_web', 'embed'];
  const LOW_QUALITY_TYPE = 'autoplay'; // 360p, requested with platform android; never pinned
  // ANSWERED on 2026-10-24, do not re-litigate: the 360p ceiling AND the immunity to an ad pod both belong to the
  // preview player types, so no token is ever both clean and full quality. test/twitch-ladders.mjs showed autoplay
  // and picture-by-picture capped at 360p30 on web, android and ios alike while the five main types give the full
  // ladder on all three, which looked like `site` on android might be the way out. It is not: asked for alongside
  // the others during two real breaks (a preroll on trackingthepros and a midroll caught on page load), it came back
  // `ads@1080p60` in 32 of 34 rounds, the other 2 being rounds where the whole web pool was still clean, while
  // autoplay was clean in all 34. A token created while an ad is running joins it unless it is a preview type.
  const platformOf = (type) => (type === LOW_QUALITY_TYPE ? 'android' : 'web');
  // 2026-12-05: since about the 1st a stitched midroll reaches every token of the viewer at once, autoplay included
  // (32 of 34 midrolls from the 4th to the 5th on five channels: `autoplay=ads@360p` from the first round to the last,
  // the player on blank segments for the whole pod; the same in vaft, video-swap-new and Purple that week, and on an
  // affected account Purple's site@android and picture-by-picture@android of its 2.8.1 came with ads too). The other
  // preview type is the stream the Twitch player itself shows in a corner while a midroll plays: the page asks for
  // its master 3 to 14 s before most midrolls, and Purple keeps that master as a backup. Here it was answered empty
  // and dropped. It is the second low-quality last resort, after autoplay: 360p, never pinned. NOT VERIFIED on an
  // affected account when written: the break's `verdicts` in the record say what it answered
  const PICTURE_TYPE = 'picture-by-picture';
  const LOW_QUALITY_TYPES = [LOW_QUALITY_TYPE, PICTURE_TYPE];
  const isLowQuality = (type) => LOW_QUALITY_TYPES.includes(type);
  // F-10 had 5 s for a type whose backup had ads; with five web types that each come back with ads within seconds of a
  // fresh token, 5 s left the pool empty 5 times in one 84 s break (esportmaniacos, 2026-10-16) and the player went to
  // 360p each time. A fresh token is ready in 0.3 s: 2 s is enough to let it answer
  const CONTAMINATED_MS = 2000;
  const HOLD_MS = 3000; // a same-quality backup playlist this fresh is given again rather than dropping to 360p or restarting the player for backups one number behind
  const BLANK_TTL_MS = 120000; // F-14: an ad URI is answered blank this long after the last poll that listed it
  const PREWARM_MS = 60000; // F-19: at most one prewarm per this many ms
  const FIRST_BACKUP_WAIT_MS = 2500; // a break with no backup master stored yet waits this long for the tokens in flight (2026-10-25)
  const RECOVERING_MS = 10000; // ad-break.ts: clean polls this long after a break bring the state back to idle
  const PAGE_GQL_TIMEOUT_MS = 5000;
  const MAIN_SOURCE = 'page';
  const SEQUENCE_TOLERANCE = 0.05; // sequence.ts: PROGRAM-DATE-TIME jitter, in segments
  // F-24 is for numbers that never come. In Twitch's own numbering (LIVE-SEQUENCE, below) a backup can only read a few
  // numbers below the last delivery: the page's two prefetch lines and one poll of jitter, which the live edge covers
  // within two polls while the player holds what it prefetched. A step back that small is not restarted
  const SEQUENCE_SLACK = 3;
  // The broadcast's own recording (2026-12-05). While a channel keeps its past broadcasts, the live stream is written
  // as a VOD as it goes (stream.archiveVideo, status RECORDING): an EVENT playlist on CloudFront that grows by one
  // segment every 10 s, 5 to 10 s behind the clock, with the same renditions and names as the live master. It is not
  // made by the server that stitches the ads: through the midroll of reventxz at 13:34Z it went on listing content
  // while every live session listed 64 s of ad segments. And it is the same media: 1650.ts held PTS 16562.033 to
  // 16571.999, and the live segment dated 13:34:51 was PTS 16570.033 to 16571.999, its last fifth (same PIDs, same
  // timeline; segment k of the recording is the live count's numbers 5k to 5k+4 there). So with no backup free of
  // ads the player is given the recording's newest segments in place of the pod: the stream at its own quality, one
  // recording segment or two behind, instead of a still picture. Not every channel has it (no archive; a recording
  // only subscribers may ask for answers 403), and then the pod is what it was
  const VOD_LIST_MS = 2000; // the recording's playlist is asked at most this often
  const VOD_BEHIND_MAX_S = 40; // a recording whose newest segment starts further back than this is not used
  const VOD_STALE_MS = 45000; // a recording that listed nothing new for this long is given up for the break
  const VOD_AGE_MS = 10 * 60000; // its master is asked again after this long, and at every channel load
  const VOD_SOURCE = 'recording:';
  // how the recording's playlist is written: a discontinuity before its first segment, and its segments dated as if
  // the first one were what follows the segment the player holds ('next'), which is how Twitch dates the content after
  // a pod of its own. Dated as the content they are ('content'), a first segment that began 21 s back was refused
  // with "Outside live window" (ibai, live segments of 4.2 s and recording segments of 12.5 s: 11 s of buffering);
  // 12 s back passed. The fake break can ask for another shape, to see what the player does with it
  const VOD_SHAPE = { disc: true, pdt: 'next' };

  // --- blank segment (F-14) --------------------------------------------------------------------------
  // BLANK_MP4 is copied verbatim from TwitchAdSolutions' vaft script, vaft/vaft-ublock-origin.js (hookWorkerFetch,
  // `BLANK_MP4`), by way of Purple's blank-segment.ts:
  //   by ryanbr, the maintained fork: https://github.com/ryanbr/TwitchAdSolutions/blob/74f1248f22a61fcbb559882f93cb60ca25b414e8/vaft/vaft-ublock-origin.js
  //   by pixeltris, the original project: https://github.com/pixeltris/TwitchAdSolutions
  // It is an fMP4 init segment only (ftyp + moov with an mp4a and an avc1 track, no samples): the player gets a valid
  // file with nothing to play instead of the ad.
  //
  // MIT License (TwitchAdSolutions: pixeltris/TwitchAdSolutions and its fork ryanbr/TwitchAdSolutions)
  // Copyright (c) 2020-present TwitchAdSolutions Contributors
  // Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
  // documentation files (the "Software"), to deal in the Software without restriction, including without limitation
  // the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and
  // to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above
  // copyright notice and this permission notice shall be included in all copies or substantial portions of the
  // Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT
  // LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT
  // SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
  // OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
  // DEALINGS IN THE SOFTWARE.
  const BLANK_MP4 =
    'AAAAKGZ0eXBtcDQyAAAAAWlzb21tcDQyZGFzaGF2YzFpc282aGxzZgAABEltb292AAAAbG12aGQAAAAAAAAAAAAAAAAAAYagAAAA' +
    'AAABAAABAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAADAAABqHRyYWsAAABcdGtoZAAAAAMAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAQAAAAAAAAAAAAAA' +
    'AAAAAAEAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAURtZGlhAAAAIG1kaGQAAAAAAAAAAAAAAAAAALuAAAAAAFXEAAAAAAAt' +
    'aGRscgAAAAAAAAAAc291bgAAAAAAAAAAAAAAAFNvdW5kSGFuZGxlcgAAAADvbWluZgAAABBzbWhkAAAAAAAAAAAAAAAkZGluZgAA' +
    'ABxkcmVmAAAAAAAAAAEAAAAMdXJsIAAAAAEAAACzc3RibAAAAGdzdHNkAAAAAAAAAAEAAABXbXA0YQAAAAAAAAABAAAAAAAAAAAA' +
    'AgAQAAAAALuAAAAAAAAzZXNkcwAAAAADgICAIgABAASAgIAUQBUAAAAAAAAAAAAAAAWAgIACEZAGgICAAQIAAAAQc3R0cwAAAAAA' +
    'AAAAAAAAEHN0c2MAAAAAAAAAAAAAABRzdHN6AAAAAAAAAAAAAAAAAAAAEHN0Y28AAAAAAAAAAAAAAeV0cmFrAAAAXHRraGQAAAAD' +
    'AAAAAAAAAAAAAAACAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAoAA' +
    'AAFoAAAAAAGBbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAA9CQAAAAABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAA' +
    'AABWaWRlb0hhbmRsZXIAAAABLG1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwg' +
    'AAAAAQAAAOxzdGJsAAAAoHN0c2QAAAAAAAAAAQAAAJBhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAoABaABIAAAASAAAAAAA' +
    'AAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGP//AAAAOmF2Y0MBTUAe/+EAI2dNQB6WUoFAX/LgLUBAQFAAAD6A' +
    'AA6mDgAAHoQAA9CW7y4KAQAEaOuPIAAAABBzdHRzAAAAAAAAAAAAAAAQc3RzYwAAAAAAAAAAAAAAFHN0c3oAAAAAAAAAAAAAAAAA' +
    'AAAQc3RjbwAAAAAAAAAAAAAASG12ZXgAAAAgdHJleAAAAAAAAAABAAAAAQAAAC4AAAAAAoAAAAAAACB0cmV4AAAAAAAAAAIAAAAB' +
    'AACCNQAAAAACQAAA';
  let blankBytes = null;
  // a new Response for each request (a body can be read once)
  function blankSegment() {
    if (!blankBytes) blankBytes = Uint8Array.from(atob(BLANK_MP4), (c) => c.charCodeAt(0));
    return new Response(blankBytes.slice(), { headers: { 'Content-Type': 'video/mp4' } });
  }

  // --- state and messaging -----------------------------------------------------------------------------

  const state = {
    channel: null,
    usherUrl: null,
    quality: null, // name of the variant the player polls (720p60...)
    playerVariants: new Map(), // variant URL without query -> variant of the player's master
    pbypVariants: new Set(), // variant URLs of the page's picture-by-picture masters: never the player's playlist
    backups: new Map(), // playerType -> { variants, token, at }: the stored master of each backup type
    pendingAccess: new Map(), // playerType -> token request in flight
    pinnedType: null, // F-10: type of the last clean backup delivered
    contaminatedUntil: new Map(), // F-10: type -> time until which it is skipped
    blankUris: new Map(), // F-14: ad URI -> time of the last poll that listed it
    lastPrewarm: -Infinity,
    pageSequence: null, // F-23: newest live segment of the last page playlist without ads
    sequenceShifts: new Map(), // F-23: backup variant URL -> shift, for the current break
    source: MAIN_SOURCE, // F-24: where the playlist being built comes from
    delivered: null, // F-24: { source, newest } of the last playlist given to the player
    lastDelivered: null, // the text of that playlist, the reference when the page's own playlist comes back
    pageShift: 0, // what the page's own MEDIA-SEQUENCE gets so that it continues the last delivery after a break, until the next master
    pageLive: false, // the page's playlists carry EXT-X-TWITCH-LIVE-SEQUENCE: pageShift comes from it and every backup numbers alike
    liveAhead: 0, // how far the numbers the player holds run ahead of the live stream's own count (a pod sat through on the page's playlist), until the next master
    liveContent: null, // { number, duration, endTime }: the newest content segment given to the player, in the live count; its length; the date-time where it ends
    kind: 'live', // what the playlist being built is: live (the page's or a backup's, in the live count), pod (the page's with ad segments), vod (the recording)
    vod: null, // the broadcast's own recording: { channel, id, variants, at }, id null when there is none to use
    vodPending: null, // its request in flight
    vodLists: new Map(), // recording variant URL -> { at, entries, base }
    vodRun: null, // while the player is on the recording: { key, offset, first, newest, newestAt, exact, clock, contentEnd, end, number, pdt }
    vodEntry: null, // the entry in flight
    fakeShape: null, // development: the playlist shape a fake break asked for
    fakeBreakUntil: 0, // development: until then every poll is served as a pod with no clean backup (window.__adblockTwitch.fakeBreak)
    lastBackup: null, // { text, at, quality, source } of the last same-quality backup delivered, for HOLD_MS
    adState: 'idle', // ad-break.ts: idle | ad | recovering
    endedAt: 0,
    break: null, // accounting of the current break, posted to the page at its end
    seenClasses: new Set(),
    polls: 0,
    blankAnswered: 0,
    gqlHeaders: {},
    gqlPending: new Map(),
    gqlNext: 1,
    recent: [], // the last playlist texts seen (player polls, backups, what was delivered): the evidence of a break
  };

  const post = (message) => {
    try {
      scope.postMessage(message);
    } catch {
      // the page is gone
    }
  };
  const log = (...args) => {
    if (RELEASE) return;
    console.log(TAG, ...args);
    post({ adblock: 'log', args: args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))) });
  };
  const emit = (type, data) => post({ adblock: 'event', event: { type, at: Date.now(), ...(data || {}) } });
  const RECENT_KEEP = 80;
  const remember = (kind, url, text) => {
    if (RELEASE) return;
    state.recent.push({ at: Date.now(), kind, url: String(url).slice(0, 160), text });
    if (state.recent.length > RECENT_KEEP) state.recent.splice(0, state.recent.length - RECENT_KEEP);
  };

  // messages from the page (only ours; the player's RPC uses other funcNames)
  scope.addEventListener('message', (event) => {
    const data = event && event.data;
    if (!data || typeof data.funcName !== 'string' || !data.funcName.startsWith('adblock')) return;
    if (data.funcName === 'adblockGqlHeaders') {
      state.gqlHeaders = data.value || {};
    } else if (data.funcName === 'adblockGqlResponse') {
      const done = data.value && state.gqlPending.get(data.value.id);
      if (done) {
        state.gqlPending.delete(data.value.id);
        done(data.value);
      }
    } else if (data.funcName === 'adblockFakeBreak') {
      if (!RELEASE) {
        const asked = data.value && typeof data.value === 'object' ? data.value : { seconds: data.value };
        state.fakeBreakUntil = Date.now() + Number(asked.seconds || 0) * 1000;
        state.fakeShape = asked.shape || null;
        log('fake break for ' + Number(asked.seconds || 0) + ' s: the recording in place of the page playlist' + (asked.shape ? ', written as ' + JSON.stringify(asked.shape) : ''));
      }
    } else if (data.funcName === 'adblockDump') {
      // the page is writing a record: this worker's state and its recent playlists
      post({
        adblock: 'dump',
        name: data.name,
        dump: {
          channel: state.channel,
          quality: state.quality,
          pinnedType: state.pinnedType,
          adState: state.adState,
          backups: [...state.backups.keys()],
          contaminated: [...state.contaminatedUntil.entries()],
          polls: state.polls,
          blankAnswered: state.blankAnswered,
          delivered: state.delivered,
          pageShift: state.pageShift,
          liveAhead: state.liveAhead,
          liveContent: state.liveContent,
          vod: state.vod ? { id: state.vod.id, why: state.vod.why, variants: (state.vod.variants || []).map((v) => v.name), at: state.vod.at } : null,
          vodRun: state.vodRun,
          recent: state.recent,
        },
      });
    }
  });

  // --- helpers -----------------------------------------------------------------------------------------

  const urlOf = (input) => (typeof input === 'string' ? input : input instanceof URL ? input.href : input && input.url) || '';
  const withoutQuery = (url) => url.split(/[?#]/)[0];
  const isUsher = (url) => /^https:\/\/usher\.ttvnw\.net\/api\/(v2\/)?channel\/hls\//.test(url);
  const isM3u8 = (url) => /\.m3u8(\?|$)/.test(url);
  const attr = (line, name) => {
    const at = line.indexOf(name + '="');
    if (at < 0) return '';
    const start = at + name.length + 2;
    return line.slice(start, line.indexOf('"', start));
  };
  const numberAttr = (line, name) => parseFloat((new RegExp('[:,]' + name + '=([0-9.]+)').exec(line) || [])[1] || '');
  const uriAttr = (line) => (/URI="([^"]*)"/.exec(line) || [])[1] || null;

  function tokenFlags(token) {
    try {
      const t = JSON.parse(token);
      return { player_type: t.player_type, platform: t.platform, show_ads: t.show_ads, server_ads: t.server_ads, hide_ads: t.hide_ads, adblock: t.adblock };
    } catch {
      return { unparsed: String(token).slice(0, 40) };
    }
  }

  function tokenFromUsherUrl(url) {
    try {
      return new URL(url).searchParams.get('token');
    } catch {
      return null;
    }
  }

  function channelFromUsher(url) {
    try {
      return decodeURIComponent(new URL(url).pathname.split('/').pop().replace(/\.m3u8$/, ''));
    } catch {
      return null;
    }
  }

  const isPbypUsher = (url) => {
    const token = tokenFromUsherUrl(url);
    return token ? tokenFlags(token).player_type === 'picture-by-picture' : url.includes('picture-by-picture');
  };

  // --- master playlists: variants, picked by quality and codec family (master.ts, stream.types.ts) -------

  // EXT-X-MEDIA NAME of the variant's VIDEO group (v1 masters), else IVS-NAME / STABLE-VARIANT-ID (the page's v2 master)
  function parseVariants(text) {
    const groups = {};
    const variants = [];
    const lines = text.split('\n').map((l) => l.trim());
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.startsWith('#EXT-X-MEDIA:')) {
        const group = attr(line, 'GROUP-ID');
        if (group && !groups[group]) groups[group] = attr(line, 'NAME');
      } else if (line.startsWith('#EXT-X-STREAM-INF:')) {
        const uri = lines[i + 1] || '';
        if (!uri || uri.startsWith('#')) continue;
        const group = attr(line, 'VIDEO');
        variants.push({
          name: (group && groups[group]) || attr(line, 'IVS-NAME') || attr(line, 'STABLE-VARIANT-ID') || group || '?',
          resolution: (/RESOLUTION=(\d+x\d+)/.exec(line) || [])[1] || '',
          codecs: attr(line, 'CODECS'),
          bandwidth: numberAttr(line, 'BANDWIDTH') || 0,
          url: uri,
        });
      }
    }
    return variants;
  }

  function codecFamily(codecs) {
    for (const codec of String(codecs || '').split(',').map((c) => c.trim().toLowerCase())) {
      if (codec.startsWith('avc1') || codec.startsWith('avc3')) return 'avc';
      if (codec.startsWith('hvc1') || codec.startsWith('hev1')) return 'hevc';
      if (codec.startsWith('av01')) return 'av1';
    }
    return '';
  }
  const qualityName = (quality) => String(quality || '').replace(/\s*\(source\)\s*$/i, '').trim();
  const highest = (list) => list.reduce((best, x) => (!best || x.bandwidth > best.bandwidth ? x : best), undefined);

  // F-11: same quality and codec family; else the same resolution, same family first; else the best of the family
  function pickVariant(list, target) {
    const family = codecFamily(target.codecs);
    const quality = qualityName(target.quality);
    const sameFamily = (x) => family !== '' && codecFamily(x.codecs) === family;
    if (family) {
      const same = highest(list.filter((x) => sameFamily(x) && quality !== '' && qualityName(x.name) === quality));
      if (same) return same;
    } else if (quality) {
      const named = list.find((x) => qualityName(x.name) === quality);
      if (named) return named;
    }
    if (target.resolution) {
      const sameResolution = list.filter((x) => x.resolution === target.resolution);
      const found = highest(sameResolution.filter(sameFamily)) || highest(sameResolution);
      if (found) return found;
    }
    return highest(list.filter(sameFamily)) || highest(list);
  }

  // --- segments of a media playlist (segments.ts) -------------------------------------------------------

  const EXTINF = /^#EXTINF:([^,]*),?(.*)$/;

  // The tags between two URI lines belong to the segment of the second one; tags after the last URI belong to none.
  // time: the segment's own PROGRAM-DATE-TIME in ms, or the previous segment's time plus its duration.
  function readSegments(lines) {
    const segments = [];
    let extinf = -1;
    let ownTime = null;
    lines.forEach((raw, index) => {
      const line = raw.trim();
      if (line.startsWith('#EXT-X-PROGRAM-DATE-TIME:')) {
        const time = Date.parse(line.slice('#EXT-X-PROGRAM-DATE-TIME:'.length));
        ownTime = Number.isNaN(time) ? null : time;
      } else if (line.startsWith('#EXTINF:')) {
        extinf = index;
      } else if (line && !line.startsWith('#')) {
        const m = extinf >= 0 ? EXTINF.exec(lines[extinf].trim()) || [] : [];
        const durationText = m[1] || '';
        const title = (m[2] || '').trim();
        const previous = segments[segments.length - 1];
        const time = ownTime != null ? ownTime : previous && previous.time != null ? previous.time + previous.duration * 1000 : null;
        segments.push({ extinf, uri: index, duration: parseFloat(durationText) || 0, durationText, title, time });
        extinf = -1;
        ownTime = null;
      }
    });
    return segments;
  }

  // --- ad detection (ad-detector.ts): the only place that knows the ad markers --------------------------

  const TITLE_MARKERS = ['stitched', 'Amazon', 'DCM,'];
  const URI_MARKERS = ['/adsquared/', '/_404/', '/processing'];
  const AD_CLASSES = ['twitch-stitched-ad', 'twitch-maf-ad'];
  const AD_ATTRIBUTES = ['X-TV-TWITCH-AD-AD-SESSION-ID=', 'X-TV-TWITCH-AD-RADS-TOKEN='];

  const isAdUri = (uri) => URI_MARKERS.some((marker) => uri.includes(marker));
  const isAdSegment = (title, uri) => TITLE_MARKERS.some((marker) => title.includes(marker)) || isAdUri(uri);
  const isStitchedMarker = (line) => line.startsWith('#EXT-X-DATERANGE:') && (attr(line, 'CLASS').startsWith('twitch-stitched') || attr(line, 'ID').startsWith('stitched-ad'));

  // twitch-trigger alone is in every playlist (B-021): it counts only with an ad attribute
  function isPlaylistMarker(line) {
    if (line.startsWith('#EXT-X-CUE-OUT')) return true;
    if (!line.startsWith('#EXT-X-DATERANGE:')) return false;
    const cls = attr(line, 'CLASS');
    return AD_CLASSES.includes(cls) || cls.startsWith('twitch-stitched') || attr(line, 'ID').startsWith('stitched-ad') || AD_ATTRIBUTES.some((a) => line.includes(a));
  }

  // T-203: in a playlist with a stitched-ad marker, a segment is an ad when its title is not "live", when a stitched-ad
  // START-DATE + DURATION covers more than half of it, or when the twitch-stream-source in force at its time is not "live"
  function stitchedBreak(lines) {
    if (!lines.some(isStitchedMarker)) return null;
    const ranges = [];
    const sources = [];
    for (const line of lines) {
      if (!line.startsWith('#EXT-X-DATERANGE:')) continue;
      const start = Date.parse(attr(line, 'START-DATE'));
      if (Number.isNaN(start)) continue;
      const duration = numberAttr(line, 'DURATION');
      if (isStitchedMarker(line) && duration > 0) ranges.push({ start, end: start + duration * 1000 });
      if (attr(line, 'CLASS') === 'twitch-stream-source') sources.push({ start, value: attr(line, 'X-TV-TWITCH-STREAM-SOURCE') });
    }
    sources.sort((a, b) => a.start - b.start);
    return ({ title, time, duration }) => {
      if (title && title !== 'live') return true;
      if (time == null) return false;
      const end = time + duration * 1000;
      if (ranges.some((range) => Math.min(end, range.end) - Math.max(time, range.start) > (duration * 1000) / 2)) return true;
      const source = sources.filter((s) => s.start <= time).pop();
      return source != null && source.value !== 'live';
    };
  }

  // class of a media playlist (NONE, MARKED_LIVE, SSAI) and the indexes of its ad segments
  function detectAds(text) {
    const lines = text.split('\n').map((line) => line.trim());
    const inStitchedBreak = stitchedBreak(lines);
    const adSegments = [];
    readSegments(lines).forEach((segment, index) => {
      if (isAdSegment(segment.title, lines[segment.uri]) || (inStitchedBreak && inStitchedBreak(segment))) adSegments.push(index);
    });
    if (adSegments.length) return { class: 'SSAI', adSegments };
    return { class: lines.some(isPlaylistMarker) ? 'MARKED_LIVE' : 'NONE', adSegments };
  }

  // T-204: a backup is clean when it has no ad segment and no stitched-ad marker (an announced break of its own)
  const isCleanBackup = (text) => detectAds(text).class !== 'SSAI' && !text.split('\n').some((line) => isStitchedMarker(line.trim()));

  // what the logs say about a playlist
  function summarize(text) {
    const lines = text.split('\n').map((l) => l.trim());
    const classes = new Set();
    let rollType = '';
    let podLength = '';
    let stitched = false;
    let segments = 0;
    for (const line of lines) {
      if (line.startsWith('#EXT-X-DATERANGE:')) {
        const cls = attr(line, 'CLASS');
        if (cls) classes.add(cls);
        if (isStitchedMarker(line)) {
          stitched = true;
          rollType = rollType || attr(line, 'X-TV-TWITCH-AD-ROLL-TYPE');
          podLength = podLength || attr(line, 'X-TV-TWITCH-AD-POD-LENGTH');
        }
      } else if (line.startsWith('#EXTINF:')) {
        segments++;
      } else if (line.startsWith('#EXT-X-CUE-OUT')) {
        classes.add('(EXT-X-CUE-OUT)');
      }
    }
    const detected = detectAds(text);
    // segments listed after the last ad segment: since 2026-11-19 Twitch keeps the whole pod listed and adds the live
    // content under it, so a count above 0 means the pod is over for this session
    const liveAfterAds = detected.adSegments.length ? Math.max(0, segments - 1 - detected.adSegments[detected.adSegments.length - 1]) : 0;
    return { classes: [...classes], stitched, rollType, podLength, segments, adSegments: detected.adSegments.length, liveAfterAds, cls: detected.class, mediaSequence: mediaSequence(lines) };
  }

  // --- sequence numbers against date-time (sequence.ts) -------------------------------------------------

  const MEDIA_SEQUENCE = '#EXT-X-MEDIA-SEQUENCE:';

  function mediaSequence(lines) {
    const line = lines.find((raw) => raw.trim().startsWith(MEDIA_SEQUENCE));
    const value = line ? Number(line.trim().slice(MEDIA_SEQUENCE.length)) : NaN;
    return Number.isInteger(value) ? value : null;
  }

  // EXT-X-TWITCH-LIVE-SEQUENCE: the number of the window's first segment in the count of the live stream itself, the
  // same on every token (a backup's MEDIA-SEQUENCE equals it; 138 of 138 on 2026-11-20). The page's MEDIA-SEQUENCE
  // counts from its own session and, since 2026-11-19, grows by the pod at every stitched break while its
  // PROGRAM-DATE-TIME runs ahead of the clock by the pod's length (Twitch lists the content past the pod during it, so
  // its player resumes where the ad cut in): numbered by date-time, the page came back after a break ~26 s behind the
  // last delivery, so the player re-played what the backups had just shown, and the backups of the next break read 6
  // to 25 numbers behind and F-24 restarted the player (16 of 42 midrolls from the 19th to the 21st, none before)
  const LIVE_SEQUENCE = '#EXT-X-TWITCH-LIVE-SEQUENCE:';

  function liveSequence(lines) {
    const line = lines.find((raw) => raw.trim().startsWith(LIVE_SEQUENCE));
    const value = line ? Number(line.trim().slice(LIVE_SEQUENCE.length)) : NaN;
    return Number.isInteger(value) ? value : null;
  }

  // what to add to a playlist's MEDIA-SEQUENCE so that its numbers are the live stream's own; null without the tag
  function liveShift(text) {
    const lines = text.split('\n');
    const live = liveSequence(lines);
    const first = mediaSequence(lines);
    return live != null && first != null ? live - first : null;
  }

  // F-24: the last number the player can fetch from a playlist, prefetch URIs included
  function newestNumber(text) {
    const lines = text.split('\n');
    const first = mediaSequence(lines);
    if (first == null) return null;
    const count = lines.filter((raw) => {
      const line = raw.trim();
      return line.startsWith('#EXTINF:') || line.startsWith('#EXT-X-TWITCH-PREFETCH:');
    }).length;
    return first + count - 1;
  }

  // the newest segment that is not an ad and has a date-time; with beforeAds, the newest before the first ad segment
  function sequenceReference(text, beforeAds) {
    const lines = text.split('\n');
    const first = mediaSequence(lines);
    if (first == null) return null;
    const segments = readSegments(lines);
    const ads = new Set(detectAds(text).adSegments);
    const end = beforeAds && ads.size ? Math.min(...ads) : segments.length;
    for (let index = end - 1; index >= 0; index--) {
      const segment = segments[index];
      if (!ads.has(index) && segment.time != null && segment.duration > 0) {
        const map = mapsOf(lines, segments)[index];
        return { sequence: first + index, time: segment.time, duration: segment.duration, uri: lines[segment.uri].trim(), map: map ? uriAttr(map) : null };
      }
    }
    return null;
  }

  // what to add to the backup's numbers so each of its segments gets the number the page's playlist gives the moment
  // where it ends (a backup segment starting inside a page segment gets the next number)
  function sequenceShift(backup, reference) {
    const own = sequenceReference(backup);
    if (!own) return null;
    const position = reference.sequence + (own.time - reference.time) / (reference.duration * 1000);
    return Math.ceil(position - own.sequence - SEQUENCE_TOLERANCE) || 0;
  }

  // only the MEDIA-SEQUENCE line moves; EXT-X-TWITCH-LIVE-SEQUENCE stays (it numbers the live stream alike on every token)
  function shiftSequence(text, shift) {
    if (!shift) return text;
    const lines = text.split('\n');
    const index = lines.findIndex((raw) => raw.trim().startsWith(MEDIA_SEQUENCE));
    const first = mediaSequence(lines);
    if (index < 0 || first == null) return text;
    lines[index] = lines[index].replace(String(first), String(first + shift));
    return lines.join('\n');
  }

  // what to add to the page's own numbers when its playlist comes back after a delivery from another source, so that
  // its segments continue the numbers the player holds. Live segments of 1 s and ad segments of 2 s (caedrel247,
  // 2026-10-19) leave the page's count 19 numbers behind the backups' after a 76 s break: given as it came, the player
  // waits for numbers that are 19 s away and F-24 restarts it at the end of every break. null when either side has no
  // dated segment; 0 when the page already continues the delivery (the usual case with segments of the same length)
  function pageRebase(page, delivered) {
    const reference = sequenceReference(delivered);
    return reference ? sequenceShift(page, reference) : null;
  }

  // --- playlist edits (m3u8.ts): on the lines of the original text, every tag kept where it was ----------

  // EXT-X-MAP line in effect for each segment, in segment order; null in a playlist without one
  function mapsOf(lines, segments) {
    const maps = [];
    let current = null;
    let next = 0;
    lines.forEach((raw, index) => {
      const line = raw.trim();
      if (line.startsWith('#EXT-X-MAP:')) current = line;
      while (next < segments.length && segments[next].uri === index) {
        maps.push(current);
        next++;
      }
    });
    return maps;
  }

  // F-13: a backup segment matches when its PROGRAM-DATE-TIME is less than half the ad segment's duration away
  function nearest(candidates, segment) {
    if (segment.time == null) return undefined;
    const tolerance = ((segment.duration > 0 ? segment.duration : 2) * 1000) / 2;
    let best;
    for (const candidate of candidates) {
      if (candidate.time == null) continue;
      const distance = Math.abs(candidate.time - segment.time);
      if (distance < tolerance && (!best || distance < Math.abs(best.time - segment.time))) best = candidate;
    }
    return best;
  }

  const isAheadLine = (line) => line.startsWith('#EXT-X-TWITCH-PREFETCH:') || line.startsWith('#EXT-X-PRELOAD-HINT:') || line.startsWith('#EXT-X-PART:');

  // Each ad segment of the main playlist (first text) gets the nearest live segment of a backup, backups in order;
  // only its #EXTINF and URI lines change. A backup segment with another EXT-X-MAP brings that MAP line before it and
  // the main one comes back before the next main segment; a backup with EXT-X-MAP is not used in a playlist without one.
  function mergeWithBackups(contents) {
    if (!contents.length) return { text: '', replaced: 0, remaining: [] };
    const main = contents[0];
    const backups = contents.slice(1);
    const lines = main.split('\n');
    const backupSegments = backups.map((text) => {
      const backupLines = text.split('\n');
      const segments = readSegments(backupLines);
      const maps = mapsOf(backupLines, segments);
      const ads = new Set(detectAds(text).adSegments);
      const out = [];
      segments.forEach((segment, index) => {
        if (!ads.has(index)) out.push({ ...segment, uriLine: backupLines[segment.uri].trim(), map: maps[index] });
      });
      return out;
    });

    const segments = readSegments(lines);
    const mainMaps = mapsOf(lines, segments);
    const ads = new Set(detectAds(main).adSegments);
    const replacements = new Map();
    const remaining = [];
    segments.forEach((segment, index) => {
      if (!ads.has(index)) return;
      const usable = (candidate) => (candidate.map == null) === (mainMaps[index] == null);
      let replacement;
      for (const candidates of backupSegments) {
        replacement = nearest(candidates.filter(usable), segment);
        if (replacement) break;
      }
      if (replacement) replacements.set(index, replacement);
      else remaining.push(index);
    });
    if (!replacements.size) return { text: main, replaced: 0, remaining };

    // the line each segment starts at for the MAP it needs: its #EXTINF, else its URI
    const anchors = new Map(segments.map((segment, index) => [segment.extinf >= 0 ? segment.extinf : segment.uri, index]));
    const lastUri = segments.length ? segments[segments.length - 1].uri : -1;
    const out = [];
    let mainMap = null;
    let outMap = null;
    const useMap = (map) => {
      if (map == null || map === outMap) return;
      out.push(map);
      outMap = map;
    };
    lines.forEach((raw, index) => {
      const line = raw.trim();
      if (line.startsWith('#EXT-X-MAP:')) {
        mainMap = outMap = line;
        out.push(raw);
        return;
      }
      const anchored = anchors.get(index);
      if (anchored != null) {
        const r = replacements.get(anchored);
        useMap(r ? r.map : mainMap);
      } else if (index > lastUri && isAheadLine(line)) {
        useMap(mainMap);
      }
      const owner = segments.findIndex((segment) => segment.extinf === index || segment.uri === index);
      const replacement = owner >= 0 ? replacements.get(owner) : undefined;
      if (!replacement) out.push(raw);
      else if (segments[owner].extinf === index) out.push('#EXTINF:' + replacement.durationText + ',' + replacement.title);
      else out.push(replacement.uriLine);
    });
    return { text: out.join('\n'), replaced: replacements.size, remaining };
  }

  // URI of a line that makes the player fetch media ahead of the segments
  function aheadUri(line) {
    if (line.startsWith('#EXT-X-TWITCH-PREFETCH:')) return line.slice('#EXT-X-TWITCH-PREFETCH:'.length).trim();
    if (line.startsWith('#EXT-X-PART:') || line.startsWith('#EXT-X-PRELOAD-HINT:')) return uriAttr(line);
    return null;
  }

  // F-14: the ad segments no backup replaced (adSegments: indexes in segment order) keep their lines and their URIs are
  // listed, with the EXT-X-MAP only ad segments use, for the fetch hook to answer with the blank segment. Lines that make
  // the player fetch ad media ahead go, and their URIs are listed too: the EXT-X-PART lines of an ad segment; the
  // PART, PRELOAD-HINT and TWITCH-PREFETCH lines after the last segment when it is an ad or when they follow a break
  // announced after it (B-034); any of them with an ad URI. A break announced past the last segment also loses the
  // EXT-X-DISCONTINUITY and EXT-X-MAP lines that follow it: they open the ad's timeline, which the player never gets
  // (2026-10-16: a midroll swapped clean left the picture frozen while the clock ran). Every other line stays.
  function blankAds(text, adSegments, playlistUrl) {
    const lines = text.split('\n');
    const segments = readSegments(lines);
    const ads = new Set(adSegments.filter((index) => index >= 0 && index < segments.length));
    const resolve = (uri) => {
      if (/^[a-z][a-z0-9+.-]*:/i.test(uri)) return uri;
      try {
        return new URL(uri, playlistUrl).href;
      } catch {
        return uri;
      }
    };

    const segmentUris = [...ads].sort((a, b) => a - b).map((index) => resolve(lines[segments[index].uri].trim()));
    const known = new Set(segmentUris);
    const last = segments.length - 1;
    const lastUri = last >= 0 ? segments[last].uri : -1;
    const announced = lines.findIndex((line, index) => index > lastUri && isStitchedMarker(line.trim()));

    const maps = [];
    const ahead = [];
    const removed = new Set();
    let map = null;
    const closeMap = () => {
      if (map && map.segments.length && map.segments.every((index) => ads.has(index))) maps.push(map.uri);
    };
    let owner = 0; // segment whose URI line comes next: the tags before a URI line belong to that segment
    lines.forEach((raw, index) => {
      while (owner < segments.length && segments[owner].uri < index) owner++;
      const line = raw.trim();
      if (announced >= 0 && index > announced && (line.startsWith('#EXT-X-DISCONTINUITY') || line.startsWith('#EXT-X-MAP:'))) {
        removed.add(index);
        return;
      }
      if (line.startsWith('#EXT-X-MAP:')) {
        closeMap();
        const uri = uriAttr(line);
        map = uri == null ? null : { uri: resolve(uri), segments: [] };
        return;
      }
      if (owner < segments.length && segments[owner].uri === index) {
        if (map) map.segments.push(owner);
        return;
      }
      const uri = aheadUri(line);
      if (uri == null) return;
      const absolute = resolve(uri);
      const tail = owner >= segments.length;
      const ad =
        known.has(absolute) ||
        isAdUri(absolute) ||
        (!tail && line.startsWith('#EXT-X-PART:') && ads.has(owner)) ||
        (tail && (ads.has(last) || (announced >= 0 && index > announced)));
      if (!ad) return;
      removed.add(index);
      ahead.push(absolute);
    });
    closeMap();

    return {
      text: removed.size ? lines.filter((_, index) => !removed.has(index)).join('\n') : text,
      uris: [...segmentUris, ...maps, ...ahead],
      segments: segmentUris.length,
    };
  }

  // F-20: the ad's own DATERANGE lines, which the page's ad UI starts from, leave a playlist we deliver edited
  const AD_DATERANGE = /^#EXT-X-DATERANGE:.*CLASS="(twitch-stitched-ad|twitch-ad-quartile)"/;
  function stripAdDateranges(text) {
    const lines = text.split('\n');
    const kept = lines.filter((line) => !AD_DATERANGE.test(line.trim()));
    return kept.length === lines.length ? text : kept.join('\n');
  }

  // --- GQL through the page (its original fetch and its headers), else from here (page-gql.ts) ------------

  function gqlViaPage(body, headers) {
    const id = state.gqlNext++;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (!state.gqlPending.delete(id)) return;
        log('GQL request ' + id + ' not answered by the page; sent from the worker');
        resolve(request(GQL_URL, { method: 'POST', headers, body }));
      }, PAGE_GQL_TIMEOUT_MS);
      state.gqlPending.set(id, (answer) => {
        clearTimeout(timer);
        resolve(answer.status ? new Response(answer.body || '', { status: answer.status }) : request(GQL_URL, { method: 'POST', headers, body }));
      });
      post({ adblock: 'gql', id, body, headers });
    });
  }

  async function gqlJson(body) {
    const headers = { ...state.gqlHeaders, 'Client-ID': CLIENT_ID, 'Content-Type': 'text/plain;charset=UTF-8' };
    const response = await gqlViaPage(JSON.stringify(body), headers);
    const text = await response.text();
    try {
      return { answer: JSON.parse(text), text };
    } catch {
      throw new Error('GQL HTTP ' + response.status + ': ' + text.slice(0, 80));
    }
  }

  async function gql(body) {
    const { answer, text } = await gqlJson(body);
    const data = (answer && answer.data) || {};
    const access = data.streamPlaybackAccessToken || data.videoPlaybackAccessToken || (answer && answer.streamPlaybackAccessToken);
    if (access && access.value && access.signature) return { token: access.value, signature: access.signature };
    const error = answer && answer.errors && answer.errors[0] && answer.errors[0].message;
    return { error: error || 'no token in answer: ' + text.slice(0, 80) };
  }

  // F-07: the persisted query first, the full query when it gives no token
  async function playbackAccessToken(channel, playerType, platform, vodID) {
    const variables = vodID ? { isLive: false, login: '', isVod: true, vodID, playerType, platform } : { isLive: true, login: channel, isVod: false, vodID: '', playerType, platform };
    const persisted = await gql({ operationName: 'PlaybackAccessToken', variables, extensions: { persistedQuery: { version: 1, sha256Hash: PLAYBACK_ACCESS_TOKEN_HASH } } });
    if (persisted.token) return persisted;
    const full = await gql({ operationName: 'PlaybackAccessToken_Template', query: PLAYBACK_ACCESS_TOKEN_QUERY, variables });
    if (full.token) return full;
    throw new Error('PlaybackAccessToken ' + playerType + ': ' + (full.error || persisted.error));
  }

  // a live token asked as one of Twitch's apps: its client id, no Authorization, no device id, no cookies; the
  // persisted query first, the full one when it gives no token (as F-07)
  async function appAccessToken(channel, app) {
    const variables = { isLive: true, login: channel, isVod: false, vodID: '', playerType: 'site', platform: app.platform };
    const bodies = [
      { operationName: 'PlaybackAccessToken', variables, extensions: { persistedQuery: { version: 1, sha256Hash: PLAYBACK_ACCESS_TOKEN_HASH } } },
      { operationName: 'PlaybackAccessToken_Template', query: PLAYBACK_ACCESS_TOKEN_QUERY, variables },
    ];
    let error = '';
    for (const body of bodies) {
      const response = await request(GQL_URL, { method: 'POST', credentials: 'omit', headers: { 'Client-ID': app.id, 'Content-Type': 'text/plain;charset=UTF-8' }, body: JSON.stringify(body) });
      const text = await response.text();
      try {
        const answer = JSON.parse(text);
        const access = answer && answer.data && answer.data.streamPlaybackAccessToken;
        if (access && access.value && access.signature) return { token: access.value, signature: access.signature };
        error = (answer && answer.errors && answer.errors[0] && answer.errors[0].message) || 'no token in answer: ' + text.slice(0, 80);
      } catch {
        error = 'GQL HTTP ' + response.status + ': ' + text.slice(0, 80);
      }
    }
    throw new Error('PlaybackAccessToken as ' + app.platform + ': ' + error);
  }

  // F-08: the usher URL of a backup is the page's own usher request with token, sig and p replaced
  // `own`: a session that is not the page's (one asked as an app). The page's query says who is asking as loudly as
  // the token does (platform=web, and acmb is {"ClientApp":"twilight",...}): an app token sent to usher inside the
  // page's query came back with the pod stitched in (reventxz and teshrak, 2026-12-05 16:47Z, app:android=ads at
  // both), and with the short query below it stays out of it. Only the codecs the player takes are kept
  function usherUrl(channel, access, original, own) {
    const replaced = { token: encodeURIComponent(access.token), sig: encodeURIComponent(access.signature), p: String(Math.floor(Math.random() * 1e7)) };
    let codecs = 'avc1';
    if (own) {
      try {
        codecs = new URL(original).searchParams.get('supported_codecs') || codecs;
      } catch {
        // no page usher URL to read them from
      }
    }
    if (original && !own) {
      try {
        const url = new URL(original);
        const path = url.pathname.startsWith('/api/v2/') ? '/api/v2/channel/hls/' : '/api/channel/hls/';
        const seen = new Set();
        const params = url.search
          .slice(1)
          .split('&')
          .filter(Boolean)
          .map((pair) => {
            const name = decodeURIComponent(pair.split('=')[0]);
            if (!(name in replaced)) return pair;
            seen.add(name);
            return name + '=' + replaced[name];
          });
        for (const name of Object.keys(replaced)) if (!seen.has(name)) params.push(name + '=' + replaced[name]);
        return 'https://usher.ttvnw.net' + path + encodeURIComponent(channel) + '.m3u8?' + params.join('&');
      } catch {
        // not a URL: Purple's parameters below
      }
    }
    return (
      'https://usher.ttvnw.net/api/channel/hls/' + encodeURIComponent(channel) + '.m3u8?allow_source=true&fast_bread=true&p=' + replaced.p +
      '&player_backend=mediaplayer&playlist_include_framerate=true&reassignments_supported=false&sig=' + replaced.sig +
      '&supported_codecs=' + encodeURIComponent(codecs) + '&token=' + replaced.token
    );
  }

  // --- the backup masters, one per player type (stream.ts) ----------------------------------------------

  // a token request for a type while one is in flight waits for it
  function createStreamAccess(type) {
    if (!state.channel) return Promise.resolve();
    const inFlight = state.pendingAccess.get(type);
    if (inFlight) return inFlight;
    const pending = requestStreamAccess(type).finally(() => state.pendingAccess.delete(type));
    state.pendingAccess.set(type, pending);
    return pending;
  }

  async function requestStreamAccess(type) {
    const channel = state.channel;
    const started = Date.now();
    try {
      const app = APP_CLIENTS[type];
      const access = app ? await appAccessToken(channel, app) : await playbackAccessToken(channel, type, platformOf(type));
      const master = await (await request(usherUrl(channel, access, state.usherUrl, !!app))).text();
      const variants = parseVariants(master);
      if (channel !== state.channel) return; // the player moved to another channel meanwhile
      if (!variants.length) {
        log('backup ' + type + ': master without variants (' + master.replace(/\s+/g, ' ').slice(0, 100) + ')');
        return;
      }
      state.backups.set(type, { variants, token: tokenFlags(access.token), at: Date.now(), origin: 'token' });
      log('backup ' + type + ': master ready in ' + (Date.now() - started) + ' ms, variants ' + variants.map((v) => v.name).join('/'));
    } catch (e) {
      log('backup ' + type + ': token or master failed: ' + String((e && e.message) || e).slice(0, 160));
    }
  }

  // F-19, F-22: a token for each backup type with no stored master, at most once per PREWARM_MS
  function prewarmBackups(reason) {
    if (!state.channel) return;
    const now = Date.now();
    if (now - state.lastPrewarm < PREWARM_MS) return;
    const types = backupPlayerTypes().filter((type) => !state.backups.has(type));
    if (!types.length) return;
    state.lastPrewarm = now;
    for (const type of types) createStreamAccess(type);
    log('prewarm (' + reason + '): tokens asked for ' + types.join(', '));
    emit('backupsPrewarmed', { reason, types });
  }

  // 2026-10-25, jaimemellado_: the first playlist of a channel change came with a preroll 800 ms after the master and
  // 335 ms before any backup master, so the chain had nothing to serve and the page's playlist went out with its three
  // segments blank; the new player never started nor polled again and the screen stayed black 38 s until the channel
  // was changed. With no backup master stored and tokens in flight (the prewarm of the load), a poll with ad segments
  // waits for the tokens, at most maxMs. Until 2026-10-31 the wait ended with the first master in: that day it was
  // popout's, 132 ms in, born inside the pod like every web token asked during an ad, and the other five landed 0 to
  // 290 ms later, after the chain had read the store, so the player got three blank segments again (5 min 20 s black,
  // until Twitch's own "Outside live window" reset). The one master a cold break can use is autoplay's (the preview
  // types are what a pod does not reach), so the wait ends when every token settled, when autoplay's master is in, or
  // at the cap. Resolves with the wait in ms, null when there was no wait
  function awaitBackupMasters(maxMs) {
    if (state.backups.size || !state.pendingAccess.size) return Promise.resolve(null);
    const started = Date.now();
    const pending = [...state.pendingAccess.entries()];
    return new Promise((resolve) => {
      let left = pending.length;
      const timer = setTimeout(() => resolve(Date.now() - started), maxMs);
      const settled = (type) => {
        left--;
        // since 2026-12-05 the masters a cold break can use are the app sessions' (asked without the page, in ~0.3 s)
        if (left > 0 && !((type === LOW_QUALITY_TYPE || APP_BACKUPS.includes(type)) && state.backups.has(type))) return;
        clearTimeout(timer);
        resolve(Date.now() - started);
      };
      for (const [type, p] of pending) p.then(() => settled(type), () => settled(type));
    });
  }

  // --- where a segment starts on the stream's own clock ----------------------------------------------------
  // The recording and the live playlists carry the same media with the same timestamps, cut at other lengths, and
  // only the timestamps say which live segment follows a recording segment on a channel whose segments are not all
  // one length (caedrel, ibai: the live count times a segment's length is 20 to 30 s off the recording's clock). The
  // first bytes of a segment are enough: in MPEG-TS the PTS of the first video PES packet, in fragmented MP4 the
  // tfdt of the first moof's video track over that track's timescale (from the init segment the playlist names)

  const MEDIA_HEAD_BYTES = 128 * 1024;

  // the first bytes of a URL: the body is read until there are enough and then dropped
  async function headOf(url, max) {
    const response = await request(url);
    if (!response.ok) throw new Error('status ' + response.status);
    if (!response.body || !response.body.getReader) return new Uint8Array(await response.arrayBuffer()).subarray(0, max);
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    while (size < max) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
    }
    reader.cancel().catch(() => {});
    const out = new Uint8Array(Math.min(size, max));
    let at = 0;
    for (const chunk of chunks) {
      const part = chunk.subarray(0, Math.min(chunk.length, out.length - at));
      out.set(part, at);
      at += part.length;
      if (at >= out.length) break;
    }
    return out;
  }

  // MPEG-TS: seconds of the first video PES packet's PTS; null when the bytes are not TS or hold none
  function tsStart(bytes) {
    if (bytes.length < 188 || bytes[0] !== 0x47) return null;
    for (let o = 0; o + 188 <= bytes.length; o += 188) {
      if (bytes[o] !== 0x47) return null;
      if (!(bytes[o + 1] & 0x40)) continue; // not the start of a PES packet
      const adaptation = (bytes[o + 3] >> 4) & 3;
      if (!(adaptation & 1)) continue; // no payload
      let p = o + 4;
      if (adaptation & 2) p += 1 + bytes[p];
      if (p + 14 > o + 188) continue;
      if (bytes[p] !== 0 || bytes[p + 1] !== 0 || bytes[p + 2] !== 1) continue;
      if ((bytes[p + 3] & 0xf0) !== 0xe0 || !(bytes[p + 7] & 0x80)) continue; // a video stream with a PTS
      const b = bytes.subarray(p + 9, p + 14);
      return ((b[0] & 0x0e) * 536870912 + (b[1] << 22) + ((b[2] & 0xfe) << 14) + (b[3] << 7) + (b[4] >> 1)) / 90000;
    }
    return null;
  }

  const u32 = (bytes, at) => bytes[at] * 16777216 + (bytes[at + 1] << 16) + (bytes[at + 2] << 8) + bytes[at + 3];
  const boxType = (bytes, at) => String.fromCharCode(bytes[at + 4], bytes[at + 5], bytes[at + 6], bytes[at + 7]);
  // the boxes between two offsets: [{ type, start (of the payload), end }]; a box cut short by the end of the bytes
  // is still listed, so that what it holds can be read as far as it goes
  function boxes(bytes, from, to) {
    const out = [];
    let at = from;
    while (at + 8 <= to) {
      let size = u32(bytes, at);
      let header = 8;
      if (size === 1) {
        if (at + 16 > to) break;
        size = u32(bytes, at + 8) * 4294967296 + u32(bytes, at + 12);
        header = 16;
      } else if (size === 0) size = to - at;
      if (size < header) break;
      out.push({ type: boxType(bytes, at), start: at + header, end: Math.min(at + size, to) });
      at += size;
    }
    return out;
  }
  const child = (bytes, box, type) => boxes(bytes, box.start, box.end).find((b) => b.type === type);

  // an init segment's tracks: track id -> { timescale, video }
  function mp4Tracks(bytes) {
    const tracks = new Map();
    const moov = boxes(bytes, 0, bytes.length).find((b) => b.type === 'moov');
    if (!moov) return tracks;
    for (const trak of boxes(bytes, moov.start, moov.end).filter((b) => b.type === 'trak')) {
      const tkhd = child(bytes, trak, 'tkhd');
      const mdia = child(bytes, trak, 'mdia');
      const mdhd = mdia && child(bytes, mdia, 'mdhd');
      const hdlr = mdia && child(bytes, mdia, 'hdlr');
      if (!tkhd || !mdhd) continue;
      const id = u32(bytes, tkhd.start + (bytes[tkhd.start] === 1 ? 20 : 12));
      const timescale = u32(bytes, mdhd.start + (bytes[mdhd.start] === 1 ? 20 : 12));
      const handler = hdlr ? String.fromCharCode(bytes[hdlr.start + 8], bytes[hdlr.start + 9], bytes[hdlr.start + 10], bytes[hdlr.start + 11]) : '';
      if (timescale) tracks.set(id, { timescale, video: handler === 'vide' });
    }
    return tracks;
  }

  // fragmented MP4: seconds of the first moof's video track (else its first track) decode time
  function mp4Start(bytes, tracks) {
    const moof = boxes(bytes, 0, bytes.length).find((b) => b.type === 'moof');
    if (!moof) return null;
    let found = null;
    for (const traf of boxes(bytes, moof.start, moof.end).filter((b) => b.type === 'traf')) {
      const tfhd = child(bytes, traf, 'tfhd');
      const tfdt = child(bytes, traf, 'tfdt');
      if (!tfhd || !tfdt) continue;
      const track = tracks.get(u32(bytes, tfhd.start + 4));
      if (!track) continue;
      const time = bytes[tfdt.start] === 1 ? u32(bytes, tfdt.start + 4) * 4294967296 + u32(bytes, tfdt.start + 8) : u32(bytes, tfdt.start + 4);
      const seconds = time / track.timescale;
      if (track.video) return seconds;
      if (found == null) found = seconds;
    }
    return found;
  }

  const mediaInits = new Map(); // init segment URL -> its tracks
  // where the segment at `url` starts, in seconds of the stream's clock; `map` is its EXT-X-MAP URL when it has one.
  // null when it cannot be read (the callers have a way without it)
  async function mediaStart(url, map) {
    try {
      const bytes = await headOf(url, MEDIA_HEAD_BYTES);
      const ts = tsStart(bytes);
      if (ts != null) return ts;
      if (!map) return null;
      let tracks = mediaInits.get(map);
      if (!tracks) {
        tracks = mp4Tracks(await headOf(map, MEDIA_HEAD_BYTES));
        if (mediaInits.size > 8) mediaInits.clear();
        mediaInits.set(map, tracks);
      }
      return mp4Start(bytes, tracks);
    } catch (e) {
      log('media start not read (' + String((e && e.message) || e).slice(0, 80) + '): ' + String(url).slice(0, 80));
      return null;
    }
  }

  // --- the broadcast's own recording (see VOD_LIST_MS) ---------------------------------------------------

  function createVodAccess() {
    if (!state.channel) return Promise.resolve();
    if (state.vodPending) return state.vodPending;
    state.vodPending = requestVodAccess().finally(() => {
      state.vodPending = null;
    });
    return state.vodPending;
  }

  // which video is being recorded (stream.archiveVideo), a token for it, its master. `why` says what was missing
  async function requestVodAccess() {
    const channel = state.channel;
    const started = Date.now();
    const none = (why) => {
      if (channel !== state.channel) return;
      state.vod = { channel, id: null, why, at: Date.now() };
      log('recording: none to use (' + why + ')');
      emit('vodNone', { why });
    };
    try {
      const { answer } = await gqlJson({ query: 'query($login: String!) { user(login: $login) { stream { id archiveVideo { id status } } } }', variables: { login: channel } });
      const stream = answer && answer.data && answer.data.user && answer.data.user.stream;
      const video = stream && stream.archiveVideo;
      if (!video || !video.id) return none(stream ? 'the channel keeps no archive of this broadcast' : 'no stream in the answer');
      if (video.status !== 'RECORDING') return none('archive ' + video.id + ' is ' + video.status);
      const access = await playbackAccessToken(channel, 'site', 'web', video.id);
      let codecs = 'avc1';
      try {
        codecs = new URL(state.usherUrl).searchParams.get('supported_codecs') || codecs;
      } catch {
        // the page's usher URL was not a URL
      }
      const response = await request(
        'https://usher.ttvnw.net/vod/' + encodeURIComponent(video.id) + '.m3u8?allow_source=true&player_backend=mediaplayer&playlist_include_framerate=true&supported_codecs=' +
          encodeURIComponent(codecs) + '&p=' + Math.floor(Math.random() * 1e7) + '&sig=' + encodeURIComponent(access.signature) + '&token=' + encodeURIComponent(access.token),
      );
      const master = await response.text();
      const variants = parseVariants(master);
      if (!variants.length) return none('usher ' + response.status + ' for the recording: ' + master.replace(/\s+/g, ' ').slice(0, 80));
      if (channel !== state.channel) return;
      state.vod = { channel, id: video.id, variants, at: Date.now() };
      log('recording: video ' + video.id + ' ready in ' + (Date.now() - started) + ' ms, variants ' + variants.map((v) => v.name).join('/'));
      emit('vodReady', { id: video.id, variants: variants.map((v) => v.name) });
    } catch (e) {
      none('request failed: ' + String((e && e.message) || e).slice(0, 120));
    }
  }

  // the recording's playlist: every segment with the stream time where it starts (the sum of the lengths before it)
  async function vodList(variant) {
    const cached = state.vodLists.get(variant.url);
    const now = Date.now();
    if (cached && now - cached.at < VOD_LIST_MS) return cached;
    const response = await request(variant.url);
    if (!response.ok) throw new Error('status ' + response.status);
    const text = await response.text();
    const entries = [];
    let map = null;
    let duration = null;
    let start = 0;
    for (const raw of text.split('\n')) {
      const line = raw.trim();
      if (line.startsWith('#EXT-X-MAP:')) map = uriAttr(line);
      else if (line.startsWith('#EXTINF:')) duration = parseFloat(line.slice('#EXTINF:'.length)) || 0;
      else if (line && !line.startsWith('#')) {
        if (duration != null) entries.push({ uri: line, duration, start, map });
        start += duration || 0;
        duration = null;
      }
    }
    const list = { at: now, entries, base: variant.url.replace(/[^/]*$/, '') };
    state.vodLists.clear();
    state.vodLists.set(variant.url, list);
    return list;
  }

  const isVodSource = (source) => typeof source === 'string' && source.startsWith(VOD_SOURCE);

  // The recording's newest segments as the player's playlist, or null when there is nothing to give (no recording,
  // not the player's rendition, a list that stopped growing).
  //
  // The recording runs behind what the player needs: its next segment is written 10 s of stream plus about 5 s
  // after the one that holds the end of what the player has. A player left to its own places a segment by its
  // timestamps while it stays on one rendition, so the part it has seen adds nothing and it stands still until the
  // recording catches up: the midroll of reventxz at 14:03Z, 6.5 s and 6 s of buffering in the first 20 s, then the
  // buffer between 9.3 and 0.2 s at every segment for the rest of the pod. After a discontinuity (or a change of
  // rendition: the two fake breaks before it) it places the segment after what it holds instead, timestamps or not,
  // and plays it whole. So:
  //   - the entry is the segment that holds the end of what the player was given, or the newest one when the
  //     recording has not reached it yet, behind an EXT-X-DISCONTINUITY. It gets the number after the one the player
  //     holds. The part of it the player has seen is seen again, 10 to 15 s: that is the buffer that carries the
  //     rest of the pod, in place of standing still for as long;
  //   - the playlist grows from that segment and never slides past it while the pod lasts (a pod is 5 to 20
  //     recording segments), so the discontinuity is always the one the player saw;
  //   - every segment after it gets the next number, the same on every rendition (they are cut alike), so a player
  //     that changes quality on the way asks for no segment twice;
  //   - a recording segment is several live segments long, so with each one the player's numbers fall further
  //     behind the live count: liveAhead is kept at what makes the live segment after the recording's newest the
  //     next number, which is where the page (or a backup) picks up when the pod is over.
  async function serveVod(url, why) {
    const vod = state.vod;
    if (!vod || vod.channel !== state.channel) {
      createVodAccess();
      return null;
    }
    if (!vod.id) {
      if (Date.now() - vod.at > VOD_AGE_MS) createVodAccess();
      return null;
    }
    const content = state.liveContent;
    if (!state.delivered || !content || !(content.duration > 0)) return null;
    const target = variantTarget(url);
    const family = codecFamily(target.codecs);
    // the player's rendition in the recording: by name, else by resolution (teshrak, 2026-12-05: the live master says
    // 480p30 where the recording's says 480p), else the one this stretch is already on
    const sameFamily = (v) => !family || !codecFamily(v.codecs) || codecFamily(v.codecs) === family;
    const variant =
      vod.variants.find((v) => qualityName(v.name) === qualityName(target.quality) && sameFamily(v)) ||
      (target.resolution && vod.variants.find((v) => v.resolution === target.resolution && sameFamily(v))) ||
      (state.vodRun && vod.variants.find((v) => v.name === state.vodRun.quality)) ||
      null;
    if (!variant) return null;
    let list;
    try {
      list = await vodList(variant);
    } catch (e) {
      log('recording: playlist failed (' + String((e && e.message) || e).slice(0, 80) + ')');
      state.vod = { channel: vod.channel, id: null, why: 'playlist failed', at: Date.now() - VOD_AGE_MS + 30000 };
      return null;
    }
    const entries = list.entries;
    const newest = entries.length - 1;
    if (newest < 0) return null;
    const absolute = (uri) => (/^[a-z][a-z0-9+.-]*:/i.test(uri) ? uri : list.base + uri);
    const key = VOD_SOURCE + vod.id;
    // two renditions asked for a moment apart enter once
    if (state.vodEntry) await state.vodEntry;
    let run = state.vodRun;
    if (!run || run.key !== key) {
      let entered;
      state.vodEntry = new Promise((resolve) => (entered = resolve));
      try {
        // Where what the player holds ends, and where the recording's newest segment starts, on the stream's clock.
        // `clock` is what the recording's own times (the sum of the lengths before a segment) lack to be on it
        const e = entries[newest];
        const [held, recorded] = await Promise.all([content.uri ? mediaStart(content.uri, content.map) : null, mediaStart(absolute(e.uri), e.map ? absolute(e.map) : null)]);
        const exact = held != null && recorded != null;
        const clock = exact ? recorded - e.start : 0;
        const contentEnd = exact ? held + content.duration : (content.number + 1) * content.duration;
        let first = newest;
        while (first > 0 && clock + entries[first].start > contentEnd - 0.05) first--;
        if (clock + entries[first].start + entries[first].duration <= contentEnd + 0.05 && first < newest) first++;
        const again = Math.round((contentEnd - clock - entries[first].start) * 10) / 10; // seconds of it the player has seen
        if (again > VOD_BEHIND_MAX_S) {
          // a recording this far behind (it runs 10 to 20 s behind as a rule) would show the viewer a minute ago
          log('recording: its newest segment starts ' + again + ' s before what the player holds, too far behind to use');
          emit('vodBehind', { again });
          state.vod = { channel: vod.channel, id: null, why: 'too far behind', at: Date.now() - VOD_AGE_MS + 60000 };
          return null;
        }
        run = state.vodRun = { key, offset: state.delivered.newest + 1 - first, first, newest, newestAt: Date.now(), since: Date.now(), exact, clock, contentEnd, contentNumber: content.number, pdt: content.endTime, polls: 0, quality: variant.name };
        log('player <- recording ' + variant.name + ' (' + why + '): from its segment ' + first + ' of ' + newest + ', numbered ' + (run.offset + first) + '; ' + (exact ? 'by the stream clock' : 'by the live count (a segment could not be read)') + ' the player holds up to ' + contentEnd.toFixed(1) + ' s and the segment starts at ' + (clock + entries[first].start).toFixed(1) + ' s, so ' + again + ' s are seen again');
        emit('vodUsed', { quality: variant.name, why, first, newest, again, exact });
      } finally {
        state.vodEntry = null;
        entered();
      }
    }
    const now = Date.now();
    if (newest > run.newest) {
      run.newest = newest;
      run.newestAt = now;
    } else if (newest < run.first) {
      // another rendition's list is a segment short of the one the player was first given: the same numbers would
      // name other segments. The last playlist again, nothing new, until it catches up
      if (!state.lastDelivered || !isVodSource(state.delivered.source)) return null;
      state.source = key;
      state.kind = 'vod';
      return state.lastDelivered;
    } else if (now - run.newestAt > VOD_STALE_MS) {
      log('recording: nothing new for ' + Math.round((now - run.newestAt) / 1000) + ' s, given up for this break');
      emit('vodStale', {});
      state.vod = { channel: vod.channel, id: null, why: 'stopped growing', at: now - VOD_AGE_MS + 60000 };
      return null;
    }
    run.polls++;
    if (run.quality !== variant.name) {
      log('recording: the player asks for ' + variant.name + ' now (was ' + run.quality + '), same numbers');
      run.quality = variant.name;
    }
    const from = run.first;
    const shape = (!RELEASE && state.fakeShape) || VOD_SHAPE;
    const lines = ['#EXTM3U', '#EXT-X-VERSION:3', '#EXT-X-TARGETDURATION:' + Math.ceil(Math.max(...entries.slice(from).map((e) => e.duration))), '#EXT-X-MEDIA-SEQUENCE:' + (run.offset + from)];
    let map = null;
    for (let k = from; k <= newest; k++) {
      const e = entries[k];
      if (k === from && shape.disc) lines.push('#EXT-X-DISCONTINUITY');
      if (e.map && e.map !== map) {
        map = e.map;
        lines.push('#EXT-X-MAP:URI="' + absolute(map) + '"');
      }
      // 'content': the date-time the page gave that content; 'next': as if the first segment were what follows the
      // one the player holds
      const dated = shape.pdt === 'content' ? run.clock + e.start - run.contentEnd : shape.pdt === 'next' ? e.start - entries[from].start : null;
      if (run.pdt != null && dated != null) lines.push('#EXT-X-PROGRAM-DATE-TIME:' + new Date(Math.round(run.pdt + dated * 1000)).toISOString());
      lines.push('#EXTINF:' + e.duration.toFixed(3) + ',live');
      lines.push(absolute(e.uri));
    }
    if (run.listed !== newest) {
      log('recording: ' + variant.name + ' lists its segments ' + from + ' to ' + newest + ' as ' + (run.offset + from) + ' to ' + (run.offset + newest) + (run.listed == null ? ' (' + JSON.stringify(shape) + ')' : ''));
      run.listed = newest;
    }
    // where the newest segment given ends, and the live count's number of the segment that starts there: read from the
    // segments themselves when the page's playlist is back (vodExit); until then, from the lengths
    run.end = run.clock + entries[newest].start + entries[newest].duration;
    run.number = run.offset + newest;
    const after = run.contentNumber + 1 + Math.round((run.end - run.contentEnd) / content.duration);
    const ahead = run.number + 1 - after;
    if (ahead !== state.liveAhead) {
      state.liveAhead = ahead;
      state.sequenceShifts.clear();
    }
    const b = state.break;
    if (b) {
      b.swapped++;
      b.vod = (b.vod || 0) + 1; // of the swapped polls, the ones given the recording
      const last = b.backups[b.backups.length - 1];
      if (!last || last.type !== 'recording') b.backups.push({ type: 'recording', quality: variant.name, player: state.quality || null, at: now, shift: run.offset });
    }
    state.source = key;
    state.kind = 'vod';
    const text = lines.join('\n') + '\n';
    remember('recording', variant.url, text);
    return text;
  }

  // The page's own playlist is back after the recording: which of its segments starts where the recording's newest
  // one ended? Read from the first segment's own start and the lengths listed after it; that segment gets the number
  // after the recording's. Without it the count made from the lengths stays, exact where every live segment is one
  // length and seconds off where they are not
  async function vodExit(text, url) {
    const run = state.vodRun;
    if (!run || !run.exact || run.end == null) return;
    const lines = text.split('\n');
    const live = liveSequence(lines);
    const first = mediaSequence(lines);
    const segments = readSegments(lines);
    if (live == null || first == null || !segments.length) return;
    const maps = mapsOf(lines, segments);
    const resolve = (uri) => {
      try {
        return new URL(uri, url).href;
      } catch {
        return uri;
      }
    };
    const start = await mediaStart(resolve(lines[segments[0].uri].trim()), maps[0] ? resolve(uriAttr(maps[0]) || '') : null);
    if (start == null || state.vodRun !== run) return;
    let at = start;
    let index = segments.length;
    for (let i = 0; i < segments.length; i++) {
      if (at >= run.end - segments[i].duration / 4) {
        index = i;
        break;
      }
      at += segments[i].duration;
    }
    const typical = segments[segments.length - 1].duration || 2;
    const after = live + index + (index === segments.length ? Math.max(0, Math.round((run.end - at) / typical)) : 0);
    const ahead = run.number + 1 - after;
    log('recording: its newest segment ended at ' + run.end.toFixed(3) + ' s; the page lists ' + start.toFixed(3) + ' to ' + (start + segments.reduce((sum, x) => sum + x.duration, 0)).toFixed(3) + ' s, so the next one is ' + after + ' in the live count (' + (index === segments.length ? 'past the window' : 'its segment ' + index) + ')' + (ahead !== state.liveAhead ? '; by the lengths it was ' + (run.number + 1 - state.liveAhead) : ''));
    emit('vodExit', { after, index, segments: segments.length, corrected: ahead - state.liveAhead });
    if (ahead !== state.liveAhead) {
      state.liveAhead = ahead;
      state.sequenceShifts.clear();
    }
  }

  // An app session that is only opened (its master asked) and first read when the pod begins is born inside the pod
  // like any web session: MEDIA-SEQUENCE 0 and a stitched ad at its first read, whether its token was asked with the
  // channel (reventxz 16:47Z and 17:03Z, teshrak 16:47Z) or at the pod's first poll (reventxz 17:48Z, ready in
  // 292 ms). The ones that stayed out of every pod measured were being read all along, or were first read some
  // seconds into it. So the first app session is kept alive: its playlist at the player's quality is read every
  // APP_ALIVE_MS from the channel load on, and the chain finds a running session when the pod comes
  let appAliveTimer = null;
  function keepAppAlive() {
    clearTimeout(appAliveTimer);
    if (!state.channel) return;
    appAliveTimer = setTimeout(async () => {
      try {
        const type = APP_BACKUPS[0];
        const master = state.backups.get(type);
        if (!master) createStreamAccess(type);
        else if (state.adState === 'idle') {
          // outside a pod only: inside one the chain reads it at every poll
          const variant = pickVariant(master.variants, { quality: state.quality || '' });
          if (variant) {
            const response = await request(variant.url);
            const text = response.ok ? await response.text() : '';
            if (!response.ok) state.backups.delete(type);
            else {
              master.reads = (master.reads || 0) + 1;
              if (master.reads === 1 || !isCleanBackup(text)) log('app session ' + type + ' kept alive: read ' + master.reads + (isCleanBackup(text) ? ', clean' : ', WITH an ad of its own (' + detectAds(text).class + ')'));
            }
          }
        }
      } catch {
        // the next round tries again
      }
      keepAppAlive();
    }, APP_ALIVE_MS);
  }

  // --- the player (player.ts) --------------------------------------------------------------------------

  // F-09 + F-10: the pinned type first, the 360p types last (autoplay, then picture-by-picture)
  function backupPlayerTypes() {
    const pinned = state.pinnedType && BACKUP_TYPES.includes(state.pinnedType) ? state.pinnedType : null;
    const ordered = pinned ? [pinned, ...BACKUP_TYPES.filter((type) => type !== pinned)] : BACKUP_TYPES.slice();
    return [...ordered, ...LOW_QUALITY_TYPES];
  }

  // F-11: the variant of the player's master the polled playlist belongs to, else the quality name
  function variantTarget(url) {
    const variant = state.playerVariants.get(withoutQuery(url));
    return variant ? { quality: variant.name, resolution: variant.resolution, codecs: variant.codecs } : { quality: state.quality || '' };
  }

  function pauseAndPlay(why) {
    log('pause/play requested: ' + why);
    post({ adblock: 'pause' });
    post({ adblock: 'play' });
    post({ adblock: 'play' });
  }

  // `label` is the type as the logs and the record name it: picture-by-picture(page) while its master is the one the
  // page asked for itself, the bare type for a master from a token of ours
  async function fetchBackup(type, target) {
    const master = state.backups.get(type);
    const label = type + (master && master.origin === 'page' ? '(page)' : '');
    if (!master) return { type, label, data: null, dump: [], contaminated: false, verdict: 'no-master' };
    const variant = pickVariant(master.variants, target);
    if (!variant) {
      state.backups.delete(type);
      return { type, label, data: null, dump: [], contaminated: false, verdict: 'no-variant' };
    }
    let text;
    try {
      const response = await request(variant.url);
      if (!response.ok) throw new Error('status ' + response.status);
      text = await response.text();
    } catch (e) {
      state.backups.delete(type);
      return { type, label, data: null, dump: [], contaminated: false, verdict: 'error', detail: String((e && e.message) || e).slice(0, 100), variant };
    }
    remember('backup:' + label, variant.url, text);
    if (!isCleanBackup(text)) {
      // T-204: a backup announcing its own break is dropped like one with ads; its live segments still serve the merge
      state.backups.delete(type);
      return { type, label, data: null, dump: [text], contaminated: true, verdict: detectAds(text).class === 'SSAI' ? 'ads' : 'announced', variant };
    }
    return { type, label, data: text, dump: [text], contaminated: false, verdict: 'clean', variant };
  }

  // F-09, F-10: a type that gave no clean backup gets a new token; one whose backup had ad segments is left out for a
  // while. One that only announced its break is not: its live segments serve this poll and the new token the next
  function noteBackup(backup, dump) {
    if (!backup.data) createStreamAccess(backup.type);
    for (const text of backup.dump) dump.push(text);
    if (backup.verdict === 'ads') state.contaminatedUntil.set(backup.type, Date.now() + CONTAMINATED_MS);
    // what each type answered over the break, kept with it: the log of a record does not always reach back to the
    // break, and which types still come back clean is the question since the pod reaches every token (2026-12)
    const b = state.break;
    if (b) {
      const tally = (b.verdicts[backup.label] = b.verdicts[backup.label] || {});
      tally[backup.verdict] = (tally[backup.verdict] || 0) + 1;
    }
  }

  // F-23: the backup gets the numbers the page's playlist gives the same date-time; one shift per variant and break
  function alignSequence(backup, variant, main) {
    const key = withoutQuery(variant.url);
    let shift = state.sequenceShifts.get(key);
    if (shift == null) {
      // with the page numbered by LIVE-SEQUENCE, a backup that carries it needs no date-time (its own shift is 0 on
      // every token seen); the date-time alignment stays for playlists without the tag
      // plus what the player's numbers run ahead of that count after a pod it sat through on the page's playlist
      const live = state.pageLive ? liveShift(backup) : null;
      const reference = live == null ? state.pageSequence || sequenceReference(main, true) : null;
      const computed = live != null ? live + state.liveAhead : reference ? sequenceShift(backup, reference) : null;
      if (computed == null) return { text: backup, shift: null };
      shift = computed;
      state.sequenceShifts.set(key, shift);
      if (shift) emit('sequenceShifted', { playerType: null, shift });
    }
    return { text: shiftSequence(backup, shift), shift };
  }

  // F-25: a playlist from another source whose newest number is not past the last one's: the player would wait
  function listsNothingNew(text, source) {
    if (!state.delivered || state.delivered.source === source) return false;
    const newest = newestNumber(text);
    return newest != null && newest <= state.delivered.newest;
  }

  function useBackup(backup, aligned, source) {
    if (!isLowQuality(backup.type)) state.pinnedType = backup.type;
    const b = state.break;
    const quality = backup.variant ? backup.variant.name : '?';
    // the variant the player polls right now, kept with every entry: a break's `quality` is the one it began with, and
    // a cold player climbs during it (2026-11-05, zeling: from 360p to 1080p60 four seconds into a 42 s preroll, so
    // autoplay@360p was off quality for 38 s while the record read 0)
    const player = state.quality || null;
    if (b) {
      b.swapped++;
      const last = b.backups[b.backups.length - 1];
      if (!last || last.type !== backup.type || last.quality !== quality || last.player !== player) b.backups.push({ type: backup.type, quality, player, at: Date.now(), shift: aligned.shift });
    }
    if (state.source !== source) {
      log('player <- backup ' + backup.type + '@' + quality + (player && qualityName(player) !== qualityName(quality) ? ' for a player at ' + player : '') + ' (MEDIA-SEQUENCE shift ' + (aligned.shift == null ? 'n/a' : (aligned.shift >= 0 ? '+' : '') + aligned.shift) + ', newest ' + newestNumber(aligned.text) + ')');
      emit('backupUsed', { playerType: backup.type, quality, player, shift: aligned.shift });
    }
    state.source = source;
    if (!isLowQuality(backup.type)) state.lastBackup = { text: aligned.text, at: Date.now(), quality, source };
    return aligned.text;
  }

  // F-14: these URIs are answered with the blank segment from now on
  function listBlank(uris, counted) {
    const now = Date.now();
    const added = uris.slice(0, counted).filter((uri) => !isBlankSegment(uri)).length;
    for (const [uri, at] of state.blankUris) if (now - at > BLANK_TTL_MS) state.blankUris.delete(uri);
    for (const uri of uris) state.blankUris.set(uri, now);
    if (added) {
      if (state.break) state.break.blankListed += added;
      emit('blankInserted', { count: added });
      post({ adblock: 'blank', uris: uris.slice(0, counted) });
    }
  }

  function isBlankSegment(url) {
    const at = state.blankUris.get(url);
    return at != null && Date.now() - at <= BLANK_TTL_MS;
  }

  // ad-break.ts: idle -> ad on the first poll with ad segments, ad -> recovering on the first without, back to idle
  // after RECOVERING_MS of clean polls; ads inside that window are the same break
  function adBreakPoll(ads, text, summary) {
    const now = Date.now();
    switch (state.adState) {
      case 'idle':
        if (ads) {
          state.adState = 'ad';
          startBreak(now, summary, false);
        }
        break;
      case 'ad':
        if (!ads) {
          state.adState = 'recovering';
          state.endedAt = now;
          endBreak(now);
        }
        break;
      case 'recovering':
        if (ads) {
          state.adState = 'ad';
          startBreak(now, summary, true);
        } else if (now - state.endedAt >= RECOVERING_MS) {
          state.adState = 'idle';
          state.break = null;
        }
        break;
    }
  }

  function startBreak(now, summary, resumed) {
    state.break = {
      at: now,
      resumed,
      channel: state.channel,
      quality: state.quality,
      rollType: summary.rollType,
      podLength: summary.podLength,
      adSegments: summary.adSegments,
      segments: summary.segments,
      classes: summary.classes,
      polls: 0,
      swapped: 0,
      merged: 0,
      blanked: 0,
      blankListed: 0,
      held: 0,
      passed: 0,
      tail: 0, // polls served from the page's own playlist because live segments already followed the pod
      vod: 0,
      backups: [],
      verdicts: {}, // type -> { clean, ads, announced, no-master... }: what each backup type answered
    };
    log('AD BREAK' + (resumed ? ' (again)' : '') + ' in the player playlist: roll=' + (summary.rollType || '?') + ' pod=' + (summary.podLength || '?') + ' adSegments=' + summary.adSegments + '/' + summary.segments + ' seq=' + summary.mediaSequence + ' quality=' + (state.quality || '?'));
    post({ adblock: 'break', info: { ...state.break } });
  }

  function endBreak(now) {
    const b = state.break;
    if (!b) return;
    const info = { ...b, endedAt: now, durationMs: now - b.at, blankAnswered: state.blankAnswered, playlists: RELEASE ? [] : state.recent.filter((r) => r.at >= b.at - 10000) };
    log('AD BREAK over after ' + Math.round(info.durationMs / 1000) + ' s: polls=' + b.polls + ' swapped=' + b.swapped + ' held=' + (b.held || 0) + ' merged=' + b.merged + ' blanked=' + b.blanked + ' passed=' + (b.passed || 0) + ' (uris listed ' + b.blankListed + ', answered blank so far ' + state.blankAnswered + ') backups=' + (b.backups.map((x) => x.type + '@' + x.quality + (x.player && qualityName(x.player) !== qualityName(x.quality) ? ' for ' + x.player : '')).join(' > ') || 'none'));
    post({ adblock: 'break-end', info });
  }

  // F-24: the player asks for the number after the last segment it fetched; when the playlist now comes from another
  // source and numbers below that, it would wait for numbers that never come: it is restarted (pause and play) once
  function followSequence(text) {
    const newest = newestNumber(text);
    if (newest == null) return;
    const previous = state.delivered;
    state.delivered = { source: state.source, newest };
    state.lastDelivered = text;
    if (!previous || previous.source === state.source || newest >= previous.newest) return;
    if (previous.newest - newest <= SEQUENCE_SLACK) {
      // the page's prefetch lines and a poll of jitter: the live edge lists these numbers within two polls and the
      // player holds what it prefetched meanwhile; a restart would flush that buffer for nothing
      log('sequence back ' + previous.newest + ' -> ' + newest + ' at a change of source (' + previous.source.slice(-24) + ' -> ' + state.source.slice(-24) + '): within the prefetch slack, not restarted');
      emit('sequenceBack', { from: previous.newest, to: newest });
      return;
    }
    log('sequence back ' + previous.newest + ' -> ' + newest + ' at a change of source (' + previous.source.slice(-24) + ' -> ' + state.source.slice(-24) + ')');
    emit('sequenceRestart', { from: previous.newest, to: newest });
    pauseAndPlay('sequence back');
  }

  async function onFetch(text, url) {
    state.source = MAIN_SOURCE;
    // the page's numbers as the player knows them: every backup of this break is aligned to these (F-23)
    const faking = !RELEASE && state.fakeBreakUntil > Date.now() && state.vodRun;
    if (!faking && state.vodRun && state.delivered && isVodSource(state.delivered.source) && detectAds(text).class !== 'SSAI') await vodExit(text, url);
    if (!faking) followLiveSequence(text);
    state.kind = 'live';
    let out = await playlistFor(shiftSequence(text, state.pageShift), url);
    if (state.source === MAIN_SOURCE && !state.pageLive) out = rebasePage(out);
    followSequence(out);
    if (state.kind === 'live') {
      // the newest content segment the player now holds, in the live count: where the recording takes over from
      const newest = sequenceReference(out);
      if (newest) {
        const resolve = (uri) => {
          try {
            return uri ? new URL(uri, url).href : null;
          } catch {
            return null;
          }
        };
        state.liveContent = { number: newest.sequence - state.liveAhead, duration: newest.duration, endTime: newest.time + newest.duration * 1000, uri: resolve(newest.uri), map: resolve(newest.map) };
      }
    }
    return out;
  }

  // the page's own numbers from EXT-X-TWITCH-LIVE-SEQUENCE: exact, and the same count the backups use, so the page
  // comes back after a break on the segment that continues the delivery whatever its date-times say. Read from every
  // page playlist without ad segments: during a stitched break the window is pinned at the pod (its MEDIA-SEQUENCE
  // stops while the tag goes on), and the shift read before it still gives the pod's first number the one of the
  // segment it replaced, which is what the merge and the blank segments need
  //
  // Unless the last playlist given was the page's own. Since 2026-12 the usual break has no clean backup (the midroll
  // reaches every token of the viewer at once), so the player sits through the pod on the page's playlist, blank
  // segments and all, and then plays the live content Twitch lists under the pod: it holds this session's numbers,
  // which the pod has pushed ahead of the live count (46 numbers for a pod during which the stream moved 37, reventxz
  // 2026-12-05), and the next page playlist continues them exactly (4667 -> 4668). Renumbered to the live count it
  // read 8 below what the player held, and the player waited those 8 segments: 7 and 16 s of buffering after the two
  // breaks of that morning, ended by the guardian's pause/play. So the page's numbers stay, and the gap goes to
  // liveAhead, which every backup gets on top of its own count from then on
  function followLiveSequence(text) {
    const live = liveShift(text);
    if (live == null) return;
    state.pageLive = true;
    if (detectAds(text).class === 'SSAI') return;
    const shift = live + state.liveAhead;
    if (shift === state.pageShift) return;
    const extra = shift - state.pageShift;
    if (state.delivered && state.delivered.source === MAIN_SOURCE) {
      state.liveAhead -= extra;
      state.sequenceShifts.clear();
      log('page playlist keeps its numbers after a break on its own playlist (newest ' + (newestNumber(text) + state.pageShift) + '; ' + (extra < 0 ? -extra + ' ahead of' : extra + ' behind') + ' the live count, ' + state.liveAhead + ' in all)');
      emit('pageKept', { ahead: -extra, total: state.liveAhead });
      return;
    }
    state.pageShift = shift;
    if (state.pageSequence) state.pageSequence = { ...state.pageSequence, sequence: state.pageSequence.sequence + extra };
    log('page playlist numbered ' + (extra > 0 ? '+' : '') + extra + ' by LIVE-SEQUENCE (newest ' + newestNumber(text) + ' -> ' + (newestNumber(text) + shift) + '; offset now ' + (shift > 0 ? '+' : '') + shift + ')');
    emit('pageRebased', { shift: extra, total: shift, live: true });
  }

  // the page's own playlist after a delivery from another source: its numbers get what continues that delivery, kept
  // for every page playlist until the next master. With segments of the same length on both sides this is 0
  function rebasePage(text) {
    const previous = state.delivered;
    if (!previous || previous.source === MAIN_SOURCE || !state.lastDelivered) return text;
    const extra = pageRebase(text, state.lastDelivered);
    if (!extra) return text;
    state.pageShift += extra;
    if (state.pageSequence) state.pageSequence = { ...state.pageSequence, sequence: state.pageSequence.sequence + extra }; // read before the rebase (F-23 reference)
    log('page playlist numbered ' + (extra > 0 ? '+' : '') + extra + ' to continue the last delivery (newest ' + newestNumber(text) + ' -> ' + (newestNumber(text) + extra) + '; offset now ' + (state.pageShift > 0 ? '+' : '') + state.pageShift + ')');
    emit('pageRebased', { shift: extra, total: state.pageShift });
    return shiftSequence(text, extra);
  }

  // the last same-quality backup playlist, given again while it is fresh (HOLD_MS): the player sees a poll without a
  // new segment, as live HLS has anyway, instead of a drop to 360p or a restart. null when there is none to give
  function holdLast(target, now, why) {
    const held = state.lastBackup;
    if (!held || now - held.at > HOLD_MS || qualityName(held.quality) !== qualityName(target.quality)) return null;
    log(why + ': the last ' + (target.quality || '?') + ' playlist (' + Math.round((now - held.at) / 100) / 10 + ' s old) given again');
    emit('backupHeld', { ageMs: now - held.at, why });
    const b = state.break;
    if (b) b.held = (b.held || 0) + 1;
    state.source = held.source;
    return held.text;
  }

  async function playlistFor(text, url) {
    if (!state.channel) return text;
    const summary = summarize(text);
    notePoll(summary);

    if (summary.cls !== 'SSAI') {
      if (!RELEASE && state.fakeBreakUntil > Date.now()) {
        const fake = await serveVod(url, 'fake break');
        if (fake != null) return fake;
      }
      state.vodRun = null;
    }

    if (summary.cls === 'MARKED_LIVE') {
      // markers over live segments: the ad comes client-side (twitch-maf-ad, answered empty by the page) or the break
      // is announced past the last segment (B-034): its prefetch lines go and their URIs are answered blank
      state.pageSequence = sequenceReference(text) || state.pageSequence;
      const announced = blankAds(text, [], url);
      if (!announced.uris.length) return text;
      listBlank(announced.uris, announced.uris.length);
      log('break announced past the last segment: ' + announced.uris.length + ' prefetch URI(s) removed and answered blank');
      return stripAdDateranges(announced.text);
    }
    if (summary.cls !== 'SSAI') {
      adBreakPoll(false, text, summary);
      state.pageSequence = sequenceReference(text) || state.pageSequence;
      state.sequenceShifts.clear();
      return text;
    }

    adBreakPoll(true, text, summary);
    const b = state.break;
    if (b) b.polls++;
    emit('adDetected', { adSegments: summary.adSegments, segments: summary.segments });

    if (summary.liveAfterAds > 0 && state.delivered && state.delivered.source === MAIN_SOURCE) {
      // the pod is over for this session (live segments follow it) and the player is on the page's own playlists: it
      // is already playing that live content, on this session's numbers. It stays here until Twitch drops the pod from
      // the playlist. A backup that turns clean now numbers below what the player holds by what the pod added, and
      // F-24 restarted a player that was playing (2026-12-04, esportmaniacos: 3839 -> 3831, nine breaks of eleven)
      if (b) {
        if (!b.tail) {
          log('live segments follow the pod (' + summary.liveAfterAds + ') and the player is on the page playlist: it stays on it, no backup asked');
          emit('pageTail', { liveAfterAds: summary.liveAfterAds });
        }
        b.tail = (b.tail || 0) + 1;
      }
      return servePage(text, url, []);
    }

    if (state.vodRun && state.delivered && isVodSource(state.delivered.source)) {
      // on the recording already: it stays there for the rest of the pod. A backup that turned clean now would be
      // the live edge, one or two recording segments ahead of what the player has, and the tokens of every round
      // are not asked for
      const recorded = await serveVod(url, 'still in the pod');
      if (recorded != null) return recorded;
      state.vodRun = null;
    }

    const waited = await awaitBackupMasters(FIRST_BACKUP_WAIT_MS);
    if (waited != null) {
      log('no backup master yet: waited ' + waited + ' ms for the tokens in flight, ' + state.backups.size + ' master(s) ready');
      emit('backupsAwaited', { ms: waited, masters: state.backups.size });
    }

    // F-09, F-10, F-25, F-26: the first type alone, then the rest at once, in order; a clean backup that lists nothing
    // past the player's newest number waits for the types after it. autoplay (360p) waits for everything of the
    // player's quality: a clean web type, an announced one with its announcement stripped, the last delivery held
    const dump = [];
    const target = variantTarget(url);
    const now = Date.now();
    const types = backupPlayerTypes().filter((type) => (state.contaminatedUntil.get(type) || 0) <= now);
    const rounds = [types.slice(0, 1), types.slice(1)].filter((round) => round.length);
    let behind = null;
    let announced = null;
    let low = null;
    for (const round of rounds) {
      const backups = await Promise.all(round.map((type) => fetchBackup(type, target)));
      for (const backup of backups) noteBackup(backup, dump);
      log('backups: ' + backups.map((x) => x.label + '=' + x.verdict + (x.variant ? '@' + x.variant.name : '') + (x.detail ? '(' + x.detail + ')' : '')).join('  '));
      for (const backup of backups) {
        if (isLowQuality(backup.type)) {
          // the first clean one in the chain's order: autoplay, then picture-by-picture
          if (backup.data && !low) low = backup;
          continue;
        }
        if (backup.verdict === 'announced' && !announced && backup.variant && qualityName(backup.variant.name) === qualityName(target.quality)) announced = backup;
        if (!backup.data) continue;
        const source = withoutQuery(backup.variant.url);
        const aligned = alignSequence(backup.data, backup.variant, text);
        if (listsNothingNew(aligned.text, source)) {
          emit('backupBehind', { playerType: backup.type });
          log('backup ' + backup.type + ' lists nothing past ' + state.delivered.newest + ': kept as the last choice');
          if (!behind) behind = { backup, aligned, source };
          continue;
        }
        return useBackup(backup, aligned, source);
      }
    }
    if (behind) {
      // every clean backup numbers below the last delivery (2026-10-18, ibai: the four tokens taken after popout announced
      // its break were one segment behind): given one of them, F-24 would restart the player, which flushes its buffer
      // and resets its clock for a lag the backups close by the next poll. The last playlist is given again instead
      // while it is fresh; one poll without a new segment is ordinary live HLS. At parity nothing restarts: used as is
      const newest = newestNumber(behind.aligned.text);
      const kept = newest != null && newest < state.delivered.newest ? holdLast(target, now, 'every clean backup lists nothing past ' + state.delivered.newest) : null;
      if (kept != null) return kept;
      return useBackup(behind.backup, behind.aligned, behind.source);
    }
    if (announced) {
      // its break is announced past its last segment: the same treatment as the page's own announcement (prefetch,
      // DISCONTINUITY and MAP of the ad removed, the ad URIs answered blank, the ad DATERANGEs stripped)
      const cleaned = blankAds(announced.dump[0], [], announced.variant.url);
      if (cleaned.uris.length) listBlank(cleaned.uris, cleaned.uris.length);
      const source = withoutQuery(announced.variant.url);
      const aligned = alignSequence(stripAdDateranges(cleaned.text), announced.variant, text);
      if (!listsNothingNew(aligned.text, source)) {
        log('no clean backup at ' + (target.quality || '?') + ': ' + announced.type + ' with its own announcement stripped');
        emit('backupAnnouncedUsed', { playerType: announced.type });
        return useBackup({ ...announced, data: aligned.text }, aligned, source);
      }
    }
    const kept = holdLast(target, now, 'no clean backup at ' + (target.quality || '?'));
    if (kept != null) return kept;
    // the recording at the player's own quality before a 360p stream
    const recorded = await serveVod(url, 'no clean backup at ' + (target.quality || '?'));
    if (recorded != null) return recorded;
    if (low) {
      const source = withoutQuery(low.variant.url);
      const aligned = alignSequence(low.data, low.variant, text);
      return useBackup(low, aligned, source);
    }
    return servePage(text, url, dump);
  }

  // no clean backup: the page's playlist with ad segments replaced by time (F-13), the rest answered blank (F-14)
  function servePage(text, url, dump) {
    const b = state.break;
    state.kind = 'pod';
    const merged = mergeWithBackups([text, ...dump]);
    if (merged.replaced) emit('segmentsReplaced', { count: merged.replaced });
    if (!merged.remaining.length) {
      if (b) b.merged++;
      log('player <- page playlist with ' + merged.replaced + ' ad segment(s) replaced from the backups');
      return stripAdDateranges(merged.text);
    }
    if (!state.delivered) {
      // nothing has been given to this player since its master (the first poll of a channel load or of a reload, born
      // inside a pod with every web token asked alongside it). It cannot start on blank segments: the blank is an fMP4
      // init segment with no samples, and a player with nothing appended never calls play nor polls again (2026-10-25:
      // 38 s black; 2026-10-31: 5 min 20 s, until Twitch's own "Outside live window" reset). It gets the playlist as
      // it came, ad segments included: a few seconds of the ad, and the next poll finds the backups ready
      if (b) b.passed = (b.passed || 0) + 1;
      log('player <- page playlist as it came, ' + merged.remaining.length + ' ad segment(s) included: nothing delivered since the master, and a player that has not started cannot play blank segments');
      emit('adPassedThrough', { count: merged.remaining.length });
      return text;
    }
    if (b) b.merged++;
    const blanked = blankAds(merged.text, merged.remaining, url);
    listBlank(blanked.uris, blanked.segments);
    if (b) b.blanked++;
    log('player <- page playlist with ' + merged.replaced + ' ad segment(s) replaced and ' + blanked.segments + ' left (answered blank), ' + (blanked.uris.length - blanked.segments) + ' ahead URI(s) removed');
    return stripAdDateranges(blanked.text);
  }

  function notePoll(summary) {
    state.polls++;
    const fresh = summary.classes.filter((c) => !state.seenClasses.has(c));
    for (const c of fresh) state.seenClasses.add(c);
    if (fresh.length) {
      log('DATERANGE classes seen: ' + fresh.join(', ') + (summary.stitched ? ' (roll=' + (summary.rollType || '?') + ', pod=' + (summary.podLength || '?') + ', adSegments=' + summary.adSegments + '/' + summary.segments + ')' : ''));
      post({ adblock: 'classes', classes: fresh });
    }
    if (state.polls % 30 === 1) log('poll #' + state.polls + ' quality=' + (state.quality || '?') + ' seq=' + summary.mediaSequence + ' segments=' + summary.segments + ' class=' + summary.cls + ' classes=[' + summary.classes.join(',') + '] backups=[' + [...state.backups.keys()].join(',') + ']');
  }

  // --- the fetch routes (app.controller.ts) ------------------------------------------------------------

  const responseInit = (response) => {
    const headers = {};
    const type = response.headers.get('Content-Type');
    if (type) headers['Content-Type'] = type;
    return { status: response.status, statusText: response.statusText, headers };
  };

  // the player's usher request: channel, usher URL and variants; a new master clears the sequence state (F-23, F-24)
  async function onChannelMaster(input, init, url) {
    const response = await request(input, init);
    if (!response.ok) {
      log('usher answered ' + response.status + ' for ' + url.slice(0, 90));
      return response;
    }
    const text = await response.text();
    try {
      const channel = channelFromUsher(url);
      const flags = tokenFlags(tokenFromUsherUrl(url) || '');
      const variants = parseVariants(text);
      log('master ' + (channel || '?') + ' player_type=' + flags.player_type + ' show_ads=' + flags.show_ads + ' server_ads=' + flags.server_ads + ' hide_ads=' + flags.hide_ads + ' variants=' + variants.map((v) => v.name).join('/'));
      post({ adblock: 'master', info: { channel, playerType: flags.player_type, flags, variants: variants.map((v) => v.name) } });
      if (channel !== state.channel) {
        state.backups.clear();
        state.pendingAccess.clear();
        state.pinnedType = null;
        state.contaminatedUntil.clear();
        state.lastBackup = null;
        state.lastPrewarm = -Infinity;
      }
      state.channel = channel;
      state.usherUrl = url;
      state.playerVariants.clear();
      for (const variant of variants) state.playerVariants.set(withoutQuery(variant.url), variant);
      state.pageSequence = null;
      state.sequenceShifts.clear();
      state.delivered = null;
      state.lastDelivered = null;
      state.pageShift = 0;
      state.pageLive = false;
      state.liveAhead = 0;
      state.liveContent = null;
      state.vodRun = null;
      state.vodLists.clear();
      state.vod = null;
      prewarmBackups('channel load');
      createVodAccess();
      keepAppAlive();
    } catch (e) {
      log('master handling failed: ' + ((e && e.stack) || e));
    }
    return new Response(text, responseInit(response));
  }

  // E10: the page's own picture-by-picture master, 3 to 14 s before most stitched midrolls (B-044): it brings the
  // prewarm, and the mini player gets an empty answer, as in Purple. And, as in Purple (onChannelPicture), the master
  // itself is kept as the picture-by-picture backup: it is the stream Twitch means to show next to the ad
  async function onPbypMaster(input, init, url) {
    const response = await request(input, init);
    if (!response.ok) return response;
    try {
      const text = await response.text();
      const variants = parseVariants(text);
      for (const variant of variants) state.pbypVariants.add(withoutQuery(variant.url));
      const channel = channelFromUsher(url);
      if (variants.length && channel && channel === state.channel) state.backups.set(PICTURE_TYPE, { variants, token: tokenFlags(tokenFromUsherUrl(url) || ''), at: Date.now(), origin: 'page' });
      log('picture-by-picture master requested by the page (answered empty' + (state.backups.get(PICTURE_TYPE) && state.backups.get(PICTURE_TYPE).origin === 'page' ? ', kept as a backup: ' + variants.map((v) => v.name).join('/') : '') + '): prewarming backups');
      post({ adblock: 'master', info: { channel: channelFromUsher(url), playerType: 'picture-by-picture', flags: tokenFlags(tokenFromUsherUrl(url) || ''), variants: [] } });
      prewarmBackups('picture-by-picture');
      if (!state.vod || (!state.vod.id && Date.now() - state.vod.at > 60000) || Date.now() - state.vod.at > VOD_AGE_MS) createVodAccess();
    } catch (e) {
      log('picture-by-picture handling failed: ' + ((e && e.stack) || e));
    }
    return new Response('', { status: 200 });
  }

  const isPlayerPlaylist = (url) => {
    const key = withoutQuery(url);
    if (state.pbypVariants.has(key)) return false;
    return state.playerVariants.has(key) || (isM3u8(url) && /\/v1\/playlist\//.test(url));
  };

  async function onMediaPlaylist(input, init, url) {
    const response = await request(input, init);
    if (!response.ok) return response;
    const text = await response.text();
    if (!text.startsWith('#EXTM3U')) return new Response(text, responseInit(response));
    remember('player', url, text);
    let out = text;
    try {
      const current = state.playerVariants.get(withoutQuery(url));
      if (current) state.quality = current.name;
      out = await onFetch(text, url);
      if (out !== text) remember('delivered', url, out);
    } catch (e) {
      // a failure in the blocking logic must not stop the player: it gets Twitch's playlist
      log('blocking logic failed, playlist passed through: ' + ((e && e.stack) || e));
      out = text;
    }
    return new Response(out, responseInit(response));
  }

  // The route is chosen here; the handlers run the original request themselves so that its own failures (an abort
  // by the player, a network error) reach the player as they are, instead of being retried
  scope.fetch = function (input, init) {
    let route = null;
    let url = '';
    try {
      url = urlOf(input);
      if (url && isBlankSegment(url)) {
        state.blankAnswered++;
        if (state.blankAnswered <= 5 || state.blankAnswered % 20 === 0) log('ad media answered with the blank segment (#' + state.blankAnswered + '): ' + url.slice(0, 100));
        emit('blankAnswered', { url });
        return Promise.resolve(blankSegment());
      }
      if (isUsher(url)) route = isPbypUsher(url) ? onPbypMaster : onChannelMaster;
      else if (isPlayerPlaylist(url)) route = onMediaPlaylist;
    } catch (e) {
      log('fetch hook failed to route, request passed through: ' + ((e && e.stack) || e));
      route = null;
    }
    return route ? route(input, init, url) : request(input, init);
  };

  // the pure pieces, for test/twitch-playlists.mjs
  if (!RELEASE) scope.__adblockTwitchWorker = { detectAds, readSegments, isCleanBackup, mergeWithBackups, blankAds, stripAdDateranges, newestNumber, sequenceReference, sequenceShift, shiftSequence, pageRebase, liveSequence, liveShift, alignSequence, followLiveSequence, followSequence, onFetch, serveVod, vodExit, vodList, tsStart, mp4Tracks, mp4Start, mediaStart, parseVariants, pickVariant, summarize, awaitBackupMasters, state };

  log('worker hook installed');
})(self);
