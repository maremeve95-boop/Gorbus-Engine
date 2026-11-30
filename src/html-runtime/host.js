// Gorbus HTML Runtime — host side: owns the sandboxed iframe and talks to the shim running inside it.
import { buildBundle, PLACEHOLDER, VIRTUAL_ORIGIN } from './rewrite.js';
import { LOADER_SOURCE, SHIM_SOURCE } from './shim-source.js';

export const DEFAULT_SETTINGS = Object.freeze({
  allowNetwork: true,   // false adds a CSP that blocks every request except blob:/data:
  sameOrigin: false,    // true = compatibility mode (IndexedDB works) but the game is NOT isolated from the editor
  touchControls: 'auto', // 'auto' | 'off' | 'wasd' | 'arrows'
  volume: 1,
  muted: false,
});

const SANDBOX_ISOLATED = 'allow-scripts allow-pointer-lock allow-modals allow-forms allow-downloads';
const ALLOW = 'autoplay; fullscreen; gamepad; clipboard-write; gyroscope; accelerometer; screen-wake-lock';

export const BOOT_SRCDOC = '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:#0b0d12;color:#8a93a6;font:13px system-ui,sans-serif;display:grid;place-items:center}</style></head><body>Cargando juego…<script>' + LOADER_SOURCE + '<' + '/script></body></html>';

const CSP = "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src blob: data: 'unsafe-inline' 'unsafe-eval'; connect-src blob: data:; img-src blob: data:; media-src blob: data:; font-src blob: data:; worker-src blob: data:; script-src blob: data: 'unsafe-inline' 'unsafe-eval'; style-src blob: data: 'unsafe-inline'\">";

export function buildInjectHead(settings) {
  return (settings.allowNetwork ? '' : CSP) + '<script>' + SHIM_SOURCE + '<' + '/script>' + PLACEHOLDER + 'GEIMPORTMAP' + PLACEHOLDER;
}

const PRESETS = {
  wasd: { dpad: ['KeyW', 'KeyA', 'KeyS', 'KeyD'], buttons: [['Space', ' ', 'A'], ['ShiftLeft', 'Shift', 'B'], ['KeyE', 'e', 'E'], ['Enter', 'Enter', '↵']] },
  arrows: { dpad: ['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight'], buttons: [['KeyZ', 'z', 'Z'], ['KeyX', 'x', 'X'], ['Space', ' ', '␣'], ['Enter', 'Enter', '↵']] },
};
const KEY_LABEL = { KeyW: 'w', KeyA: 'a', KeyS: 's', KeyD: 'd', ArrowUp: 'ArrowUp', ArrowLeft: 'ArrowLeft', ArrowDown: 'ArrowDown', ArrowRight: 'ArrowRight' };

export class HtmlGameHost {
  /** @param {{container: HTMLElement, onEvent?: (event: object) => void}} options */
  constructor({ container, onEvent }) {
    this.container = container;
    this.onEvent = onEvent || (() => {});
    this.iframe = null;
    this.pkg = null;
    this.entry = null;
    this.settings = { ...DEFAULT_SETTINGS };
    this.storage = { local: {} };
    this.nonce = '';
    this.state = 'idle'; // idle | loading | running | paused | error
    this.captureWaiters = new Map();
    this.captureSeq = 0;
    this.overlay = null;
    this.pressed = new Set();
    this._onMessage = this._onMessage.bind(this);
    window.addEventListener('message', this._onMessage);
  }

  get running() { return this.state === 'running' || this.state === 'paused' || this.state === 'loading'; }

  _emit(event) { try { this.onEvent(event); } catch (error) { console.error(error); } }
  _setState(state) { this.state = state; this._emit({ type: 'state', state }); }

  /** Starts (or restarts) the game. */
  async run(pkg, { entry, settings, storage } = {}) {
    this.stop(true);
    this.pkg = pkg;
    this.entry = entry || pkg.entryCandidates()[0];
    if (!this.entry) throw new Error('El paquete no contiene ningún archivo HTML.');
    this.settings = { ...DEFAULT_SETTINGS, ...(settings || {}) };
    this.storage = storage || { local: {} };
    this.nonce = (globalThis.crypto?.randomUUID?.() || String(Math.random()).slice(2)) + '';
    this._setState('loading');
    const bundle = buildBundle(pkg, this.entry, { injectHead: buildInjectHead(this.settings) });
    this.bundle = bundle;
    if (bundle.missing.length) this._emit({ type: 'console', level: 'warn', text: `Referencias a archivos que no están en el paquete (${bundle.missing.length}): ${bundle.missing.slice(0, 6).join(', ')}${bundle.missing.length > 6 ? '…' : ''}` });
    bundle.warnings.forEach((text) => this._emit({ type: 'console', level: 'warn', text }));

    const frame = document.createElement('iframe');
    frame.className = 'ge-html-frame';
    frame.title = 'Juego HTML';
    frame.setAttribute('allow', ALLOW);
    frame.setAttribute('allowfullscreen', '');
    frame.setAttribute('sandbox', this.settings.sameOrigin ? SANDBOX_ISOLATED + ' allow-same-origin' : SANDBOX_ISOLATED);
    frame.srcdoc = BOOT_SRCDOC;
    this.iframe = frame;
    this._armedAt = Infinity;
    this._navRecoveries = 0;
    frame.addEventListener('load', () => this._onFrameLoad(frame));
    this._pendingLoad = { bundle, nonce: this.nonce };
    this.container.appendChild(frame);
    this._mountOverlay();
    return bundle;
  }

  stop(silent = false) {
    this._releaseAllKeys();
    this.overlay?.remove(); this.overlay = null;
    if (this.iframe) { this.iframe.remove(); this.iframe = null; }
    for (const waiter of this.captureWaiters.values()) waiter.reject(new Error('El juego se detuvo.'));
    this.captureWaiters.clear();
    this._pendingLoad = null;
    if (!silent && this.state !== 'idle') this._setState('idle');
    else if (silent) this.state = 'idle';
  }

  async restart() { if (this.pkg) return this.run(this.pkg, { entry: this.entry, settings: this.settings, storage: this.storage }); }

  /** An iframe `load` after the game finished booting means the page navigated away (location.href, reload, form post…). */
  _onFrameLoad(frame) {
    if (frame !== this.iframe || performance.now() < this._armedAt) return;
    this._armedAt = Infinity;
    if (this._navRecoveries >= 3) { this._setState('error'); this._emit({ type: 'error', message: 'El juego navega continuamente fuera del paquete (location.href/reload). Detenido.' }); this.stop(true); return; }
    this._navRecoveries++;
    const recoveries = this._navRecoveries;
    this._emit({ type: 'console', level: 'warn', text: 'El juego cambió de página con location.href/assign/reload, algo que el sandbox no puede enrutar. Se reinicia la página de entrada; usa enlaces <a> para moverte entre páginas del paquete.' });
    this.run(this.pkg, { entry: this.entry, settings: this.settings, storage: this.storage }).then(() => { this._navRecoveries = recoveries; });
  }

  _send(message) {
    if (!this.iframe?.contentWindow) return;
    this.iframe.contentWindow.postMessage({ ...message, ge: this.nonce }, '*');
  }

  pause() { if (this.state !== 'running') return; this._send({ t: 'pause' }); this._setState('paused'); }
  resume() { if (this.state !== 'paused') return; this._send({ t: 'resume' }); this._setState('running'); this.focus(); }
  togglePause() { if (this.state === 'running') this.pause(); else if (this.state === 'paused') this.resume(); }
  focus() { try { this.iframe?.focus(); this.iframe?.contentWindow?.focus(); } catch { /* ignore */ } }

  setAudio({ volume, muted }) {
    if (volume !== undefined) this.settings.volume = Math.max(0, Math.min(1, Number(volume)));
    if (muted !== undefined) this.settings.muted = !!muted;
    this._send({ t: 'volume', volume: this.settings.volume, muted: this.settings.muted });
  }
  sendMessage(name, data) { this._send({ t: 'message', name: String(name), data }); }

  capture(maxWidth = 640) {
    if (!this.iframe) return Promise.reject(new Error('No hay ningún juego en ejecución.'));
    const id = 'c' + ++this.captureSeq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.captureWaiters.delete(id); reject(new Error('Tiempo agotado capturando el canvas.')); }, 4000);
      this.captureWaiters.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
      this._send({ t: 'capture', id, maxWidth });
    });
  }

  async requestFullscreen() { try { await this.iframe?.requestFullscreen?.(); } catch (error) { this._emit({ type: 'console', level: 'warn', text: 'Pantalla completa no disponible: ' + (error.message || error) }); } }

  // ---------------------------------------------------------------- input -----------------------------------------
  sendKey(type, code, key) { this._send({ t: 'input', events: [{ type, code, key }] }); }
  _releaseAllKeys() { for (const entry of this.pressed) { const [code, key] = entry.split('|'); this.sendKey('keyup', code, key); } this.pressed.clear(); }
  _press(code, key, down) {
    const id = code + '|' + key;
    if (down && !this.pressed.has(id)) { this.pressed.add(id); this.sendKey('keydown', code, key); }
    else if (!down && this.pressed.has(id)) { this.pressed.delete(id); this.sendKey('keyup', code, key); }
  }
  setTouchControls(mode) {
    this.settings.touchControls = mode;
    this._mountOverlay();
  }
  _mountOverlay() {
    this.overlay?.remove(); this.overlay = null;
    this._releaseAllKeys();
    let mode = this.settings.touchControls;
    if (mode === 'auto') mode = (matchMedia?.('(pointer: coarse)').matches ? 'wasd' : 'off');
    if (mode === 'off' || !PRESETS[mode] || !this.iframe) return;
    const preset = PRESETS[mode];
    const root = document.createElement('div');
    root.className = 'ge-touch-overlay';
    const pad = document.createElement('div'); pad.className = 'ge-touch-dpad';
    const labels = ['▲', '◀', '▼', '▶'];
    const positions = ['up', 'left', 'down', 'right'];
    preset.dpad.forEach((code, i) => {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'ge-touch-btn ge-pos-' + positions[i]; button.textContent = labels[i]; button.setAttribute('aria-label', positions[i]);
      this._bindButton(button, code, KEY_LABEL[code] || code);
      pad.appendChild(button);
    });
    const actions = document.createElement('div'); actions.className = 'ge-touch-actions';
    preset.buttons.forEach(([code, key, label]) => {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'ge-touch-btn'; button.textContent = label;
      this._bindButton(button, code, key);
      actions.appendChild(button);
    });
    root.append(pad, actions);
    this.container.appendChild(root);
    this.overlay = root;
  }
  _bindButton(button, code, key) {
    const down = (event) => { event.preventDefault(); try { button.setPointerCapture(event.pointerId); } catch { /* ignore */ } button.classList.add('active'); this._press(code, key, true); };
    const up = (event) => { event.preventDefault(); button.classList.remove('active'); this._press(code, key, false); };
    button.addEventListener('pointerdown', down);
    button.addEventListener('pointerup', up);
    button.addEventListener('pointercancel', up);
    button.addEventListener('contextmenu', (event) => event.preventDefault());
  }
  setVirtualGamepad(state) { this._send({ t: 'pad', state }); }

  // -------------------------------------------------------------- messages ------------------------------------------
  _onMessage(event) {
    if (!this.iframe || event.source !== this.iframe.contentWindow) return;
    const m = event.data;
    if (!m || typeof m !== 'object') return;
    if (m.t === 'ge-boot-ready') {
      const pending = this._pendingLoad;
      if (!pending) return;
      this._pendingLoad = null;
      const { bundle, nonce } = pending;
      const boot = { vbase: VIRTUAL_ORIGIN, entryDir: bundle.entryDir, config: { network: this.settings.allowNetwork }, storage: this.storage, version: '3.3.0' };
      const files = bundle.files.map((f) => (f.text !== undefined ? { path: f.path, mime: f.mime, role: f.role, text: f.text } : { path: f.path, mime: f.mime, role: f.role, data: f.data.slice().buffer }));
      this.iframe.contentWindow.postMessage({ t: 'ge-load', nonce, bundle: { files, importMap: bundle.importMap }, boot }, '*');
      return;
    }
    if (m.ge !== this.nonce) return;
    switch (m.t) {
      case 'boot-error': this._setState('error'); this._emit({ type: 'error', message: 'No se pudo arrancar el juego: ' + m.message }); break;
      case 'shim-ready': this.setAudio({}); break;
      case 'loaded': this._armedAt = performance.now() + 400; if (this.state === 'loading') { this._setState('running'); this.focus(); } break;
      case 'dom-ready': if (this.state === 'loading') this._setState('running'); this._emit({ type: 'dom-ready' }); break;
      case 'console': this._emit({ type: 'console', level: m.level, text: m.text }); break;
      case 'error': this._emit({ type: 'error', message: m.message, source: m.source, line: m.line, column: m.column, stack: m.stack }); break;
      case 'missing': this._emit({ type: 'console', level: 'warn', text: 'Recurso no encontrado en el paquete: ' + m.path }); break;
      case 'stats': this._emit({ type: 'stats', fps: m.fps, title: m.title }); break;
      case 'storage': this._emit({ type: 'storage', area: m.area, op: m.op, key: m.key, value: m.value }); break;
      case 'emit': this._emit({ type: 'emit', name: m.name, data: m.data }); break;
      case 'state': this._emit({ type: 'display', fullscreen: m.fullscreen, pointerLock: m.pointerLock }); break;
      case 'paused': break;
      case 'capture': {
        const waiter = this.captureWaiters.get(m.id); if (!waiter) break;
        this.captureWaiters.delete(m.id);
        if (m.error) waiter.reject(new Error(m.error)); else waiter.resolve({ dataUrl: m.dataUrl, width: m.width, height: m.height });
        break;
      }
      case 'nav':
        if (m.kind === 'page' && this.pkg?.has(m.path)) { this._emit({ type: 'console', level: 'info', text: 'Navegando a ' + m.path }); this.run(this.pkg, { entry: m.path, settings: this.settings, storage: this.storage }).then(() => this._emit({ type: 'entry', entry: m.path })); }
        else if (m.kind === 'reload') this.restart();
        else if (m.kind === 'external') this._emit({ type: 'console', level: 'warn', text: 'Navegación externa bloqueada: ' + m.url });
        else this._emit({ type: 'console', level: 'warn', text: 'Navegación a una página que no está en el paquete: ' + m.path });
        break;
    }
  }

  destroy() { window.removeEventListener('message', this._onMessage); this.stop(true); }
}
