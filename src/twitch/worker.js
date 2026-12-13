// getFran AdBlock: the Twitch part that runs in the player's worker.
// Portions ported from Purple Ads Blocker by Arthur Bolsoni (https://github.com/arthurbolsoni/Purple-adblock,
// Apache License 2.0) and from TwitchAdSolutions (https://github.com/pixeltris/TwitchAdSolutions, MIT License).
// This file was modified by this project: it is not the code of either as distributed.
// The attributions and the license texts are in THIRD_PARTY_NOTICES.md.
(function (scope) {
  if (scope.__adblockHooked) return;
  scope.__adblockHooked = true;

  const TAG = '[AdBlock/twitch:worker]';
  const RELEASE = typeof __RELEASE__ !== 'undefined' && __RELEASE__;
  const request = scope.fetch.bind(scope);
  const GQL_URL = 'https://gql.twitch.tv/gql';
  const PLAYBACK_ACCESS_TOKEN_HASH = 'ed230aa1e33e07eebb8928504583da78a5173989fadfb1ac94be06a04f3cdbe9';
  const PLAYBACK_ACCESS_TOKEN_QUERY =
    'query PlaybackAccessToken_Template($login: String!, $isLive: Boolean!, $vodID: ID!, $isVod: Boolean!, $playerType: String!, $platform: String!) { streamPlaybackAccessToken(channelName: $login, params: {platform: $platform, playerBackend: "mediaplayer", playerType: $playerType}) @include(if: $isLive) { value signature __typename } videoPlaybackAccessToken(id: $vodID, params: {platform: $platform, playerBackend: "mediaplayer", playerType: $playerType}) @include(if: $isVod) { value signature __typename }}';

  const APP_CLIENTS = {
    'app:android': { id: 'kd1unb4b3q4t58fwlpcbzcbnm76a8fp', platform: 'android' },
    'app:ios': { id: '85lcqzxpb9bqu9z6ga1ol55du', platform: 'ios' },
    'app:tv': { id: 'ue6666qo983tsx6so1t0vnawi233wa', platform: 'android_tv' },
  };
  const BACKUP_TYPES = Object.keys(APP_CLIENTS);
  const OWN_QUERY = 'pf=0';
  const own = (url) => {
    const hash = url.indexOf('#');
    const base = hash < 0 ? url : url.slice(0, hash);
    return base + (base.includes('?') ? '&' : '?') + OWN_QUERY + (hash < 0 ? '' : url.slice(hash));
  };
  const APP_ALIVE_MS = 8000;
  const CONTAMINATED_MS = 2000;
  const HOLD_MS = 3000;
  const BLANK_TTL_MS = 120000;
  const PREWARM_MS = 60000;
  const FIRST_BACKUP_WAIT_MS = 2500;
  const MOVE_WAIT_MS = 8000;
  const MOVE_BACK_MS = 4000;
  const RECOVERING_MS = 10000;
  const MAIN_SOURCE = 'page';
  const SEQUENCE_TOLERANCE = 0.05;
  const SEQUENCE_SLACK = 3;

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
  function blankSegment() {
    if (!blankBytes) blankBytes = Uint8Array.from(atob(BLANK_MP4), (c) => c.charCodeAt(0));
    return new Response(blankBytes.slice(), { headers: { 'Content-Type': 'video/mp4' } });
  }

  const state = {
    channel: null,
    usherUrl: null,
    quality: null,
    playerVariants: new Map(),
    pbypVariants: new Set(),
    backups: new Map(),
    pendingAccess: new Map(),
    pinnedType: null,
    contaminatedUntil: new Map(),
    blankUris: new Map(),
    ownMedia: new Map(),
    lastPrewarm: -Infinity,
    pageSequence: null,
    sequenceShifts: new Map(),
    source: MAIN_SOURCE,
    delivered: null,
    lastDelivered: null,
    deliveredVariant: null,
    move: null,
    fakeMove: null,
    pageShift: 0,
    pageLive: false,
    liveAhead: 0,
    fakeChainUntil: 0,
    lastBackup: null,
    adState: 'idle',
    endedAt: 0,
    break: null,
    seenClasses: new Set(),
    pageClass: '',
    polls: 0,
    blankAnswered: 0,
    recent: [],
  };

  const post = (message) => {
    try {
      scope.postMessage(message);
    } catch {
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

  scope.addEventListener('message', (event) => {
    const data = event && event.data;
    if (!data || typeof data.funcName !== 'string' || !data.funcName.startsWith('adblock')) return;
    if (data.funcName === 'adblockFakeBreak') {
      if (!RELEASE) {
        const seconds = Number((data.value && typeof data.value === 'object' ? data.value.seconds : data.value) || 0);
        state.fakeChainUntil = Date.now() + seconds * 1000;
        state.fakeMove = data.value && typeof data.value === 'object' && data.value.move ? { from: qualityName(state.quality) } : null;
        setTimeout(() => {
          state.fakeMove = null;
          if (state.move && !state.break) moveBack('the fake break is over');
        }, seconds * 1000 + MOVE_BACK_MS);
        log('fake break for ' + seconds + ' s: every poll answered by the first clean backup of the chain' + (state.fakeMove ? ', the player moved off ' + state.fakeMove.from + ' for it' : ''));
      }
    } else if (data.funcName === 'adblockDump') {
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
          break: state.break,
          move: state.move ? { ...state.move, held: state.move.held != null } : null,
          recent: state.recent,
        },
      });
    }
  });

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

  const EXTINF = /^#EXTINF:([^,]*),?(.*)$/;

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

  const TITLE_MARKERS = ['stitched', 'Amazon', 'DCM,'];
  const URI_MARKERS = ['/adsquared/', '/_404/', '/processing'];
  const AD_CLASSES = ['twitch-stitched-ad', 'twitch-maf-ad'];
  const AD_ATTRIBUTES = ['X-TV-TWITCH-AD-AD-SESSION-ID=', 'X-TV-TWITCH-AD-RADS-TOKEN='];

  const isAdUri = (uri) => URI_MARKERS.some((marker) => uri.includes(marker));
  const isAdSegment = (title, uri) => TITLE_MARKERS.some((marker) => title.includes(marker)) || isAdUri(uri);
  const isStitchedMarker = (line) => line.startsWith('#EXT-X-DATERANGE:') && (attr(line, 'CLASS').startsWith('twitch-stitched') || attr(line, 'ID').startsWith('stitched-ad'));

  function isPlaylistMarker(line) {
    if (line.startsWith('#EXT-X-CUE-OUT')) return true;
    if (!line.startsWith('#EXT-X-DATERANGE:')) return false;
    const cls = attr(line, 'CLASS');
    return AD_CLASSES.includes(cls) || cls.startsWith('twitch-stitched') || attr(line, 'ID').startsWith('stitched-ad') || AD_ATTRIBUTES.some((a) => line.includes(a));
  }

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

  const isCleanBackup = (text) => detectAds(text).class !== 'SSAI' && !text.split('\n').some((line) => isStitchedMarker(line.trim()));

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
    const liveAfterAds = detected.adSegments.length ? Math.max(0, segments - 1 - detected.adSegments[detected.adSegments.length - 1]) : 0;
    return { classes: [...classes], stitched, rollType, podLength, segments, adSegments: detected.adSegments.length, liveAfterAds, cls: detected.class, mediaSequence: mediaSequence(lines) };
  }

  const MEDIA_SEQUENCE = '#EXT-X-MEDIA-SEQUENCE:';

  function mediaSequence(lines) {
    const line = lines.find((raw) => raw.trim().startsWith(MEDIA_SEQUENCE));
    const value = line ? Number(line.trim().slice(MEDIA_SEQUENCE.length)) : NaN;
    return Number.isInteger(value) ? value : null;
  }

  const LIVE_SEQUENCE = '#EXT-X-TWITCH-LIVE-SEQUENCE:';

  function liveSequence(lines) {
    const line = lines.find((raw) => raw.trim().startsWith(LIVE_SEQUENCE));
    const value = line ? Number(line.trim().slice(LIVE_SEQUENCE.length)) : NaN;
    return Number.isInteger(value) ? value : null;
  }

  function liveShift(text) {
    const lines = text.split('\n');
    const live = liveSequence(lines);
    const first = mediaSequence(lines);
    return live != null && first != null ? live - first : null;
  }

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

  function sequenceShift(backup, reference) {
    const own = sequenceReference(backup);
    if (!own) return null;
    const position = reference.sequence + (own.time - reference.time) / (reference.duration * 1000);
    return Math.ceil(position - own.sequence - SEQUENCE_TOLERANCE) || 0;
  }

  function shiftSequence(text, shift) {
    if (!shift) return text;
    const lines = text.split('\n');
    const index = lines.findIndex((raw) => raw.trim().startsWith(MEDIA_SEQUENCE));
    const first = mediaSequence(lines);
    if (index < 0 || first == null) return text;
    lines[index] = lines[index].replace(String(first), String(first + shift));
    return lines.join('\n');
  }

  function pageRebase(page, delivered) {
    const reference = sequenceReference(delivered);
    return reference ? sequenceShift(page, reference) : null;
  }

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

  function aheadUri(line) {
    if (line.startsWith('#EXT-X-TWITCH-PREFETCH:')) return line.slice('#EXT-X-TWITCH-PREFETCH:'.length).trim();
    if (line.startsWith('#EXT-X-PART:') || line.startsWith('#EXT-X-PRELOAD-HINT:')) return uriAttr(line);
    return null;
  }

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
    let owner = 0;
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

  const AD_DATERANGE = /^#EXT-X-DATERANGE:.*CLASS="(twitch-stitched-ad|twitch-ad-quartile)"/;
  function stripAdDateranges(text) {
    const lines = text.split('\n');
    const kept = lines.filter((line) => !AD_DATERANGE.test(line.trim()));
    return kept.length === lines.length ? text : kept.join('\n');
  }

  async function appAccessToken(channel, app) {
    const variables = { isLive: true, login: channel, isVod: false, vodID: '', playerType: 'site', platform: app.platform };
    const bodies = [
      { operationName: 'PlaybackAccessToken', variables, extensions: { persistedQuery: { version: 1, sha256Hash: PLAYBACK_ACCESS_TOKEN_HASH } } },
      { operationName: 'PlaybackAccessToken_Template', query: PLAYBACK_ACCESS_TOKEN_QUERY, variables },
    ];
    let error = '';
    for (const body of bodies) {
      const response = await request(own(GQL_URL), { method: 'POST', credentials: 'omit', headers: { 'Client-ID': app.id, 'Content-Type': 'text/plain;charset=UTF-8' }, body: JSON.stringify(body) });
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

  function usherUrl(channel, access, original) {
    let codecs = 'avc1';
    try {
      codecs = new URL(original).searchParams.get('supported_codecs') || codecs;
    } catch {
    }
    return (
      'https://usher.ttvnw.net/api/channel/hls/' + encodeURIComponent(channel) + '.m3u8?allow_source=true&fast_bread=true&p=' + Math.floor(Math.random() * 1e7) +
      '&player_backend=mediaplayer&playlist_include_framerate=true&reassignments_supported=false&sig=' + encodeURIComponent(access.signature) +
      '&supported_codecs=' + encodeURIComponent(codecs) + '&token=' + encodeURIComponent(access.token) + '&' + OWN_QUERY
    );
  }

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
      const access = await appAccessToken(channel, APP_CLIENTS[type]);
      const master = await (await request(usherUrl(channel, access, state.usherUrl))).text();
      const variants = parseVariants(master);
      if (channel !== state.channel) return;
      if (!variants.length) {
        log('backup ' + type + ': master without variants (' + master.replace(/\s+/g, ' ').slice(0, 100) + ')');
        return;
      }
      state.backups.set(type, { variants, token: tokenFlags(access.token), at: Date.now() });
      log('backup ' + type + ': master ready in ' + (Date.now() - started) + ' ms, variants ' + variants.map((v) => v.name).join('/'));
    } catch (e) {
      log('backup ' + type + ': token or master failed: ' + String((e && e.message) || e).slice(0, 160));
    }
  }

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

  function awaitBackupMasters(maxMs) {
    if (state.backups.size || !state.pendingAccess.size) return Promise.resolve(null);
    const started = Date.now();
    const pending = [...state.pendingAccess.entries()];
    return new Promise((resolve) => {
      let left = pending.length;
      const timer = setTimeout(() => resolve(Date.now() - started), maxMs);
      const settled = (type) => {
        left--;
        if (left > 0 && !state.backups.has(type)) return;
        clearTimeout(timer);
        resolve(Date.now() - started);
      };
      for (const [type, p] of pending) p.then(() => settled(type), () => settled(type));
    });
  }

  let appAliveTimer = null;
  function keepAppAlive() {
    clearTimeout(appAliveTimer);
    if (!state.channel) return;
    appAliveTimer = setTimeout(async () => {
      try {
        const type = backupPlayerTypes()[0];
        const master = state.backups.get(type);
        if (!master) createStreamAccess(type);
        else if (state.adState === 'idle') {
          const variant = pickVariant(master.variants, { quality: state.quality || '' });
          if (variant) {
            const response = await request(own(variant.url));
            const text = response.ok ? await response.text() : '';
            if (!response.ok) state.backups.delete(type);
            else {
              master.reads = (master.reads || 0) + 1;
              if (master.reads === 1 || !isCleanBackup(text)) log('app session ' + type + ' kept alive: read ' + master.reads + (isCleanBackup(text) ? ', clean' : ', WITH an ad of its own (' + detectAds(text).class + ')'));
            }
          }
        }
      } catch {
      }
      keepAppAlive();
    }, APP_ALIVE_MS);
  }

  function backupPlayerTypes() {
    const pinned = state.pinnedType && BACKUP_TYPES.includes(state.pinnedType) ? state.pinnedType : null;
    return pinned ? [pinned, ...BACKUP_TYPES.filter((type) => type !== pinned)] : BACKUP_TYPES.slice();
  }

  function variantTarget(url) {
    const variant = state.playerVariants.get(withoutQuery(url));
    return variant ? { quality: variant.name, resolution: variant.resolution, codecs: variant.codecs } : { quality: state.quality || '' };
  }

  function otherCodec(variant, target) {
    const family = codecFamily(target && target.codecs);
    const other = codecFamily(variant && variant.codecs);
    return family !== '' && other !== '' && family !== other;
  }

  const blankFits = (target) => ['', 'avc'].includes(codecFamily(target && target.codecs));

  function sameRendition(variant, target) {
    const wanted = qualityName(target.quality);
    if (!variant || (!wanted && !target.resolution)) return true;
    if (otherCodec(variant, target)) return false;
    return (wanted !== '' && qualityName(variant.name) === wanted) || (!!target.resolution && variant.resolution === target.resolution);
  }

  function sameCodec(variant, target) {
    const family = codecFamily(target.codecs);
    const other = codecFamily(variant && variant.codecs);
    return family !== '' && family === other;
  }

  function variantLike(variant) {
    for (const own of state.playerVariants.values()) {
      const target = { quality: own.name, resolution: own.resolution, codecs: own.codecs };
      if (sameCodec(variant, target) && sameRendition(variant, target)) return own;
    }
    return null;
  }

  function variantBelow(target) {
    const current = [...state.playerVariants.values()].find((own) => qualityName(own.name) === qualityName(target.quality));
    const lower = [...state.playerVariants.values()].filter((own) => current && own.bandwidth < current.bandwidth).sort((a, b) => b.bandwidth - a.bandwidth);
    for (const own of lower) {
      const wanted = { quality: own.name, resolution: own.resolution, codecs: own.codecs };
      for (const master of state.backups.values()) if (master.variants.some((variant) => sameCodec(variant, wanted) && sameRendition(variant, wanted))) return own;
    }
    return null;
  }

  function podAnnounced(text) {
    const lines = text.split('\n').map((line) => line.trim());
    let last = -1;
    lines.forEach((line, index) => {
      if (line && !line.startsWith('#')) last = index;
    });
    return lines.some((line, index) => index > last && isStitchedMarker(line));
  }

  function moveFor(target) {
    if (codecFamily(target.codecs) === '') return null;
    let own = null;
    for (const type of backupPlayerTypes()) {
      const master = state.backups.get(type);
      const variant = master ? pickVariant(master.variants, target) : null;
      if (!variant) continue;
      if (sameCodec(variant, target)) return null;
      own = own || variantLike(variant);
    }
    return own;
  }

  function askMove(own, target, url, now, early) {
    const from = withoutQuery(url);
    let move = state.move;
    if (!move || move.from !== from) {
      move = state.move = { from, quality: target.quality || '', to: own.name, at: now, since: now, away: false, backAt: 0, held: state.deliveredVariant === from ? state.lastDelivered : null, late: false, fresh: false };
      log('no backup in the codec of ' + (target.quality || '?') + ': the player is asked to move to ' + own.name + ' for the break' + (early ? ', announced' : ''));
      emit('qualityMove', { from: target.quality || null, to: own.name, early: !!early });
      if (state.break && !early) state.break.moved = { from: target.quality || null, to: own.name, at: now };
      post({ adblock: 'quality-move', to: { name: own.name, resolution: own.resolution || null, codecs: own.codecs || null } });
    }
    return move;
  }

  function movePlayer(own, target, url, now) {
    const move = askMove(own, target, url, now, false);
    if (move.away) {
      move.away = false;
      move.since = now;
      move.late = false;
      log('the player is on ' + (target.quality || '?') + ' again with the break still on');
      emit('qualityMoveLeft', { on: target.quality || null, to: move.to });
    }
    if (now - move.since > MOVE_WAIT_MS) {
      if (!move.late) {
        move.late = true;
        log('the player has stayed on ' + (target.quality || '?') + ' for ' + Math.round((now - move.since) / 1000) + ' s with a move asked: the page playlist from here on');
        emit('qualityMoveLate', { from: target.quality || null, to: move.to });
      }
      return null;
    }
    if (move.held == null) return null;
    if (state.break) state.break.waited = (state.break.waited || 0) + 1;
    return move.held;
  }

  function moveBack(why) {
    const move = state.move;
    if (!move) return;
    state.move = null;
    log(why + ': the player is sent back to ' + (move.quality || 'where it was'));
    emit('qualityBack', { to: move.quality || null });
    post({ adblock: 'quality-back' });
  }

  function pauseAndPlay(why) {
    log('pause/play requested: ' + why);
    post({ adblock: 'pause' });
    post({ adblock: 'play' });
    post({ adblock: 'play' });
  }

  async function fetchBackup(type, target) {
    const master = state.backups.get(type);
    const label = type;
    if (!master) return { type, label, data: null, dump: [], contaminated: false, verdict: 'no-master' };
    const variant = pickVariant(master.variants, target);
    if (!variant) {
      state.backups.delete(type);
      return { type, label, data: null, dump: [], contaminated: false, verdict: 'no-variant' };
    }
    let text;
    try {
      const response = await request(own(variant.url));
      if (!response.ok) throw new Error('status ' + response.status);
      text = await response.text();
    } catch (e) {
      state.backups.delete(type);
      return { type, label, data: null, dump: [], contaminated: false, verdict: 'error', detail: String((e && e.message) || e).slice(0, 100), variant };
    }
    remember('backup:' + label, variant.url, text);
    if (!isCleanBackup(text)) {
      state.backups.delete(type);
      return { type, label, data: null, dump: [text], contaminated: true, verdict: detectAds(text).class === 'SSAI' ? 'ads' : 'announced', variant };
    }
    return { type, label, data: text, dump: [text], contaminated: false, verdict: 'clean', variant };
  }

  function noteBackup(backup, dump, target) {
    if (!backup.data) createStreamAccess(backup.type);
    if (!otherCodec(backup.variant, target)) for (const text of backup.dump) dump.push(text);
    if (backup.verdict === 'ads') state.contaminatedUntil.set(backup.type, Date.now() + CONTAMINATED_MS);
    const b = state.break;
    if (b) {
      const tally = (b.verdicts[backup.label] = b.verdicts[backup.label] || {});
      tally[backup.verdict] = (tally[backup.verdict] || 0) + 1;
    }
    if (backup.contaminated) for (const text of backup.dump) noteAds(backup.label, text);
  }

  function adsOf(text) {
    const ads = [];
    for (const line of text.split('\n')) {
      if (!line.startsWith('#EXT-X-DATERANGE') || !line.includes('CLASS="twitch-stitched-ad"')) continue;
      let body = {};
      try {
        body = JSON.parse(atob(attr(line, 'X-TV-TWITCH-AD-RADS-TOKEN').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) || {};
      } catch {  }
      ads.push({
        id: attr(line, 'ID'),
        roll: attr(line, 'X-TV-TWITCH-AD-ROLL-TYPE'),
        pod: attr(line, 'X-TV-TWITCH-AD-POD-POSITION') + '/' + attr(line, 'X-TV-TWITCH-AD-POD-LENGTH'),
        seconds: Math.round(numberAttr(line, 'DURATION') || 0),
        creative: attr(line, 'X-TV-TWITCH-AD-CREATIVE-ID'),
        lineItem: attr(line, 'X-TV-TWITCH-AD-LINE-ITEM-ID'),
        adSession: attr(line, 'X-TV-TWITCH-AD-AD-SESSION-ID'),
        viewer: body.viewer ? 'account' : body.viewer === '' ? 'none' : null,
        platform: body.platform_type || null,
        asked: body.duration == null ? null : body.duration,
        videoSession: body.video_session_id || null,
      });
    }
    return ads;
  }

  const BREAK_ADS_MAX = 60;
  function noteAds(source, text) {
    const b = state.break;
    if (RELEASE || !b) return;
    b.ads = b.ads || [];
    for (const ad of adsOf(text)) {
      if (b.ads.length >= BREAK_ADS_MAX || b.ads.some((x) => x.source === source && x.id === ad.id)) continue;
      b.ads.push({ source, at: Date.now(), ...ad });
    }
  }

  function alignSequence(backup, variant, main) {
    const key = withoutQuery(variant.url);
    let shift = state.sequenceShifts.get(key);
    if (shift == null) {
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

  function listsNothingNew(text, source) {
    if (!state.delivered || state.delivered.source === source) return false;
    const newest = newestNumber(text);
    return newest != null && newest <= state.delivered.newest;
  }

  function useBackup(backup, aligned, source) {
    state.pinnedType = backup.type;
    const b = state.break;
    const quality = backup.variant ? backup.variant.name : '?';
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
    state.lastBackup = { text: aligned.text, at: Date.now(), quality, codecs: (backup.variant && backup.variant.codecs) || '', source };
    noteOwnMedia(aligned.text, backup.variant && backup.variant.url);
    return aligned.text;
  }

  const OWN_MEDIA_TTL_MS = 120000;
  function noteOwnMedia(text, base) {
    const now = Date.now();
    for (const [uri, at] of state.ownMedia) if (now - at > OWN_MEDIA_TTL_MS) state.ownMedia.delete(uri);
    for (const raw of text.split('\n')) {
      const line = raw.trim();
      const uri = !line ? null : !line.startsWith('#') ? line : line.startsWith('#EXT-X-TWITCH-PREFETCH:') ? line.slice('#EXT-X-TWITCH-PREFETCH:'.length) : line.startsWith('#EXT-X-MAP:') ? uriAttr(line) : null;
      if (!uri) continue;
      try {
        state.ownMedia.set(new URL(uri, base || undefined).href, now);
      } catch {
      }
    }
  }

  function listBlank(uris, counted, target) {
    if (!blankFits(target)) {
      emit('blankUnfit', { count: counted, codec: codecFamily(target.codecs) });
      return false;
    }
    const now = Date.now();
    const added = uris.slice(0, counted).filter((uri) => !isBlankSegment(uri)).length;
    for (const [uri, at] of state.blankUris) if (now - at > BLANK_TTL_MS) state.blankUris.delete(uri);
    for (const uri of uris) state.blankUris.set(uri, now);
    if (added) {
      if (state.break) state.break.blankListed += added;
      emit('blankInserted', { count: added });
      post({ adblock: 'blank', uris: uris.slice(0, counted) });
    }
    return true;
  }

  function isBlankSegment(url) {
    const at = state.blankUris.get(url);
    return at != null && Date.now() - at <= BLANK_TTL_MS;
  }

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
      tail: 0,
      backups: [],
      verdicts: {},
    };
    if (state.move) state.break.moved = { from: state.move.quality || null, to: state.move.to, at: state.move.at };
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

  function followSequence(text) {
    const newest = newestNumber(text);
    if (newest == null) return;
    const previous = state.delivered;
    state.delivered = { source: state.source, newest };
    state.lastDelivered = text;
    if (!previous || previous.source === state.source || newest >= previous.newest) return;
    if (previous.newest - newest <= SEQUENCE_SLACK) {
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
    const variant = withoutQuery(url);
    if (state.move && state.move.from !== variant && state.playerVariants.has(variant)) state.move.away = true;
    followLiveSequence(text);
    let out = await playlistFor(shiftSequence(text, state.pageShift), url);
    if (state.source === MAIN_SOURCE && !state.pageLive) out = rebasePage(out);
    const leaving = !!state.move && !state.move.late && !state.move.fresh && state.move.from === variant;
    if (!leaving) followSequence(out);
    state.deliveredVariant = variant;
    if (state.move && state.move.fresh) {
      state.move.fresh = false;
      if (state.move.from === state.deliveredVariant) state.move.held = out;
    }
    return out;
  }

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

  function rebasePage(text) {
    const previous = state.delivered;
    if (!previous || previous.source === MAIN_SOURCE || !state.lastDelivered) return text;
    const extra = pageRebase(text, state.lastDelivered);
    if (!extra) return text;
    state.pageShift += extra;
    if (state.pageSequence) state.pageSequence = { ...state.pageSequence, sequence: state.pageSequence.sequence + extra };
    log('page playlist numbered ' + (extra > 0 ? '+' : '') + extra + ' to continue the last delivery (newest ' + newestNumber(text) + ' -> ' + (newestNumber(text) + extra) + '; offset now ' + (state.pageShift > 0 ? '+' : '') + state.pageShift + ')');
    emit('pageRebased', { shift: extra, total: state.pageShift });
    return shiftSequence(text, extra);
  }

  function holdLast(target, now, why) {
    const held = state.lastBackup;
    if (!held || now - held.at > HOLD_MS || qualityName(held.quality) !== qualityName(target.quality) || otherCodec(held, target)) return null;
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
    if (summary.cls !== state.pageClass) {
      const marker = text.split('\n').find((line) => AD_CLASSES.some((c) => line.includes('CLASS="' + c + '"')));
      const attributes = {};
      if (marker) for (const m of marker.trim().matchAll(/([A-Z0-9-]+)=("[^"]*"|[^,]*)/g)) attributes[m[1]] = m[2].replace(/^"|"$/g, '').slice(0, 90);
      log('page playlist: ' + (state.pageClass || 'first poll') + ' -> ' + summary.cls + (marker ? ' | ' + Object.keys(attributes).sort().join(' ') : ''));
      emit('pageClass', { from: state.pageClass || null, to: summary.cls, ...(marker ? { marker: attributes } : {}) });
      state.pageClass = summary.cls;
    }

    if (state.move && !(state.fakeChainUntil > Date.now())) {
      const pod = summary.cls === 'SSAI' || (summary.cls === 'MARKED_LIVE' && text.includes('CLASS="twitch-stitched-ad"'));
      if (pod) state.move.backAt = 0;
      else if (!state.move.backAt) state.move.backAt = Date.now() + MOVE_BACK_MS;
      else if (Date.now() >= state.move.backAt) moveBack('the pod is over');
    }
    if (summary.cls !== 'SSAI' && !RELEASE && state.fakeChainUntil > Date.now()) {
      const target = variantTarget(url);
      const below = state.fakeMove && qualityName(target.quality) === state.fakeMove.from ? variantBelow(target) : null;
      if (below) {
        const held = movePlayer(below, target, url, Date.now());
        if (held != null) return held;
      }
      for (const type of below ? [] : backupPlayerTypes()) {
        const backup = await fetchBackup(type, target);
        if (!backup.data) {
          createStreamAccess(type);
          continue;
        }
        if (!sameCodec(backup.variant, target)) {
          const own = variantLike(backup.variant);
          const held = own ? movePlayer(own, target, url, Date.now()) : null;
          if (held != null) return held;
          log('fake break on the chain: ' + type + ' has the player\'s ' + (target.quality || '?') + ' only in another codec (' + backup.variant.name + '): not handed over');
          break;
        }
        const source = withoutQuery(backup.variant.url);
        return useBackup(backup, alignSequence(backup.data, backup.variant, text), source);
      }
      log('fake break on the chain: no backup to hand over at this poll, the page playlist as it is');
    }
    if (summary.cls === 'MARKED_LIVE') {
      state.pageSequence = sequenceReference(text) || state.pageSequence;
      const target = variantTarget(url);
      const own = podAnnounced(text) ? moveFor(target) : null;
      if (own) askMove(own, target, url, Date.now(), true).fresh = true;
      const announced = blankAds(text, [], url);
      if (!announced.uris.length) return text;
      const blank = listBlank(announced.uris, announced.uris.length, target);
      log('break announced past the last segment: ' + announced.uris.length + ' prefetch URI(s) removed' + (blank ? ' and answered blank' : ''));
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
    noteAds('page', text);
    emit('adDetected', { adSegments: summary.adSegments, segments: summary.segments });

    if (summary.liveAfterAds > 0 && state.delivered && state.delivered.source === MAIN_SOURCE) {
      if (b) {
        if (!b.tail) {
          log('live segments follow the pod (' + summary.liveAfterAds + ') and the player is on the page playlist: it stays on it, no backup asked');
          emit('pageTail', { liveAfterAds: summary.liveAfterAds });
        }
        b.tail = (b.tail || 0) + 1;
      }
      return servePage(text, url, []);
    }

    const waited = await awaitBackupMasters(FIRST_BACKUP_WAIT_MS);
    if (waited != null) {
      log('no backup master yet: waited ' + waited + ' ms for the tokens in flight, ' + state.backups.size + ' master(s) ready');
      emit('backupsAwaited', { ms: waited, masters: state.backups.size });
    }

    const dump = [];
    const target = variantTarget(url);
    const now = Date.now();
    const types = backupPlayerTypes().filter((type) => (state.contaminatedUntil.get(type) || 0) <= now);
    const rounds = [types.slice(0, 1), types.slice(1)].filter((round) => round.length);
    let behind = null;
    let announced = null;
    let elsewhere = null;
    let recoded = null;
    for (const round of rounds) {
      const backups = await Promise.all(round.map((type) => fetchBackup(type, target)));
      for (const backup of backups) noteBackup(backup, dump, target);
      log('backups: ' + backups.map((x) => x.label + '=' + x.verdict + (x.variant ? '@' + x.variant.name : '') + (x.detail ? '(' + x.detail + ')' : '')).join('  '));
      for (const backup of backups) {
        if (backup.verdict === 'announced' && !announced && backup.variant && qualityName(backup.variant.name) === qualityName(target.quality) && !otherCodec(backup.variant, target)) announced = backup;
        if (!backup.data) continue;
        if (!sameRendition(backup.variant, target)) {
          if (!sameCodec(backup.variant, target)) {
            if (!recoded) {
              recoded = backup;
              log('backup ' + backup.type + ' is clean but only in another codec than the player\'s ' + (target.quality || '?') + ' (its best: ' + backup.variant.name + ', ' + codecFamily(backup.variant.codecs) + ' for ' + codecFamily(target.codecs) + '): not handed over inside this variant');
              emit('backupOtherCodec', { playerType: backup.type, quality: backup.variant.name, player: target.quality || null, codec: codecFamily(backup.variant.codecs), playerCodec: codecFamily(target.codecs) });
            }
            continue;
          }
          if (!elsewhere) {
            elsewhere = backup;
            log('backup ' + backup.type + ' is clean but has nothing like ' + (target.quality || '?') + ' (its best: ' + backup.variant.name + '): kept as the last choice');
            emit('backupOtherRendition', { playerType: backup.type, quality: backup.variant.name, player: target.quality || null });
          }
          continue;
        }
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
      const newest = newestNumber(behind.aligned.text);
      const kept = newest != null && newest < state.delivered.newest ? holdLast(target, now, 'every clean backup lists nothing past ' + state.delivered.newest) : null;
      if (kept != null) return kept;
      return useBackup(behind.backup, behind.aligned, behind.source);
    }
    if (announced) {
      const cleaned = blankAds(announced.dump[0], [], announced.variant.url);
      if (cleaned.uris.length) listBlank(cleaned.uris, cleaned.uris.length, target);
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
    if (elsewhere) {
      log('no clean backup at ' + (target.quality || '?') + ': ' + elsewhere.type + '@' + elsewhere.variant.name + ' in its place');
      return useBackup(elsewhere, alignSequence(elsewhere.data, elsewhere.variant, text), withoutQuery(elsewhere.variant.url));
    }
    if (recoded) {
      const own = variantLike(recoded.variant);
      const waiting = own ? movePlayer(own, target, url, now) : null;
      if (waiting != null) return waiting;
    }
    return servePage(text, url, dump);
  }

  function servePage(text, url, dump) {
    const b = state.break;
    const merged = mergeWithBackups([text, ...dump]);
    if (merged.replaced) emit('segmentsReplaced', { count: merged.replaced });
    if (!merged.remaining.length) {
      if (b) b.merged++;
      log('player <- page playlist with ' + merged.replaced + ' ad segment(s) replaced from the backups');
      return stripAdDateranges(merged.text);
    }
    const target = variantTarget(url);
    if (!state.delivered || !blankFits(target)) {
      if (b) b.passed = (b.passed || 0) + 1;
      log('player <- page playlist as it came, ' + merged.remaining.length + ' ad segment(s) included: ' + (state.delivered ? 'the blank segment is not in the codec of ' + (target.quality || '?') : 'nothing delivered since the master, and a player that has not started cannot play blank segments'));
      emit('adPassedThrough', { count: merged.remaining.length, ...(state.delivered ? { codec: codecFamily(target.codecs) } : {}) });
      return text;
    }
    if (b) b.merged++;
    const blanked = blankAds(merged.text, merged.remaining, url);
    listBlank(blanked.uris, blanked.segments, target);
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

  const responseInit = (response) => {
    const headers = {};
    const type = response.headers.get('Content-Type');
    if (type) headers['Content-Type'] = type;
    return { status: response.status, statusText: response.statusText, headers };
  };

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
      state.move = null;
      state.deliveredVariant = null;
      for (const variant of variants) state.playerVariants.set(withoutQuery(variant.url), variant);
      state.pageSequence = null;
      state.sequenceShifts.clear();
      state.delivered = null;
      state.lastDelivered = null;
      state.pageShift = 0;
      state.pageLive = false;
      state.liveAhead = 0;
      state.pageClass = '';
      prewarmBackups('channel load');
      keepAppAlive();
    } catch (e) {
      log('master handling failed: ' + ((e && e.stack) || e));
    }
    return new Response(text, responseInit(response));
  }

  async function onPbypMaster(input, init, url) {
    const response = await request(input, init);
    if (!response.ok) return response;
    try {
      const text = await response.text();
      for (const variant of parseVariants(text)) state.pbypVariants.add(withoutQuery(variant.url));
      log('picture-by-picture master requested by the page (answered empty): prewarming backups');
      post({ adblock: 'master', info: { channel: channelFromUsher(url), playerType: 'picture-by-picture', flags: tokenFlags(tokenFromUsherUrl(url) || ''), variants: [] } });
      prewarmBackups('picture-by-picture');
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
      log('blocking logic failed, playlist passed through: ' + ((e && e.stack) || e));
      out = text;
    }
    return new Response(out, responseInit(response));
  }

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
      if (url && state.ownMedia.has(url)) return request(typeof input === 'string' ? own(url) : new Request(own(url), input), init);
      if (isUsher(url)) route = isPbypUsher(url) ? onPbypMaster : onChannelMaster;
      else if (isPlayerPlaylist(url)) route = onMediaPlaylist;
    } catch (e) {
      log('fetch hook failed to route, request passed through: ' + ((e && e.stack) || e));
      route = null;
    }
    return route ? route(input, init, url) : request(input, init);
  };

  if (!RELEASE) scope.__adblockTwitchWorker = { detectAds, adsOf, sameRendition, sameCodec, variantLike, movePlayer, readSegments, isCleanBackup, mergeWithBackups, blankAds, stripAdDateranges, newestNumber, sequenceReference, sequenceShift, shiftSequence, pageRebase, liveSequence, liveShift, alignSequence, followLiveSequence, followSequence, onFetch, parseVariants, pickVariant, summarize, awaitBackupMasters, state, prewarmBackups };

  log('worker hook installed');
})(self);
