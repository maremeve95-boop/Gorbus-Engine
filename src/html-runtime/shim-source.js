// Gorbus HTML Runtime — code that runs INSIDE the sandboxed iframe.
//
// Both sources are kept as raw strings on purpose: they are injected verbatim into the game's document, so no bundler or
// minifier can rewrite them. RULES for editing: no backticks and no dollar-brace sequences inside the sources, and never
// write a closing script tag (the loader embeds this text in an inline <script>).

/** Minimal bootstrap document. It waits for the host to send the game bundle, builds blob: URLs *inside* the sandbox,
 *  and replaces the document with the rewritten game page. */
export const LOADER_SOURCE = String.raw`(function () {
  var PH = '\u2063';
  var GE_RE = new RegExp(PH + 'GEVFS:([^' + PH + ']*)' + PH, 'g');
  function enc(p) { return p.split('/').map(encodeURIComponent).join('/'); }
  function post(m) { try { parent.postMessage(m, '*'); } catch (e) {} }
  function onMessage(e) {
    if (e.source !== parent) return;
    var m = e.data;
    if (!m || m.t !== 'ge-load') return;
    window.removeEventListener('message', onMessage);
    try { start(m); } catch (err) { post({ t: 'boot-error', ge: m.nonce, message: String(err && err.message || err) }); }
  }
  function start(m) {
    var bundle = m.bundle, urls = {};
    var textFiles = [];
    bundle.files.forEach(function (f) {
      if (f.text === undefined) urls[f.path] = URL.createObjectURL(new Blob([f.data], { type: f.mime }));
      else textFiles.push(f);
    });
    var entry = null, waiting = [];
    textFiles.forEach(function (f) {
      if (f.role === 'entry') { entry = f; return; }
      if (f.text.indexOf(PH) < 0) urls[f.path] = URL.createObjectURL(new Blob([f.text], { type: f.mime }));
      else waiting.push(f);
    });
    function refsOf(text) { var out = [], r = new RegExp(GE_RE.source, 'g'), x; while ((x = r.exec(text))) out.push(decodeURIComponent(x[1])); return out; }
    function resolve(text) { return text.replace(GE_RE, function (all, p) { var path = decodeURIComponent(p); return urls[path] || ''; }); }
    for (var round = 0; round < 8 && waiting.length; round++) {
      var next = [];
      waiting.forEach(function (f) {
        var ready = refsOf(f.text).every(function (p) { return urls[p] !== undefined; });
        if (ready) urls[f.path] = URL.createObjectURL(new Blob([resolve(f.text)], { type: f.mime }));
        else next.push(f);
      });
      if (next.length === waiting.length) break;
      waiting = next;
    }
    waiting.forEach(function (f) { urls[f.path] = URL.createObjectURL(new Blob([resolve(f.text)], { type: f.mime })); });

    function mapValue(v) {
      if (typeof v !== 'string' || v.indexOf('vfs:') !== 0) return v;
      var path = decodeURIComponent(v.slice(4));
      return urls[path] || v;
    }
    var map = { imports: {}, scopes: {} };
    bundle.files.forEach(function (f) { if (/\.(m?js|cjs)$/i.test(f.path) && urls[f.path]) map.imports['vfs:' + enc(f.path)] = urls[f.path]; });
    Object.keys(bundle.importMap.imports || {}).forEach(function (k) { map.imports[k] = mapValue(bundle.importMap.imports[k]); });
    Object.keys(bundle.importMap.scopes || {}).forEach(function (s) {
      map.scopes[s] = {};
      Object.keys(bundle.importMap.scopes[s]).forEach(function (k) { map.scopes[s][k] = mapValue(bundle.importMap.scopes[s][k]); });
    });
    var importMapTag = '<script type="importmap">' + JSON.stringify(map).replace(/</g, '\\u003c') + '<' + '/script>';

    var boot = m.boot; boot.urls = urls; boot.nonce = m.nonce;
    window.__GE_BOOT__ = boot;
    var html = entry.text.replace(PH + 'GEIMPORTMAP' + PH, importMapTag);
    html = resolve(html);
    document.open();
    document.write(html);
    document.close();
  }
  window.addEventListener('message', onMessage);
  post({ t: 'ge-boot-ready' });
})();`;

/** Compatibility layer injected at the very top of the game's <head>. */
export const SHIM_SOURCE = String.raw`(function (boot) {
  'use strict';
  if (window.__GE_SHIM__) return;
  window.__GE_SHIM__ = true;
  try { delete window.__GE_BOOT__; } catch (e) { window.__GE_BOOT__ = undefined; }
  var W = window, doc = document;
  var VBASE = boot.vbase, NONCE = boot.nonce, CFG = boot.config || {}, URLS = boot.urls;
  var ENTRY_DIR = boot.entryDir ? boot.entryDir + '/' : '';
  var nativeSetTimeout = W.setTimeout, nativeSetInterval = W.setInterval, nativeClearTimeout = W.clearTimeout, nativeClearInterval = W.clearInterval;
  var nativeRAF = W.requestAnimationFrame ? W.requestAnimationFrame.bind(W) : function (cb) { return nativeSetTimeout(function () { cb(performance.now()); }, 16); };
  var nativeCAF = W.cancelAnimationFrame ? W.cancelAnimationFrame.bind(W) : nativeClearTimeout;
  var nativePerfNow = performance.now.bind(performance), nativeDateNow = Date.now;
  var post = function (msg) { msg.ge = NONCE; try { parent.postMessage(msg, '*'); } catch (e) {} };
  var enc = function (p) { return p.split('/').map(encodeURIComponent).join('/'); };

  // ---- Virtual URL resolution -------------------------------------------------------------------------------------
  var PARENT_URL = null;
  try { PARENT_URL = new URL(doc.baseURI); } catch (e) {}
  var PARENT_DIR = PARENT_URL ? PARENT_URL.pathname.slice(0, PARENT_URL.pathname.lastIndexOf('/') + 1) : '/';
  var VIRTUAL_DIR_URL = VBASE + '/' + enc(ENTRY_DIR);
  var missingSeen = {};
  function toPath(raw) {
    var url;
    try { url = new URL(String(raw), VIRTUAL_DIR_URL); } catch (e) { return null; }
    if (url.origin === VBASE) return decodeURIComponent(url.pathname.slice(1));
    if (PARENT_URL && url.origin === PARENT_URL.origin) {
      var p = url.pathname, rel = p.indexOf(PARENT_DIR) === 0 ? p.slice(PARENT_DIR.length) : p.slice(1);
      try { rel = decodeURIComponent(rel); } catch (e) {}
      var joined = (ENTRY_DIR + rel).split('/'), out = [];
      for (var i = 0; i < joined.length; i++) { if (joined[i] === '..') out.pop(); else if (joined[i] && joined[i] !== '.') out.push(joined[i]); }
      return out.join('/');
    }
    return null;
  }
  function virtualHref(path) { return VBASE + '/' + enc(path); }
  function mapUrl(raw) {
    if (raw instanceof URL) raw = raw.href;
    if (typeof raw !== 'string' || !raw) return raw;
    if (/^(data|blob|about|javascript|mailto|tel):/i.test(raw) || raw.charAt(0) === '#') return raw;
    var path = toPath(raw);
    if (path === null) return raw;
    var hash = '';
    try { hash = new URL(raw, VIRTUAL_DIR_URL).hash; } catch (e) {}
    if (URLS[path]) return URLS[path] + hash;
    if (!missingSeen[path]) { missingSeen[path] = 1; post({ t: 'missing', path: path }); }
    return VBASE + '/__ge_missing__/' + enc(path);
  }
  function isMissingUrl(u) { return typeof u === 'string' && u.indexOf(VBASE + '/__ge_missing__/') === 0; }
  function mapSrcset(value) {
    return String(value).split(',').map(function (part) {
      var t = part.trim(); if (!t) return part;
      var bits = t.split(/\s+/); bits[0] = mapUrl(bits[0]); return bits.join(' ');
    }).join(', ');
  }
  function mapCssText(text) {
    if (typeof text !== 'string' || text.indexOf('url(') < 0) return text;
    return text.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s][^)]*?))\s*\)/gi, function (m, a, b, c) {
      var ref = a !== undefined ? a : b !== undefined ? b : c;
      var mapped = mapUrl(ref);
      return mapped === ref ? m : 'url("' + mapped + '")';
    });
  }
  try {
    var baseDesc = Object.getOwnPropertyDescriptor(Node.prototype, 'baseURI');
    if (baseDesc && baseDesc.get) Object.defineProperty(Node.prototype, 'baseURI', { configurable: true, enumerable: baseDesc.enumerable, get: function () { return VIRTUAL_DIR_URL; } });
  } catch (e) {}
  W.__GE_IMPORT__ = function (from, spec, opts) {
    var s = String(spec);
    if (s.indexOf('./') === 0 || s.indexOf('../') === 0 || s.charAt(0) === '/') {
      var dir = from.indexOf('/') >= 0 ? from.slice(0, from.lastIndexOf('/') + 1) : '';
      var url = new URL(s, VBASE + '/' + enc(dir));
      s = 'vfs:' + enc(decodeURIComponent(url.pathname.slice(1)));
    }
    return opts === undefined ? import(s) : import(s, opts);
  };

  // ---- Network-like APIs --------------------------------------------------------------------------------------------
  var nativeFetch = W.fetch ? W.fetch.bind(W) : null;
  if (nativeFetch) {
    W.fetch = function (input, init) {
      try {
        var raw = (typeof Request !== 'undefined' && input instanceof Request) ? input.url : input;
        var mapped = mapUrl(raw);
        if (typeof mapped === 'string' && mapped !== raw) {
          if (isMissingUrl(mapped)) return Promise.resolve(new Response('Not found', { status: 404, statusText: 'Not Found' }));
          input = (typeof Request !== 'undefined' && input instanceof Request) ? new Request(mapped, input) : mapped;
        }
      } catch (e) {}
      return nativeFetch(input, init);
    };
  }
  var nativeOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    var args = Array.prototype.slice.call(arguments);
    args[1] = mapUrl(url);
    return nativeOpen.apply(this, args);
  };
  var NativeWorker = W.Worker;
  if (NativeWorker) {
    var workerPrelude = function (dir) { return 'var __GE_URLS__=' + JSON.stringify(URLS) + ',__GE_VB__=' + JSON.stringify(VBASE) + ',__GE_DIR__=' + JSON.stringify(dir) + ';' + WorkerBody; };
    var WorkerBody =
      '(function(){function enc(p){return p.split("/").map(encodeURIComponent).join("/")}' +
      'function map(u){try{u=String(u);if(/^(data|blob):/i.test(u))return u;var x=new URL(u,__GE_VB__+"/"+enc(__GE_DIR__));if(x.origin!==__GE_VB__)return u;var p=decodeURIComponent(x.pathname.slice(1));return __GE_URLS__[p]||u}catch(e){return u}}' +
      'var oi=self.importScripts;if(oi)self.importScripts=function(){return oi.apply(self,Array.prototype.map.call(arguments,map))};' +
      'if(self.fetch){var of=self.fetch.bind(self);self.fetch=function(i,n){return of(typeof i==="string"?map(i):i,n)}}' +
      'if(self.XMLHttpRequest){var oo=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(m,u){var a=Array.prototype.slice.call(arguments);a[1]=map(u);return oo.apply(this,a)}}})();';
    var WorkerProxy = function Worker(url, options) {
      var mapped = mapUrl(url);
      if (options && options.type === 'module') return new NativeWorker(mapped, options);
      if (typeof mapped === 'string' && /^blob:/i.test(mapped) && toPath(url) !== null) {
        var wpath = toPath(url), wdir = wpath.indexOf('/') >= 0 ? wpath.slice(0, wpath.lastIndexOf('/') + 1) : '';
        var wrapper = URL.createObjectURL(new Blob([workerPrelude(wdir) + 'importScripts(' + JSON.stringify(mapped) + ');'], { type: 'text/javascript' }));
        return new NativeWorker(wrapper, options);
      }
      return new NativeWorker(mapped, options);
    };
    WorkerProxy.prototype = NativeWorker.prototype;
    W.Worker = WorkerProxy;
  }
  var NativeAudio = W.Audio;
  if (NativeAudio) {
    var AudioProxy = function Audio(src) { var a = new NativeAudio(); if (src !== undefined) a.src = src; return a; };
    AudioProxy.prototype = NativeAudio.prototype;
    W.Audio = AudioProxy;
  }

  // ---- Element URL properties --------------------------------------------------------------------------------------
  var originalValues = new WeakMap();
  function patchProp(ctorName, prop, srcset) {
    var C = W[ctorName]; if (!C) return;
    var d = Object.getOwnPropertyDescriptor(C.prototype, prop); if (!d || !d.set) return;
    Object.defineProperty(C.prototype, prop, {
      configurable: true, enumerable: d.enumerable,
      get: function () { var s = originalValues.get(this); return s && s[prop] !== undefined ? s[prop] : d.get.call(this); },
      set: function (v) {
        var str = String(v), mapped = srcset ? mapSrcset(str) : mapUrl(str);
        var s = originalValues.get(this) || {};
        if (mapped !== str) { try { s[prop] = new URL(str, VIRTUAL_DIR_URL).href; } catch (e) { delete s[prop]; } originalValues.set(this, s); }
        else if (s[prop] !== undefined) { delete s[prop]; }
        d.set.call(this, mapped);
      }
    });
  }
  [['HTMLImageElement', 'src'], ['HTMLScriptElement', 'src'], ['HTMLLinkElement', 'href'], ['HTMLMediaElement', 'src'], ['HTMLSourceElement', 'src'],
   ['HTMLTrackElement', 'src'], ['HTMLIFrameElement', 'src'], ['HTMLEmbedElement', 'src'], ['HTMLObjectElement', 'data'], ['HTMLInputElement', 'src'],
   ['HTMLVideoElement', 'poster']].forEach(function (p) { patchProp(p[0], p[1], false); });
  patchProp('HTMLImageElement', 'srcset', true); patchProp('HTMLSourceElement', 'srcset', true);
  var ATTRS_BY_TAG = { IMG: ['src', 'srcset'], SCRIPT: ['src'], LINK: ['href'], AUDIO: ['src'], VIDEO: ['src', 'poster'], SOURCE: ['src', 'srcset'], TRACK: ['src'], IFRAME: ['src'], EMBED: ['src'], OBJECT: ['data'], INPUT: ['src'], IMAGE: ['href', 'xlink:href'], USE: ['href', 'xlink:href'] };
  var nativeSetAttribute = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (name, value) {
    var n = String(name).toLowerCase(), list = ATTRS_BY_TAG[String(this.tagName).toUpperCase()];
    if (typeof value === 'string') {
      if (list && list.indexOf(n) >= 0) value = n === 'srcset' ? mapSrcset(value) : mapUrl(value);
      else if (n === 'style') value = mapCssText(value);
    }
    return nativeSetAttribute.call(this, name, value);
  };
  var nativeSetAttributeNS = Element.prototype.setAttributeNS;
  Element.prototype.setAttributeNS = function (ns, name, value) {
    var local = String(name).split(':').pop().toLowerCase();
    if (typeof value === 'string' && local === 'href' && ATTRS_BY_TAG[String(this.tagName).toUpperCase()]) value = mapUrl(value);
    return nativeSetAttributeNS.call(this, ns, name, value);
  };
  try {
    var styleProto = W.CSSStyleDeclaration.prototype;
    var nativeSetProperty = styleProto.setProperty;
    styleProto.setProperty = function (name, value, priority) { return nativeSetProperty.call(this, name, typeof value === 'string' ? mapCssText(value) : value, priority); };
    ['background', 'backgroundImage', 'borderImage', 'borderImageSource', 'listStyle', 'listStyleImage', 'maskImage', 'webkitMaskImage', 'cursor', 'content', 'cssText'].forEach(function (prop) {
      var d = Object.getOwnPropertyDescriptor(styleProto, prop); if (!d || !d.set) return;
      Object.defineProperty(styleProto, prop, { configurable: true, enumerable: d.enumerable, get: d.get, set: function (v) { d.set.call(this, typeof v === 'string' ? mapCssText(v) : v); } });
    });
    var nativeInsertRule = W.CSSStyleSheet.prototype.insertRule;
    W.CSSStyleSheet.prototype.insertRule = function (rule, index) { return nativeInsertRule.call(this, mapCssText(rule), index); };
  } catch (e) {}
  try {
    new MutationObserver(function (records) {
      records.forEach(function (r) {
        var el = r.target.nodeType === 1 ? r.target : r.target.parentElement;
        if (el && el.tagName === 'STYLE' && el.textContent.indexOf('url(') >= 0) { var t = el.textContent, m = mapCssText(t); if (m !== t) el.textContent = m; }
        r.addedNodes && r.addedNodes.forEach(function (n) { if (n.tagName === 'STYLE' && n.textContent.indexOf('url(') >= 0) { var t2 = n.textContent, m2 = mapCssText(t2); if (m2 !== t2) n.textContent = m2; } });
      });
    }).observe(doc, { childList: true, subtree: true, characterData: true });
  } catch (e) {}

  // ---- Persistent storage (localStorage / sessionStorage / cookies) ------------------------------------------------
  var QUOTA = 5 * 1024 * 1024;
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function makeStorage(area, initial) {
    var data = Object.create(null), size = 0;
    Object.keys(initial || {}).forEach(function (k) { data[k] = String(initial[k]); size += k.length + data[k].length; });
    var api = {
      getItem: function (k) { k = String(k); return has(data, k) ? data[k] : null; },
      setItem: function (k, v) {
        k = String(k); v = String(v);
        var delta = k.length + v.length - (has(data, k) ? k.length + data[k].length : 0);
        if (size + delta > QUOTA) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
        data[k] = v; size += delta; post({ t: 'storage', area: area, op: 'set', key: k, value: v });
      },
      removeItem: function (k) { k = String(k); if (has(data, k)) { size -= k.length + data[k].length; delete data[k]; post({ t: 'storage', area: area, op: 'remove', key: k }); } },
      clear: function () { data = Object.create(null); size = 0; post({ t: 'storage', area: area, op: 'clear' }); },
      key: function (i) { var keys = Object.keys(data); return i >= 0 && i < keys.length ? keys[i] : null; }
    };
    Object.defineProperty(api, 'length', { get: function () { return Object.keys(data).length; } });
    return new Proxy(api, {
      get: function (t, p) { if (p in t) return typeof t[p] === 'function' ? t[p].bind(t) : t[p]; if (p === Symbol.toStringTag) return 'Storage'; return typeof p === 'string' && has(data, p) ? data[p] : undefined; },
      set: function (t, p, v) { if (typeof p === 'string') { t.setItem(p, v); return true; } return false; },
      deleteProperty: function (t, p) { if (typeof p === 'string') t.removeItem(p); return true; },
      has: function (t, p) { return p in t || (typeof p === 'string' && has(data, p)); },
      ownKeys: function () { return Object.keys(data); },
      getOwnPropertyDescriptor: function (t, p) { return typeof p === 'string' && has(data, p) ? { value: data[p], writable: true, enumerable: true, configurable: true } : undefined; }
    });
  }
  var localShim = makeStorage('local', (boot.storage || {}).local), sessionShim = makeStorage('session', {});
  try { Object.defineProperty(W, 'localStorage', { configurable: true, enumerable: true, get: function () { return localShim; } }); } catch (e) {}
  try { Object.defineProperty(W, 'sessionStorage', { configurable: true, enumerable: true, get: function () { return sessionShim; } }); } catch (e) {}
  var cookies = Object.create(null);
  try {
    Object.defineProperty(Document.prototype, 'cookie', { configurable: true, enumerable: true,
      get: function () { return Object.keys(cookies).map(function (k) { return k + '=' + cookies[k]; }).join('; '); },
      set: function (line) {
        var parts = String(line).split(';'), kv = parts[0].split('='), name = kv.shift().trim(), value = kv.join('=');
        if (!name) return;
        var dead = parts.slice(1).some(function (a) { var s = a.trim().toLowerCase(); return s === 'max-age=0' || (s.indexOf('max-age=-') === 0) || (s.indexOf('expires=') === 0 && Date.parse(s.slice(8)) < nativeDateNow()); });
        if (dead) delete cookies[name]; else cookies[name] = value;
      } });
  } catch (e) {}

  // ---- Pause / time / frame accounting -----------------------------------------------------------------------------
  var paused = false, pausedPerf = 0, pausedWall = 0, offset = 0, offsetWall = 0, frames = 0;
  performance.now = function () { return (paused ? pausedPerf : nativePerfNow()) - offset; };
  Date.now = function () { return (paused ? pausedWall : nativeDateNow()) - offsetWall; };
  var rafId = 1, rafLive = {}, rafPending = [];
  function rafRun(id, cb) {
    var run = function (ts) {
      if (paused) { rafPending.push({ id: id, cb: cb }); delete rafLive[id]; return; }
      delete rafLive[id]; frames++;
      cb(ts - offset);
    };
    rafLive[id] = nativeRAF(run);
  }
  W.requestAnimationFrame = function (cb) { var id = rafId++; rafRun(id, cb); return id; };
  W.cancelAnimationFrame = function (id) {
    if (rafLive[id] !== undefined) { nativeCAF(rafLive[id]); delete rafLive[id]; }
    rafPending = rafPending.filter(function (p) { return p.id !== id; });
  };
  var deferred = [];
  W.setTimeout = function (fn, ms) {
    if (typeof fn !== 'function') return nativeSetTimeout.apply(W, arguments);
    var args = Array.prototype.slice.call(arguments, 2), entry = { fn: fn, args: args, dead: false };
    entry.id = nativeSetTimeout(function () { if (paused) deferred.push(entry); else fn.apply(W, args); }, ms);
    return entry.id;
  };
  W.clearTimeout = function (id) { deferred = deferred.filter(function (e) { if (e.id === id) { e.dead = true; return false; } return true; }); return nativeClearTimeout(id); };
  W.setInterval = function (fn, ms) {
    if (typeof fn !== 'function') return nativeSetInterval.apply(W, arguments);
    var args = Array.prototype.slice.call(arguments, 2);
    return nativeSetInterval(function () { if (!paused) fn.apply(W, args); }, ms);
  };
  W.clearInterval = nativeClearInterval;

  // ---- Audio: master volume, pause and autoplay unlock -------------------------------------------------------------
  var master = { volume: 1, muted: false }, ctxs = [], masterGains = [], mediaSet = [], pausedCtx = [], pausedMedia = [];
  function effective() { return master.muted ? 0 : master.volume; }
  ['AudioContext', 'webkitAudioContext'].forEach(function (name) {
    var N = W[name]; if (!N || typeof Proxy === 'undefined') return;
    W[name] = new Proxy(N, { construct: function (t, args, nt) { var c = Reflect.construct(t, args, nt); ctxs.push(c); return c; } });
  });
  var BaseCtx = W.BaseAudioContext || W.AudioContext;
  try {
    var destDesc = BaseCtx && Object.getOwnPropertyDescriptor(BaseCtx.prototype, 'destination');
    if (destDesc && destDesc.get) {
      var gains = new WeakMap();
      Object.defineProperty(BaseCtx.prototype, 'destination', { configurable: true, enumerable: true, get: function () {
        var real = destDesc.get.call(this);
        if (typeof OfflineAudioContext !== 'undefined' && this instanceof OfflineAudioContext) return real;
        var g = gains.get(this);
        if (!g) {
          g = this.createGain(); g.gain.value = effective();
          try { g.connect(real); } catch (e) {}
          try { Object.defineProperty(g, 'maxChannelCount', { value: real.maxChannelCount }); } catch (e) {}
          gains.set(this, g); masterGains.push(g);
          if (ctxs.indexOf(this) < 0) ctxs.push(this);
        }
        return g;
      } });
    }
  } catch (e) {}
  var volDesc = W.HTMLMediaElement && Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'volume'), userVolume = new WeakMap();
  function applyMedia(el) { if (volDesc) volDesc.set.call(el, Math.max(0, Math.min(1, (userVolume.has(el) ? userVolume.get(el) : 1) * effective()))); }
  function trackMedia(el) { if (mediaSet.indexOf(el) < 0) { if (mediaSet.length > 300) mediaSet.shift(); mediaSet.push(el); } applyMedia(el); }
  if (volDesc && volDesc.set) {
    Object.defineProperty(HTMLMediaElement.prototype, 'volume', { configurable: true, enumerable: volDesc.enumerable,
      get: function () { return userVolume.has(this) ? userVolume.get(this) : volDesc.get.call(this); },
      set: function (v) { userVolume.set(this, Number(v)); trackMedia(this); } });
    var nativePlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { trackMedia(this); return nativePlay.apply(this, arguments); };
  }
  doc.addEventListener('play', function (e) { if (e.target && e.target.tagName && /^(AUDIO|VIDEO)$/.test(e.target.tagName)) trackMedia(e.target); }, true);
  function applyMaster() { masterGains.forEach(function (g) { try { g.gain.value = effective(); } catch (e) {} }); mediaSet.forEach(applyMedia); }
  ['pointerdown', 'keydown', 'touchend', 'click'].forEach(function (type) {
    W.addEventListener(type, function () { if (paused) return; ctxs.forEach(function (c) { if (c.state === 'suspended') { try { c.resume(); } catch (e) {} } }); }, true);
  });

  function setPaused(value) {
    if (value === paused) return;
    if (value) {
      pausedPerf = nativePerfNow(); pausedWall = nativeDateNow(); paused = true;
      pausedCtx = ctxs.filter(function (c) { return c.state === 'running'; }); pausedCtx.forEach(function (c) { try { c.suspend(); } catch (e) {} });
      pausedMedia = mediaSet.filter(function (m) { return !m.paused; }); pausedMedia.forEach(function (m) { try { m.pause(); } catch (e) {} });
    } else {
      offset += nativePerfNow() - pausedPerf; offsetWall += nativeDateNow() - pausedWall; paused = false;
      var queued = rafPending; rafPending = []; queued.forEach(function (p) { rafRun(p.id, p.cb); });
      var late = deferred; deferred = []; late.forEach(function (e) { if (!e.dead) e.fn.apply(W, e.args); });
      pausedCtx.forEach(function (c) { try { c.resume(); } catch (e) {} }); pausedCtx = [];
      pausedMedia.forEach(function (m) { try { m.play(); } catch (e) {} }); pausedMedia = [];
    }
    post({ t: 'paused', value: paused });
  }

  // ---- Console / error forwarding ---------------------------------------------------------------------------------
  var sent = 0, windowStart = nativePerfNow();
  function fmt(v) {
    if (typeof v === 'string') return v;
    if (v instanceof Error) return (v.stack || (v.name + ': ' + v.message));
    try {
      var seen = [];
      var s = JSON.stringify(v, function (k, x) { if (typeof x === 'object' && x !== null) { if (seen.indexOf(x) >= 0) return '[Circular]'; seen.push(x); } if (typeof x === 'function') return '[Function]'; if (typeof x === 'bigint') return String(x) + 'n'; return x; });
      return s === undefined ? String(v) : s;
    } catch (e) { return String(v); }
  }
  ['log', 'info', 'warn', 'error', 'debug'].forEach(function (level) {
    var original = console[level] ? console[level].bind(console) : function () {};
    console[level] = function () {
      try { original.apply(console, arguments); } catch (e) {}
      var now = nativePerfNow();
      if (now - windowStart > 1000) { windowStart = now; sent = 0; }
      if (++sent > 120) return;
      var text = Array.prototype.map.call(arguments, fmt).join(' ');
      post({ t: 'console', level: level, text: text.length > 1500 ? text.slice(0, 1500) + '…' : text });
    };
  });
  W.addEventListener('error', function (e) {
    var t = e.target;
    if (t && t !== W && t.tagName) {
      var src = t.currentSrc || t.src || t.href || '';
      var path = toPath(src);
      post({ t: 'console', level: 'error', text: 'No se pudo cargar el recurso <' + String(t.tagName).toLowerCase() + '>: ' + (path !== null ? path : src) });
      return;
    }
    post({ t: 'error', message: String(e.message || 'Error de script'), source: e.filename ? (toPath(e.filename) || String(e.filename).slice(0, 60)) : '', line: e.lineno || 0, column: e.colno || 0, stack: e.error && e.error.stack ? String(e.error.stack).slice(0, 1200) : '' });
  }, true);
  W.addEventListener('unhandledrejection', function (e) { post({ t: 'error', message: 'Promesa rechazada: ' + fmt(e.reason), source: '', line: 0, column: 0, stack: '' }); });

  // ---- Input synthesis (touch overlay / virtual gamepad) ---------------------------------------------------------
  function keyCodeFor(code, key) {
    var table = { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Space: 32, Enter: 13, Escape: 27, ShiftLeft: 16, ShiftRight: 16, ControlLeft: 17, ControlRight: 17, AltLeft: 18, AltRight: 18, Tab: 9, Backspace: 8 };
    if (table[code]) return table[code];
    var m = /^Key([A-Z])$/.exec(code || ''); if (m) return m[1].charCodeAt(0);
    m = /^Digit([0-9])$/.exec(code || ''); if (m) return 48 + Number(m[1]);
    return key && key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0;
  }
  function dispatchKey(type, key, code) {
    var kc = keyCodeFor(code, key), ev = new KeyboardEvent(type, { key: key, code: code, bubbles: true, cancelable: true, composed: true });
    try { Object.defineProperty(ev, 'keyCode', { get: function () { return kc; } }); Object.defineProperty(ev, 'which', { get: function () { return kc; } }); } catch (e) {}
    var a = doc.activeElement, target = a && a !== doc.body && a !== doc.documentElement ? a : (doc.body || doc.documentElement);
    target.dispatchEvent(ev);
  }
  var vpad = null, padIndex = 0;
  var nativeGetGamepads = navigator.getGamepads ? navigator.getGamepads.bind(navigator) : function () { return []; };
  navigator.getGamepads = function () {
    var list = Array.prototype.slice.call(nativeGetGamepads() || []);
    if (vpad) {
      var slot = -1; for (var i = 0; i < Math.max(list.length, 4); i++) if (!list[i]) { slot = i; break; }
      if (slot < 0) slot = list.length;
      padIndex = slot; vpad.index = slot; vpad.timestamp = nativePerfNow(); list[slot] = vpad;
    }
    return list;
  };
  function setVirtualPad(state) {
    if (!state || !state.enabled) { if (vpad) { var gone = vpad; vpad = null; var d = new Event('gamepaddisconnected'); try { Object.defineProperty(d, 'gamepad', { value: gone }); } catch (e) {} W.dispatchEvent(d); } return; }
    var buttons = []; for (var b = 0; b < 17; b++) { var on = !!(state.buttons && state.buttons[b]); buttons.push({ pressed: on, touched: on, value: on ? 1 : 0 }); }
    var created = !vpad;
    vpad = { id: 'Gorbus Virtual Gamepad (STANDARD GAMEPAD)', index: padIndex, connected: true, mapping: 'standard', timestamp: nativePerfNow(), axes: (state.axes || [0, 0, 0, 0]).slice(0, 4), buttons: buttons, vibrationActuator: null };
    if (created) { var ev = new Event('gamepadconnected'); try { Object.defineProperty(ev, 'gamepad', { value: vpad }); } catch (e) {} W.dispatchEvent(ev); }
  }

  // ---- Screenshots -------------------------------------------------------------------------------------------------
  function capture(id, maxWidth, cb) {
    var done = cb || function (r) { r.t = 'capture'; r.id = id; post(r); };
    var canvases = Array.prototype.slice.call(doc.querySelectorAll('canvas')).filter(function (c) { return c.width > 1 && c.height > 1; });
    if (!canvases.length) { done({ error: 'El juego no tiene ningún canvas visible.' }); return; }
    canvases.sort(function (a, b) { return b.width * b.height - a.width * a.height; });
    var canvas = canvases[0];
    nativeRAF(function () {
      try {
        var scale = Math.min(1, (maxWidth || 640) / canvas.width), out = doc.createElement('canvas');
        out.width = Math.max(1, Math.round(canvas.width * scale)); out.height = Math.max(1, Math.round(canvas.height * scale));
        var ctx = out.getContext('2d'); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, out.width, out.height); ctx.drawImage(canvas, 0, 0, out.width, out.height);
        done({ dataUrl: out.toDataURL('image/jpeg', 0.82), width: canvas.width, height: canvas.height });
      } catch (err) { done({ error: String(err && err.message || err) }); }
    });
  }

  // ---- Navigation between HTML pages of the package ----------------------------------------------------------------
  // Link clicks and form submits are redirected through the host. location.href/assign/reload are [LegacyUnforgeable] and
  // cannot be hooked; the host detects those unexpected navigations and restores the game (see HtmlGameHost).
  function routeNavigation(rawHref, event) {
    if (!rawHref || rawHref.charAt(0) === '#' || /^(javascript|mailto|tel|blob|data):/i.test(rawHref)) return false;
    var path = toPath(rawHref);
    if (path !== null && URLS[path] && /\.html?$/i.test(path)) { event.preventDefault(); post({ t: 'nav', kind: 'page', path: path }); return true; }
    event.preventDefault();
    if (path === null) post({ t: 'nav', kind: 'external', url: String(rawHref) }); else post({ t: 'nav', kind: 'missing', path: path });
    return true;
  }
  doc.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0) return;
    var a = e.target && e.target.closest ? e.target.closest('a[href], area[href]') : null;
    if (!a || a.hasAttribute('download')) return;
    var tgt = (a.getAttribute('target') || '').toLowerCase();
    if (tgt && tgt !== '_self') { e.preventDefault(); post({ t: 'nav', kind: 'external', url: a.getAttribute('href') }); return; }
    routeNavigation(a.getAttribute('href'), e);
  }, false);
  doc.addEventListener('submit', function (e) {
    if (e.defaultPrevented) return;
    var form = e.target; if (!form || !form.getAttribute) return;
    routeNavigation(form.getAttribute('action') || (ENTRY_DIR + 'index.html'), e);
  }, false);
  W.open = function (url) { post({ t: 'nav', kind: 'external', url: String(url || '') }); return null; };

  // ---- Gorbus API for game code ------------------------------------------------------------------------------------
  var handlers = {};
  var api = {
    engine: 'Gorbus Engine', version: boot.version || '', runtime: 'html',
    log: function () { console.log.apply(console, arguments); },
    emit: function (name, data) { post({ t: 'emit', name: String(name), data: data === undefined ? null : JSON.parse(JSON.stringify(data)) }); },
    on: function (name, fn) { (handlers[name] = handlers[name] || []).push(fn); },
    off: function (name, fn) { handlers[name] = (handlers[name] || []).filter(function (f) { return f !== fn; }); },
    save: function (key, value) { localShim.setItem('__gorbus:' + key, JSON.stringify(value)); },
    load: function (key, fallback) { var raw = localShim.getItem('__gorbus:' + key); if (raw === null) return fallback; try { return JSON.parse(raw); } catch (e) { return fallback; } },
    screenshot: function (maxWidth) { return new Promise(function (resolve, reject) { capture('self', maxWidth, function (r) { if (r.error) reject(new Error(r.error)); else resolve(r.dataUrl); }); }); }
  };
  if (!('Gorbus' in W)) W.Gorbus = api;

  W.addEventListener('message', function (e) {
    if (e.source !== parent) return;
    var m = e.data; if (!m || m.ge !== NONCE) return;
    e.stopImmediatePropagation();
    switch (m.t) {
      case 'pause': setPaused(true); break;
      case 'resume': setPaused(false); break;
      case 'volume': master.volume = Math.max(0, Math.min(1, Number(m.volume))); master.muted = !!m.muted; applyMaster(); break;
      case 'input': (m.events || []).forEach(function (ev) { dispatchKey(ev.type, ev.key, ev.code); }); break;
      case 'pad': setVirtualPad(m.state); break;
      case 'capture': capture(m.id, m.maxWidth); break;
      case 'message':
        (handlers[m.name] || []).slice().forEach(function (fn) { try { fn(m.data); } catch (err) { console.error(err); } });
        try { W.dispatchEvent(new CustomEvent('gorbus:message', { detail: { name: m.name, data: m.data } })); } catch (err) {}
        break;
    }
  });

  // ---- Lifecycle reporting -----------------------------------------------------------------------------------------
  var lastTitle = '', lastTick = nativePerfNow();
  nativeSetInterval(function () {
    var now = nativePerfNow(), dt = now - lastTick; lastTick = now;
    var fps = paused ? 0 : Math.round(frames * 1000 / Math.max(dt, 1)); frames = 0;
    var title = doc.title || '';
    post({ t: 'stats', fps: fps, title: title !== lastTitle ? title : undefined }); lastTitle = title;
  }, 1000);
  ['fullscreenchange', 'pointerlockchange'].forEach(function (type) {
    doc.addEventListener(type, function () { post({ t: 'state', fullscreen: !!doc.fullscreenElement, pointerLock: !!doc.pointerLockElement }); });
  });
  W.addEventListener('DOMContentLoaded', function () { post({ t: 'dom-ready' }); });
  W.addEventListener('load', function () { post({ t: 'loaded' }); });
  post({ t: 'shim-ready' });
})(window.__GE_BOOT__);`;
