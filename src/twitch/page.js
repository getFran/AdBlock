// getFran AdBlock: the Twitch part that runs in the page.
// Portions ported from Purple Ads Blocker by Arthur Bolsoni (https://github.com/arthurbolsoni/Purple-adblock,
// Apache License 2.0) and from TwitchAdSolutions (https://github.com/pixeltris/TwitchAdSolutions, MIT License).
// This file was modified by this project: it is not the code of either as distributed.
// The attributions and the license texts are in THIRD_PARTY_NOTICES.md.
const WORKER_CODE = __WORKER_CODE__;
const TAG = '[AdBlock/twitch]';
const ADS_HOST = 'edge.ads.twitch.tv';
const STALL_MS = 6000;
const WATCH_MS = 60000;
const SAMPLE_KEEP = 900;
const AD_UI_RUN = 3;
const SAVE_AFTER_BREAK_MS = 20000;
const SAVE_MIN_GAP_MS = 60000;
const BREAK_PASSED_MS = 100000;
const DUMP_TIMEOUT_MS = 1500;
const BREAK_SAMPLES_BEFORE_MS = 5000;
const BREAK_SAMPLES_AFTER_MS = 30000;
const RECORD_MAX_BYTES = 8000000;
const ERROR_UI_SELECTOR = '[data-a-target="player-overlay-content-gate"]';
const ERROR_UI_RUN = 2;
const STALLED_RUN = 20;
const READY_APPLY_MS = 1000;
const AD_UI_SELECTORS = ['[data-a-target="video-ad-label"]', '[data-a-target="video-ad-countdown"]', '.video-ad-label', '[data-test-selector="ad-banner-default-text"]', '[data-a-target="player-ad-notice"]', '[data-a-target="ad-banner-default-text"]', '.stream-display-ad'];

(function () {
  if (!__RELEASE__ && window.__adblockTwitch) return;
  const state = {
    workers: 0,
    hookedWorkers: 0,
    classes: {},
    masters: [],
    breaks: [],
    breakEnds: [],
    events: [],
    blankUris: [],
    csaiBlocked: {},
    restarts: [],
    samples: [],
    saves: [],
    version: __EXT_VERSION__,
    log: [],
  };
  if (!__RELEASE__) window.__adblockTwitch = state;
  if (!__RELEASE__) Object.defineProperty(state, 'moveQuality', { value: (name, options) => { for (const w of workers) if (playerOf(w.__adblock) && Array.isArray(playerOf(w.__adblock).qualities)) moveQuality(w, { name, ...(options || {}) }); }, enumerable: false });
  if (!__RELEASE__) Object.defineProperty(state, 'restoreQuality', { value: () => { for (const w of workers) restoreQuality(w); }, enumerable: false });
  if (!__RELEASE__) Object.defineProperty(state, 'fakeBreak', { value: (seconds, options) => broadcast({ funcName: 'adblockFakeBreak', value: { seconds, move: !!(options && options.move) } }), enumerable: false });
  const originalFetch = window.fetch;
  const NativeWorker = window.Worker;
  const workers = new Set();

  function log(...args) {
    if (__RELEASE__) return;
    const line = args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
    state.log.push(new Date().toISOString().slice(11, 23) + ' ' + line);
    if (state.log.length > 3000) state.log.splice(0, state.log.length - 3000);
    console.log(TAG, ...args);
  }
  function record(...args) {
    if (__RELEASE__) return;
    state.log.push(new Date().toISOString().slice(11, 23) + ' [worker] ' + args.join(' '));
    if (state.log.length > 3000) state.log.splice(0, state.log.length - 3000);
  }
  function emit(type, data) {
    if (__RELEASE__) return;
    state.events.push({ type, at: Date.now(), ...(data || {}) });
    if (state.events.length > 2000) state.events.splice(0, state.events.length - 2000);
  }

  const urlOf = (input) => (typeof input === 'string' ? input : input instanceof URL ? input.href : input && input.url) || '';
  const hostOf = (input) => {
    try {
      return new URL(urlOf(input), location.href).host;
    } catch {
      return '';
    }
  };
  const isEdgeAds = (input) => hostOf(input) === ADS_HOST;

  function broadcast(message) {
    for (const w of workers) w.sendFromAdblock(message);
  }

  function onCsaiBlocked(url, via) {
    let bp = 'other';
    try {
      bp = new URL(url, location.href).searchParams.get('bp') || 'other';
    } catch {
    }
    state.csaiBlocked[bp] = (state.csaiBlocked[bp] || 0) + 1;
    log('CSAI request answered empty (' + via + ', bp=' + bp + ', total ' + JSON.stringify(state.csaiBlocked) + '): ' + url.slice(0, 100));
    emit('csaiBlocked', { bp, via, url: url.slice(0, 200) });
  }

  window.fetch = function (input, init) {
    try {
      if (isEdgeAds(input)) {
        onCsaiBlocked(urlOf(input), 'fetch');
        return Promise.resolve(new Response('', { status: 200 }));
      }
    } catch {
    }
    return originalFetch.apply(this, arguments);
  };

  (function installXhrHook() {
    const urls = new WeakMap();
    const open = XMLHttpRequest.prototype.open;
    const send = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
      try {
        urls.set(this, String(url));
      } catch {
      }
      return open.call(this, method, url, ...rest);
    };
    XMLHttpRequest.prototype.send = function (body) {
      const url = urls.get(this);
      try {
        if (url && isEdgeAds(url)) {
          const values = { readyState: 4, status: 200, statusText: 'OK', responseText: '', response: '', responseURL: url };
          for (const [name, value] of Object.entries(values)) Object.defineProperty(this, name, { configurable: true, value });
          setTimeout(() => {
            for (const type of ['readystatechange', 'load', 'loadend']) this.dispatchEvent(new Event(type));
          }, 0);
          onCsaiBlocked(url, 'xhr');
          return undefined;
        }
      } catch {
      }
      return send.call(this, body);
    };
  })();

  function readScript(url) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const xhr = new XMLHttpRequest();
        xhr.open('GET', url, false);
        xhr.send();
        if (xhr.status >= 200 && xhr.status < 300 && typeof xhr.responseText === 'string') return xhr.responseText;
      } catch {
      }
    }
    return null;
  }

  function findReactNode(root, constraint) {
    if (root.stateNode && constraint(root.stateNode)) return root.stateNode;
    let node = root.child;
    while (node) {
      const result = findReactNode(node, constraint);
      if (result) return result;
      node = node.sibling;
    }
    return null;
  }
  function findReactRootNode() {
    let reactRootNode = null;
    const rootNode = document.querySelector('#root');
    if (rootNode && rootNode._reactRootContainer && rootNode._reactRootContainer._internalRoot && rootNode._reactRootContainer._internalRoot.current) {
      reactRootNode = rootNode._reactRootContainer._internalRoot.current;
    }
    if (reactRootNode == null && rootNode != null) {
      const containerName = Object.keys(rootNode).find((x) => x.startsWith('__reactContainer') || x.startsWith('__reactFiber'));
      if (containerName != null) reactRootNode = rootNode[containerName];
    }
    return reactRootNode;
  }
  function reloadTwitchPlayer() {
    try {
      const root = findReactRootNode();
      if (!root) return false;
      const playerState = findReactNode(root, (node) => node.setSrc && node.setInitialPlaybackSettings);
      if (!playerState) return false;
      const holder = findReactNode(root, (node) => node.setPlayerActive && node.props && node.props.mediaPlayerInstance);
      const instance = holder && holder.props && holder.props.mediaPlayerInstance;
      const player = (instance && instance.playerInstance) || instance;
      const moved = [...workers].map((w) => w.__adblock && w.__adblock.moved).find(Boolean);
      const current = player && player.core && player.core.state && player.core.state.quality && player.core.state.quality.group;
      const group = moved ? (moved.auto ? null : moved.from && moved.from.group) : current;
      if (group) localStorage.setItem('video-quality', JSON.stringify({ default: group }));
      playerState.setSrc({ isNewMediaPlayerInstance: false, refreshAccessToken: false });
      if (player && player.play) {
        const p = player.play();
        if (p && p.catch) p.catch(() => {});
      }
      return true;
    } catch {
      return false;
    }
  }

  function mainVideo() {
    const videos = [...document.querySelectorAll('video')];
    videos.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight);
    return videos[0] || null;
  }

  let guard = null;
  function guardBreak(worker, info) {
    if (guard) clearInterval(guard.timer);
    const g = { worker, breakAt: info && info.at, createdAt: Date.now(), inBreak: false, endedAt: null, last: null, lastMoved: Date.now(), lastPainted: Date.now(), restarted: false, reloaded: false, timer: null };
    guard = g;
    g.timer = setInterval(() => {
      const v = mainVideo();
      const now = Date.now();
      if (v) {
        const q = v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality() : null;
        const frames = q ? q.totalVideoFrames : null;
        const t = v.currentTime;
        if (g.last === null || t !== g.last.t) g.lastMoved = now;
        if (g.last === null || frames === null || frames !== g.last.frames) g.lastPainted = now;
        g.last = { t, frames };
        const noData = v.readyState === 0 && t === 0 && !(frames > 0);
        const buffering = isBuffering(worker);
        const watching = document.visibilityState === 'visible' && !v.ended && (!v.paused || noData || buffering);
        const why = !watching ? null : now - g.lastMoved >= STALL_MS ? (noData ? 'no data' : buffering ? 'buffering' : 'clock') : now - g.lastPainted >= STALL_MS ? 'picture' : null;
        if (why && !g.restarted) {
          g.restarted = true;
          g.lastMoved = g.lastPainted = now;
          log('video ' + why + ' still for ' + Math.round(STALL_MS / 1000) + ' s (t=' + t.toFixed(1) + ', frames=' + frames + ', readyState=' + v.readyState + '): pause/play');
          state.restarts.push({ at: now, kind: 'pause-play', why, t, frames, breakAt: g.breakAt });
          emit('stallRestart', { kind: 'pause-play', why, t, frames });
          worker.rpc('pause');
          worker.rpc('play');
          worker.rpc('play');
        } else if (why && g.restarted && !g.reloaded) {
          g.reloaded = true;
          g.lastMoved = g.lastPainted = now;
          const ok = reloadTwitchPlayer();
          log('video ' + why + ' still after the pause/play: soft reload of the player ' + (ok ? 'ran' : 'FAILED (player state not found)'));
          state.restarts.push({ at: now, kind: 'reload', why, ok, t, frames, breakAt: g.breakAt });
          emit('stallRestart', { kind: 'reload', why, ok, t, frames });
        }
      }
      if ((g.endedAt !== null && now - g.endedAt > WATCH_MS) || (g.endedAt === null && !g.inBreak && now - g.createdAt > 2 * WATCH_MS)) {
        clearInterval(g.timer);
        if (guard === g) guard = null;
      }
    }, 1000);
  }

  let adUiRun = 0;
  let errorRun = 0;
  let stalledRun = 0;
  let stalledAt = null;
  function sample() {
    try {
      const v = mainVideo();
      const q = v && v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality() : null;
      const adUi = AD_UI_SELECTORS.filter((s) => document.querySelector(s));
      const gate = document.querySelector(ERROR_UI_SELECTOR);
      const errUi = gate && /#\d{3,5}\b/.test(gate.textContent || '') ? gate.textContent.replace(/\s+/g, ' ').trim().slice(0, 160) : '';
      state.samples.push({
        at: Date.now(),
        t: v ? Math.round(v.currentTime * 10) / 10 : null,
        paused: v ? v.paused : null,
        ready: v ? v.readyState : null,
        frames: q ? q.totalVideoFrames : null,
        dropped: q ? q.droppedVideoFrames : null,
        w: v ? v.videoWidth : null,
        buf: v && v.buffered.length ? Math.round((v.buffered.end(v.buffered.length - 1) - v.currentTime) * 10) / 10 : null,
        ranges: v ? v.buffered.length : null,
        rate: v ? v.playbackRate : null,
        err: v && v.error ? v.error.code : 0,
        errUi,
        videos: document.querySelectorAll('video').length,
        vis: document.visibilityState === 'visible',
        adUi,
      });
      if (state.samples.length > SAMPLE_KEEP) state.samples.splice(0, state.samples.length - SAMPLE_KEEP);
      const t = v ? v.currentTime : null;
      if (v && t === stalledAt && document.visibilityState === 'visible' && isBuffering(stateWorker)) {
        stalledRun++;
        if (stalledRun === STALLED_RUN) {
          log('the player has been buffering on the same frame for ' + STALLED_RUN + ' s (t=' + t.toFixed(1) + ', readyState=' + v.readyState + ')');
          emit('playerStalled', { t, ready: v.readyState, seconds: STALLED_RUN });
          save('stalled');
        }
      } else {
        stalledRun = 0;
      }
      stalledAt = t;
      if (errUi || (v && v.error)) {
        errorRun++;
        if (errorRun === ERROR_UI_RUN) {
          const media = v && v.error ? v.error.code + ' ' + String(v.error.message || '').slice(0, 160) : '';
          log('player error on screen: ' + (errUi || media));
          emit('playerErrorShown', { ui: errUi, media });
          save('player-error');
        }
      } else {
        errorRun = 0;
      }
      if (adUi.length) {
        adUiRun++;
        if (adUiRun === AD_UI_RUN) {
          log('Twitch ad UI visible: ' + adUi.join(', '));
          emit('adUi', { selectors: adUi });
          save('ad-ui');
        }
      } else {
        adUiRun = 0;
      }
    } catch {
    }
  }

  function breakFlaws(info) {
    const why = [];
    if (!info) return why;
    if (info.rollType === 'PREROLL') why.push('preroll');
    if (info.held) why.push('held ' + info.held);
    if (info.swapped) why.push('backup ' + info.swapped);
    if (info.merged) why.push('merged ' + info.merged);
    if (info.blanked) why.push('blanked ' + info.blanked);
    if (info.passed) why.push('ad passed ' + info.passed);
    const plain = (q) => String(q || '').replace(/ *[(]source[)] *$/i, '');
    const off = (info.backups || []).filter((x) => plain(x.quality) !== plain(x.player || info.quality)).length;
    if (off) why.push(off + ' off quality');
    if (info.polls < 2 && info.durationMs > 10000) why.push(info.polls + ' poll(s) in ' + Math.round(info.durationMs / 1000) + ' s');
    if (state.restarts.some((r) => r.at >= info.at)) why.push('restart');
    if (state.events.some((e) => e.type === 'sequenceRestart' && e.at >= info.at)) why.push('sequence restart');
    const limit = STALL_MS / 1000;
    const longest = { still: 0, dark: 0 };
    let run = { still: 0, dark: 0 };
    let adUi = 0;
    let err = 0;
    let last = null;
    for (const s of state.samples) {
      if (s.at < info.at || !s.vis) {
        last = null;
        run = { still: 0, dark: 0 };
        continue;
      }
      if (s.adUi.length) adUi++;
      if (s.err || s.errUi) err++;
      const playing = last && !s.paused && !last.paused;
      const still = playing && (s.t === last.t || (s.frames != null && s.frames === last.frames));
      run.dark = s.w === 0 ? run.dark + 1 : 0;
      run.still = still ? run.still + 1 : 0;
      longest.dark = Math.max(longest.dark, run.dark);
      longest.still = Math.max(longest.still, run.still);
      last = s;
    }
    if (adUi) why.push('ad UI ' + adUi + ' s');
    if (err) why.push('media error');
    if (longest.still >= limit) why.push('still ' + longest.still + ' s');
    if (longest.dark >= limit) why.push('no picture ' + longest.dark + ' s');
    return why;
  }

  function breakSamples(info) {
    const from = info.at - BREAK_SAMPLES_BEFORE_MS, to = (info.endedAt || info.at) + BREAK_SAMPLES_AFTER_MS;
    return state.samples.filter((s) => s.at >= from && s.at <= to);
  }

  let lastSave = -Infinity;
  const pendingDumps = new Map();
  function save(reason) {
    const now = Date.now();
    if (reason !== 'manual' && reason !== 'verify' && now - lastSave < SAVE_MIN_GAP_MS) return null;
    lastSave = now;
    const name = 'twitch-' + new Date(now).toISOString().replace(/[:.]/g, '-') + '-' + reason + '.json';
    const finish = (dump) => {
      const record = {
        name,
        reason,
        at: new Date(now).toISOString(),
        url: location.href,
        version: state.version,
        userAgent: navigator.userAgent,
        workers: state.workers,
        hookedWorkers: state.hookedWorkers,
        classes: state.classes,
        masters: state.masters,
        breaks: state.breaks,
        breakEnds: state.breakEnds.map((b) => (b.samples ? b : { ...b, samples: breakSamples(b), samplesPartial: true })),
        events: state.events,
        blankUris: state.blankUris,
        csaiBlocked: state.csaiBlocked,
        restarts: state.restarts,
        samples: state.samples,
        worker: dump || null,
        log: state.log.slice(-1500),
      };
      let json = JSON.stringify(record);
      if (json.length > RECORD_MAX_BYTES && record.breakEnds.length > 1) {
        record.breakEnds = record.breakEnds.map((b, i) => (i < record.breakEnds.length - 1 ? { ...b, playlists: [], playlistsTrimmed: (b.playlists || []).length } : b));
        json = JSON.stringify(record);
      }
      if (json.length > RECORD_MAX_BYTES && record.worker && record.worker.recent) {
        while (json.length > RECORD_MAX_BYTES && record.worker.recent.length > 10) {
          record.worker.recent.shift();
          json = JSON.stringify(record);
        }
      }
      if (json.length > RECORD_MAX_BYTES) {
        record.log = record.log.slice(-300);
        json = JSON.stringify(record);
      }
      window.postMessage({ source: 'adblock-twitch', type: 'save', name, json }, location.origin);
      state.saves.push({ at: now, reason, name, bytes: json.length });
      log('record ' + name + ' sent to Downloads/AdBlock/ (' + reason + ', ' + Math.round(json.length / 1024) + ' KB)');
    };
    const pending = { fallback: null };
    const timer = setTimeout(() => {
      if (pendingDumps.delete(name)) finish(pending.fallback);
    }, DUMP_TIMEOUT_MS);
    pending.finish = (dump) => {
      clearTimeout(timer);
      pendingDumps.delete(name);
      finish(dump);
    };
    pendingDumps.set(name, pending);
    let asked = 0;
    for (const w of workers) {
      if (w.__adblock && w.__adblock.started) {
        w.sendFromAdblock({ funcName: 'adblockDump', name });
        asked++;
      }
    }
    if (!asked) pending.finish(null);
    return name;
  }

  const newPlayer = () => ({ auto: true, chosen: null, qualities: null, quality: null, state: null, readyAt: 0 });
  const playerOf = (a) => (a && a.players.get(a.playerId)) || null;
  const isBuffering = (worker) => {
    const p = playerOf(worker && worker.__adblock);
    return !!p && p.state === 'Buffering';
  };
  const takesAdaptive = (p) => !p || p.state == null || p.state === 'Playing';
  function followPlayer(a, id) {
    if (!a.players.has(id)) a.players.set(id, newPlayer());
    if (a.playerId === id) return;
    a.playerId = id;
    a.moved = null;
    a.pendingMove = null;
  }
  function isMiniLoad(url) {
    try {
      const token = new URL(String(url)).searchParams.get('token');
      if (token) return JSON.parse(token).player_type === 'picture-by-picture';
    } catch {
    }
    return String(url).includes('picture-by-picture');
  }

  let lastPlayerState = null;
  let stateWorker = null;
  function notePlayerMessage(data, worker) {
    try {
      const key = data.arg && data.arg.key;
      const a = worker && worker.__adblock;
      if (a && (key === 'qualities' || key === 'quality' || key === 'state')) {
        const id = data.id == null ? a.playerId : data.id;
        const p = a.players.get(id);
        if (p) p[key] = data.arg.value;
        if (p && key === 'state' && data.arg.value === 'Ready') p.readyAt = Date.now();
        if (p && key === 'state' && id === a.playerId) stateWorker = worker;
        if (p && key === 'qualities' && id === a.playerId && a.pendingMove && Array.isArray(p.qualities) && p.qualities.length) {
          const to = a.pendingMove;
          a.pendingMove = null;
          moveQuality(worker, to);
        }
      }
      if (key === 'state' && data.arg.value !== lastPlayerState) {
        lastPlayerState = data.arg.value;
        emit('playerState', { value: String(data.arg.value).slice(0, 40) });
      } else if (/error/i.test(String(data.type || data.funcName || key || ''))) {
        emit('playerError', { type: String(data.type || data.funcName || key).slice(0, 60), value: JSON.stringify(data.arg || data.value || null).slice(0, 200) });
      }
    } catch {
    }
  }

  function onWorkerMessage(worker, event) {
    const data = event && event.data;
    if (!data || typeof data !== 'object') return;
    if (!data.adblock) {
      notePlayerMessage(data, worker);
      return;
    }
    switch (data.adblock) {
      case 'log':
        record(...(data.args || []));
        break;
      case 'event':
        if (!__RELEASE__ && data.event) {
          state.events.push(data.event);
          if (state.events.length > 2000) state.events.splice(0, state.events.length - 2000);
        }
        break;
      case 'classes':
        if (__RELEASE__) break;
        for (const c of data.classes || []) state.classes[c] = (state.classes[c] || 0) + 1;
        break;
      case 'master':
        if (!__RELEASE__) state.masters.push(data.info);
        if (!__RELEASE__ && data.info && data.info.playerType === 'picture-by-picture') {
          const asked = Date.now();
          setTimeout(() => {
            if (state.breaks.some((b) => b.at >= asked - 15000)) return;
            const since = state.samples.filter((s) => s.at >= asked);
            if (since.filter((s) => !s.paused && s.ready >= 3).length < since.length / 2) return;
            log('a break was announced to the page ' + Math.round((Date.now() - asked) / 1000) + ' s ago and no ad segment reached its playlist');
            emit('breakPassed', { asked });
          }, BREAK_PASSED_MS);
        }
        break;
      case 'break':
        if (!__RELEASE__) state.breaks.push(data.info);
        guardBreak(worker, data.info);
        guard.inBreak = true;
        break;
      case 'break-end':
        if (!__RELEASE__) state.breakEnds.push(data.info);
        if (guard) guard.endedAt = Date.now();
        else guardBreak(worker, data.info);
        if (!__RELEASE__) {
          const info = data.info;
          setTimeout(() => {
            info.samples = breakSamples(info);
          }, Math.max(0, (info.endedAt || Date.now()) + BREAK_SAMPLES_AFTER_MS - Date.now()));
          setTimeout(() => {
            const why = breakFlaws(info);
            const seconds = Math.round(((info && info.durationMs) || 0) / 1000);
            if (!why.length) {
              log('break of ' + seconds + ' s clean: no record');
              return;
            }
            log('break of ' + seconds + ' s not clean (' + why.join(', ') + '): record');
            emit('breakFlaws', { why });
            save('break');
          }, SAVE_AFTER_BREAK_MS);
        }
        break;
      case 'dump': {
        if (__RELEASE__) break;
        const pending = pendingDumps.get(data.name);
        if (!pending) break;
        if (data.dump && data.dump.recent && data.dump.recent.length) pending.finish(data.dump);
        else pending.fallback = pending.fallback || data.dump || null;
        break;
      }
      case 'blank':
        if (__RELEASE__) break;
        for (const uri of data.uris || []) if (!state.blankUris.includes(uri)) state.blankUris.push(uri);
        if (state.blankUris.length > 500) state.blankUris.splice(0, state.blankUris.length - 500);
        break;
      case 'pause':
      case 'play':
        worker.rpc(data.adblock);
        break;
      case 'quality-move':
        if (!guard) guardBreak(worker, { at: Date.now() });
        moveQuality(worker, data.to || {});
        break;
      case 'quality-back':
        restoreQuality(worker);
        if (guard && guard.endedAt === null && !guard.inBreak) guard.endedAt = Date.now();
        break;
    }
  }

  const plainName = (name) => String(name || '').replace(/\s*\(source\)\s*$/i, '').trim();
  function moveQuality(worker, to) {
    const a = worker.__adblock;
    if (!a || !a.started) return;
    const p = playerOf(a);
    const list = p && Array.isArray(p.qualities) ? p.qualities : [];
    const family = (codecs) => String(codecs || '').slice(0, 3).toLowerCase();
    const codecOk = (q) => !to.codecs || !q.codecs || family(q.codecs).replace('hvc', 'hev') === family(to.codecs).replace('hvc', 'hev');
    const wanted = list.find((q) => q && plainName(q.name) === plainName(to.name) && codecOk(q)) || list.find((q) => q && to.resolution && q.width + 'x' + q.height === to.resolution && codecOk(q));
    if (!wanted) {
      const players = [...a.players].map(([id, x]) => id + ':' + (Array.isArray(x.qualities) ? x.qualities.length : 'none'));
      a.pendingMove = to;
      log('the player was to move to ' + to.name + ' for the break: it has no such quality (' + list.map((q) => q && q.name).join(', ') + '); player ' + a.playerId + ' of ' + players.join(' '));
      emit('qualityMoveFailed', { to: to.name, has: list.map((q) => q && q.name), player: a.playerId, players });
      return;
    }
    a.pendingMove = null;
    const from = p.auto ? null : p.chosen || p.quality || null;
    if (!a.moved) a.moved = { auto: p.auto, from };
    a.moved.to = wanted;
    const adaptive = to.adaptive != null ? !!to.adaptive : takesAdaptive(p);
    log('player moved to ' + wanted.name + ' for the break (from ' + (a.moved.auto ? 'auto' : (a.moved.from && a.moved.from.name) || '?') + ')' + (adaptive ? '' : ', at once: it is ' + (p.state || '?')));
    emit('qualityMoved', { to: wanted.name, from: a.moved.auto ? 'auto' : (a.moved.from && a.moved.from.name) || null, adaptive, state: p.state || null });
    worker.rpc('setQuality', [wanted, adaptive]);
  }
  function restoreQuality(worker) {
    const a = worker.__adblock;
    if (a) a.pendingMove = null;
    const moved = a && a.moved;
    if (!moved || !a.started) return;
    a.moved = null;
    const p = playerOf(a);
    const adaptive = takesAdaptive(p);
    log('player sent back to ' + (moved.auto ? 'auto' : (moved.from && moved.from.name) || '?') + ' after the break' + (adaptive || moved.auto ? '' : ', at once: it is ' + ((p && p.state) || '?')));
    emit('qualityRestored', { to: moved.auto ? 'auto' : (moved.from && moved.from.name) || null, adaptive, state: (p && p.state) || null });
    if (moved.auto) worker.rpc('setAutoQualityMode', [true]);
    else if (moved.from) worker.rpc('setQuality', [moved.from, adaptive]);
  }

  class HookedWorker extends NativeWorker {
    constructor(url, options) {
      const script = readScript(String(url));
      if (script === null) {
        super(url, options);
        state.workers++;
        log('worker NOT hooked, script unreadable:', String(url).slice(0, 100));
        return;
      }
      const blob = new Blob([WORKER_CODE, '\n', script], { type: 'text/javascript' });
      super(URL.createObjectURL(blob), options);
      this.__adblock = { started: false, queue: [], playerId: null, players: new Map(), moved: null, pendingMove: null };
      state.workers++;
      state.hookedWorkers++;
      workers.add(this);
      this.addEventListener('message', (event) => onWorkerMessage(this, event));
      log('worker hooked (' + script.length + ' bytes):', String(url).slice(0, 100));
    }

    postMessage(message, ...rest) {
      const a = this.__adblock;
      let again = null;
      try {
        const f = a && message ? message.funcName : null;
        const id = message ? message.id : null;
        if (f === 'create' && id != null) {
          a.players.set(id, newPlayer());
          if (!playerOf(a)) followPlayer(a, id);
        }
        if (f === 'load' && id != null && !isMiniLoad((message.args || [])[0])) {
          const moved = id === a.playerId ? a.moved : null;
          followPlayer(a, id);
          a.moved = null;
          a.pendingMove = null;
          if (moved && moved.auto) setTimeout(() => this.rpc('setAutoQualityMode', [true]), 0);
        }
        if ((f === 'setQuality' || f === 'setAutoQualityMode') && a.players.has(id)) {
          const p = a.players.get(id);
          const args = message.args || [];
          p.auto = f === 'setAutoQualityMode' ? !!args[0] : false;
          p.chosen = f === 'setQuality' ? args[0] || null : p.auto ? null : p.chosen;
          if (id === a.playerId) {
            const applied = Date.now() - p.readyAt < READY_APPLY_MS;
            if (applied && a.moved && a.moved.to) again = { to: a.moved.to, id, set: f === 'setQuality' ? (args[0] && args[0].name) || null : 'auto' };
            else if (!applied) {
              a.moved = null;
              a.pendingMove = null;
            }
          }
        }
        if (f === 'delete' && id != null) {
          a.players.delete(id);
          if (id === a.playerId) {
            a.moved = null;
            a.pendingMove = null;
            a.playerId = a.players.size ? [...a.players.keys()].pop() : null;
          }
        }
      } catch {
      }
      super.postMessage(message, ...rest);
      if (again) {
        log('the page set ' + again.set + ' as the player got ready, a break on: moved to ' + again.to.name + ' again');
        emit('qualityMovedAgain', { to: again.to.name, set: again.set });
        super.postMessage({ funcName: 'setQuality', args: [again.to, false], id: again.id });
      }
      if (a && !a.started) {
        a.started = true;
        for (const m of a.queue) super.postMessage(m);
        a.queue = [];
      }
    }

    sendFromAdblock(message) {
      const a = this.__adblock;
      if (!a) return;
      if (a.started) super.postMessage(message);
      else a.queue.push(message);
    }

    rpc(funcName, args) {
      const a = this.__adblock;
      if (!a || !a.started || a.playerId == null) return;
      super.postMessage({ funcName, args, id: a.playerId });
    }

    terminate() {
      workers.delete(this);
      super.terminate();
    }
  }
  window.Worker = HookedWorker;

  if (!__RELEASE__) {
    state.save = (reason) => save(reason || 'manual');
    setInterval(sample, 1000);
  }

  log('page hook installed');
})();
