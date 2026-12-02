// GE 3.4.0 — "Archivo → Exportar juego" wizard. Real pipeline: validate → preview → build → download. No simulated results.
import './export-ui.css';
import { exportHtmlProject, exportNativeProject, analyzeHtmlPackage, analyzeNativeProject, ExportError, slugify, ENGINE_VERSION } from './export-core.js';
import { buildNativeProject, PLATFORMS, SECRETS, validateNativeConfig } from './native-template.js';
import { startPreview, stopPreview, previewSupported } from './preview.js';
import { listGames, loadGame } from '../html-runtime/store.js';
import { writeZip } from '../html-runtime/vfs.js';

const TARGETS = [['web', 'Web', 'Carpeta + ZIP para Vercel, Netlify o GitHub Pages'], ['windows', 'Windows', 'Proyecto Tauri → .exe / .msi'], ['macos', 'macOS', 'Proyecto Tauri → .app / .dmg'], ['android', 'Android', 'Proyecto Tauri → .apk / .aab'], ['ios', 'iOS', 'Proyecto Tauri → Xcode / .ipa']];
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const fmt = (n) => (n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(0) + ' KB' : (n / 1048576).toFixed(1) + ' MB');

export async function loadPlayerBundle(fetchImpl = fetch, base = document.baseURI) {
  let manifest;
  try { const r = await fetchImpl(new URL('./gorbus-player/manifest.json', base)); if (!r.ok) return null; manifest = await r.json(); } catch { return null; }
  const files = new Map();
  for (const f of manifest.files || []) { const r = await fetchImpl(new URL('./gorbus-player/' + f, base)); if (!r.ok) return { manifest, files, broken: f }; files.set(f, new Uint8Array(await r.arrayBuffer())); }
  return { manifest, files };
}
export const downloadBytes = (bytes, name, type = 'application/zip') => { const a = el('a'); a.href = URL.createObjectURL(new Blob([bytes], { type })); a.download = name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000); };

export function initGorbusExport(bridge = {}) {
  const state = { step: 0, source: null, sources: [], target: 'web', cfg: { name: '', version: '1.0.0', identifier: 'com.gorbus.mijuego', orientation: 'any', fullscreen: true, touchControls: true, icon: null }, report: null, result: null, error: null, busy: false, force: false };
  let root = null, previewFrame = null;

  async function gatherSources() {
    const list = [];
    const engine = window.GorbusEngine;
    if (engine?.serializeScene) { const sc = engine.serializeScene(); list.push({ id: 'native', kind: 'native', label: `Proyecto actual · ${sc.project || 'Sin título'} (${(sc.mode || '3d').toUpperCase()})`, name: sc.project || 'Mi juego' }); }
    try { for (const g of await listGames()) list.push({ id: g.id, kind: 'html', label: `Juego HTML · ${g.name}`, name: g.name, meta: g }); } catch { /* store unavailable */ }
    return list;
  }
  const currentSource = () => state.sources.find((s) => s.id === state.source);

  async function runBuild({ previewOnly = false } = {}) {
    state.error = null; state.result = null; state.busy = true; render();
    try {
      const src = currentSource(); if (!src) throw new ExportError('NO_SOURCE', 'Selecciona qué exportar.');
      const thumb = (await window.GorbusThumbs?.get?.(bridge.projectId?.()))?.dataUrl || null;
      let web;
      if (src.kind === 'html') {
        const rec = await loadGame(src.id); if (!rec?.pkg) throw new ExportError('NO_SOURCE', 'No se pudo cargar el juego HTML guardado.');
        web = await exportHtmlProject(rec.pkg, { name: state.cfg.name, version: state.cfg.version, entry: rec.meta?.entry, thumbnail: rec.meta?.cover || thumb, force: state.force });
      } else {
        const scene = window.GorbusEngine.serializeScene(); const player = await loadPlayerBundle();
        if (player?.broken) throw new ExportError('PLAYER_INCOMPLETE', `Falta el archivo ${player.broken} del Gorbus Player.`);
        web = await exportNativeProject(scene, player, { name: state.cfg.name, version: state.cfg.version, thumbnail: thumb, fullscreen: state.cfg.fullscreen, touchControls: state.cfg.touchControls });
      }
      state.report = web.report;
      if (state.target !== 'web') {
        const cfg = { ...state.cfg, platforms: { [state.target]: {} }, icon: state.cfg.icon || undefined };
        const proj = buildNativeProject(web.dist, cfg); web.native = { pkg: proj, zip: await writeZip(proj), zipName: `${slugify(state.cfg.name)}-tauri.zip` };
      }
      state.result = web;
      if (previewOnly) { state.previewUrl = await startPreview(web.dist); }
    } catch (error) {
      state.error = { code: error.code || 'EXPORT_FAILED', message: error.message || String(error), report: error.report || null }; if (error.report) state.report = error.report;
    } finally { state.busy = false; render(); }
  }
  function analyzeOnly() {
    // lightweight validation without building (used by the "Comprobar" step)
    return (async () => {
      state.error = null; const src = currentSource();
      try {
        if (src.kind === 'html') { const rec = await loadGame(src.id); state.report = analyzeHtmlPackage(rec.pkg, rec.meta?.entry); }
        else { state.report = analyzeNativeProject(window.GorbusEngine.serializeScene(), await loadPlayerBundle()); }
      } catch (error) { state.error = { code: 'ANALYSIS', message: error.message || String(error) }; }
      render();
    })();
  }

  function section(title) { const s = el('section', 'ge34-xp-section'); if (title) s.append(el('h4', '', title)); return s; }
  function field(label, input, hint) { const l = el('label', 'ge34-xp-field'); l.append(el('span', '', label), input); if (hint) l.append(el('small', '', hint)); return l; }
  const bind = (key, type = 'text') => { const i = el('input'); i.type = type; i.value = state.cfg[key]; i.addEventListener('input', () => { state.cfg[key] = i.value; refreshNext(); }); return i; };
  let nextBtn = null; const refreshNext = () => { if (nextBtn) nextBtn.disabled = !canNext(); };

  function body() {
    const box = el('div', 'ge34-xp-body');
    if (state.error && state.step !== 3) { const e = el('div', 'ge34-xp-fail'); e.setAttribute('role', 'alert'); e.append(el('strong', '', 'Error'), el('p', '', state.error.message), el('code', '', state.error.code)); box.append(e); }
    if (state.step === 0) {
      const s = section('1 · Qué exportar'); const list = el('div', 'ge34-xp-radios');
      if (!state.sources.length) s.append(el('p', 'ge34-xp-warn', 'No hay ningún proyecto ni juego HTML guardado para exportar.'));
      state.sources.forEach((src) => { const l = el('label', 'ge34-xp-radio'); const r = el('input'); r.type = 'radio'; r.name = 'ge34src'; r.checked = state.source === src.id; r.addEventListener('change', () => { state.source = src.id; state.cfg.name = src.name; state.report = null; render(); }); l.append(r, el('span', '', src.label)); list.append(l); }); s.append(list);
      const t = section('Plataforma de destino'); const grid = el('div', 'ge34-xp-targets');
      TARGETS.forEach(([id, label, desc]) => { const b = el('button', 'ge34-xp-target' + (state.target === id ? ' is-on' : '')); b.type = 'button'; b.append(el('strong', '', label), el('small', '', desc)); b.addEventListener('click', () => { state.target = id; state.report = null; render(); }); grid.append(b); }); t.append(grid);
      if (state.target !== 'web') t.append(el('p', 'ge34-xp-note', 'Las apps nativas se generan como proyecto Tauri 2 listo para compilar. La compilación ocurre en tu equipo o en GitHub Actions, no en el navegador.'));
      box.append(s, t);
    } else if (state.step === 1) {
      const s = section('2 · Ajustes'); const g = el('div', 'ge34-xp-grid');
      g.append(field('Nombre', bind('name')), field('Versión', bind('version'), 'Formato 1.2.3'));
      if (state.target !== 'web') {
        g.append(field('Identificador de paquete', bind('identifier'), 'com.empresa.juego'));
        const o = el('select'); [['any', 'Cualquiera'], ['landscape', 'Horizontal'], ['portrait', 'Vertical']].forEach(([v, t]) => { const op = el('option', '', t); op.value = v; o.append(op); }); o.value = state.cfg.orientation; o.addEventListener('change', () => { state.cfg.orientation = o.value; }); g.append(field('Orientación (móvil)', o));
        const ic = el('input'); ic.type = 'file'; ic.accept = 'image/png'; ic.addEventListener('change', async () => { const f = ic.files[0]; if (!f) return; const buf = new Uint8Array(await f.arrayBuffer()); const im = await createImageBitmap(f).catch(() => null); if (!im || im.width < 512 || im.width !== im.height) { state.error = { code: 'ICON', message: 'El icono debe ser un PNG cuadrado de al menos 512×512.' }; state.cfg.icon = null; } else { state.cfg.icon = buf; state.error = null; } render(); });
        g.append(field('Icono (PNG cuadrado ≥ 512)', ic, state.cfg.icon ? 'Icono personalizado cargado' : 'Si no subes uno se usa el icono de Gorbus'));
      }
      s.append(g);
      const chk = (key, label) => { const l = el('label', 'ge34-xp-check'); const i = el('input'); i.type = 'checkbox'; i.checked = Boolean(state.cfg[key]); i.addEventListener('change', () => { state.cfg[key] = i.checked; }); l.append(i, el('span', '', label)); return l; };
      if (currentSource()?.kind === 'native') s.append(chk('fullscreen', 'Pantalla completa'), chk('touchControls', 'Controles táctiles en móvil'));
      box.append(s);
    } else if (state.step === 2) {
      const s = section('3 · Comprobación'); const row = el('div', 'ge34-xp-row');
      const check = el('button', 'ge34-btn', 'Comprobar de nuevo'); check.type = 'button'; check.addEventListener('click', analyzeOnly);
      const prev = el('button', 'ge34-btn', 'Vista previa de la compilación'); prev.type = 'button'; prev.disabled = !previewSupported() || state.busy; prev.title = previewSupported() ? '' : 'Requiere HTTPS o localhost'; prev.addEventListener('click', () => runBuild({ previewOnly: true }));
      row.append(check, prev); s.append(row);
      if (state.target !== 'web') { const cfgErr = validateNativeConfig({ ...state.cfg, platforms: {} }); cfgErr.forEach((m) => s.append(el('p', 'ge34-xp-err', m))); }
      const r = state.report; if (!r) s.append(el('p', 'ge34-xp-note', 'Pulsa «Comprobar» para detectar errores, recursos ausentes y dependencias incompatibles.'));
      else {
        s.append(el('p', 'ge34-xp-sum', `${r.errors.length} error(es) · ${r.warnings.length} aviso(s)` + (r.stats?.files ? ` · ${r.stats.files} archivos · ${fmt(r.stats.bytes || 0)}` : '')));
        const ul = el('ul', 'ge34-xp-issues'); r.errors.forEach((i) => ul.append(el('li', 'is-error', `${i.message}${i.file ? ' — ' + i.file : ''}`))); r.warnings.forEach((i) => ul.append(el('li', 'is-warn', `${i.message}${i.file ? ' — ' + i.file : ''}`))); r.info.forEach((i) => ul.append(el('li', '', i.message))); s.append(ul);
        if (r.errors.length && state.target !== 'web' || (r.errors.length && currentSource()?.kind === 'native')) s.append(el('p', 'ge34-xp-note', 'Corrige los errores para poder exportar.'));
        else if (r.errors.length) { const l = el('label', 'ge34-xp-check'); const i = el('input'); i.type = 'checkbox'; i.checked = state.force; i.addEventListener('change', () => { state.force = i.checked; render(); }); l.append(i, el('span', '', 'Exportar de todos modos (el juego puede no funcionar)')); s.append(l); }
      }
      if (state.previewUrl) { previewFrame = el('iframe', 'ge34-xp-preview'); previewFrame.src = state.previewUrl; previewFrame.title = 'Vista previa de la exportación'; previewFrame.setAttribute('allow', 'fullscreen; gamepad'); s.append(previewFrame); }
      box.append(s);
    } else {
      const s = section('4 · Exportar');
      if (state.busy) s.append(el('p', 'ge34-xp-note', 'Generando…'));
      if (state.error) { const e = el('div', 'ge34-xp-fail'); e.setAttribute('role', 'alert'); e.append(el('strong', '', 'La exportación ha fallado'), el('p', '', state.error.message), el('code', '', state.error.code)); s.append(e); }
      if (state.result) {
        const r = state.result; const nat = r.native;
        s.append(el('p', 'ge34-xp-ok', `Exportación generada: ${r.dist.fileCount} archivos, ${fmt(r.dist.totalBytes)}. ` + (nat ? `Proyecto Tauri: ${nat.pkg.fileCount} archivos.` : '')));
        const row = el('div', 'ge34-xp-row'); const z = nat ? nat.zip : r.zip; const zn = nat ? nat.zipName : r.zipName;
        const dl = el('button', 'ge34-btn is-primary', 'Descargar ZIP'); dl.type = 'button'; dl.addEventListener('click', () => downloadBytes(z, zn)); row.append(dl);
        if (window.showDirectoryPicker) { const fd = el('button', 'ge34-btn', 'Guardar en una carpeta…'); fd.type = 'button'; fd.addEventListener('click', async () => { try { const dir = await window.showDirectoryPicker({ mode: 'readwrite' }); const pkg = nat ? nat.pkg : r.dist; for (const p of pkg.paths()) { let d = dir; const parts = p.split('/'); for (const part of parts.slice(0, -1)) d = await d.getDirectoryHandle(part, { create: true }); const fh = await d.getFileHandle(parts.at(-1), { create: true }); const w = await fh.createWritable(); await w.write(pkg.get(p).data); await w.close(); } bridge.toast?.('Carpeta guardada.'); } catch (e) { if (e.name !== 'AbortError') { state.error = { code: 'FOLDER', message: 'No se pudo guardar la carpeta: ' + e.message }; render(); } } }); row.append(fd); }
        s.append(row);
        if (nat) { const t = section('Estado de la plataforma: ' + PLATFORMS[state.target].label); const ol = el('ol', 'ge34-xp-status');
          [['Plataforma preparada', 'Sí — proyecto Tauri 2 generado con su configuración.', true], ['Dependencias disponibles', 'No comprobable desde el navegador. Ejecuta «npm run native:doctor» en el proyecto.', null], ['Compilación realizada', 'No. Compila con «npm run build:' + state.target + '» o con GitHub Actions.', false], ['Aplicación firmada', 'No. Configura estos secretos en GitHub: ' + SECRETS[state.target].join(', '), false]].forEach(([k, v, ok]) => { const li = el('li', ok === true ? 'is-ok' : ok === false ? 'is-no' : 'is-unknown'); li.append(el('strong', '', k), el('span', '', v)); ol.append(li); }); t.append(ol); s.append(t); }
        else { const g = el('details', 'ge34-xp-guide'); g.append(el('summary', '', 'Cómo publicar (Vercel, Netlify, GitHub Pages)')); const pre = el('pre', '', new TextDecoder().decode(r.dist.get('PUBLICAR.md').data)); g.append(pre); s.append(g); }
      }
      box.append(s);
    }
    return box;
  }

  function canNext() {
    if (state.busy) return false;
    if (state.step === 0) return Boolean(state.source);
    if (state.step === 1) return state.cfg.name.trim().length > 0 && !(state.target !== 'web' && validateNativeConfig({ ...state.cfg, platforms: {} }).length);
    if (state.step === 2) { if (!state.report) return false; if (state.report.errors.length) return state.force && currentSource()?.kind === 'html'; return true; }
    return false;
  }
  function render() {
    if (!root) return; const modal = root.querySelector('.ge34-xp'); const keepFrame = previewFrame; modal.replaceChildren();
    const head = el('header', 'ge34-xp-head'); head.append(el('h3', '', 'Exportar juego'), el('small', '', 'Gorbus Engine ' + ENGINE_VERSION));
    const x = el('button', 'ge34-xp-close', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Cerrar'); x.addEventListener('click', close); head.append(x);
    const steps = el('ol', 'ge34-xp-steps'); ['Origen y destino', 'Ajustes', 'Comprobar', 'Exportar'].forEach((t, i) => { const li = el('li', i === state.step ? 'is-on' : i < state.step ? 'is-done' : '', t); steps.append(li); });
    const foot = el('footer', 'ge34-xp-foot'); const back = el('button', 'ge34-btn', 'Atrás'); back.type = 'button'; back.disabled = state.step === 0 || state.busy; back.addEventListener('click', () => { state.step--; render(); });
    const next = el('button', 'ge34-btn is-primary', state.step === 2 ? 'Exportar' : 'Siguiente'); next.type = 'button'; next.hidden = state.step === 3; next.disabled = !canNext(); nextBtn = next;
    next.addEventListener('click', async () => { if (!canNext()) return; if (state.step === 1) { state.step = 2; render(); await analyzeOnly(); return; } if (state.step === 2) { state.step = 3; await runBuild(); return; } state.step++; render(); });
    foot.append(back, next); modal.append(head, steps, body(), foot);
  }
  async function open() {
    if (root) return; state.sources = await gatherSources(); state.step = 0; state.result = null; state.error = null; state.report = null; state.previewUrl = null; state.force = false;
    state.source = state.sources[0]?.id || null; state.cfg.name = state.sources[0]?.name || ''; state.cfg.identifier = 'com.gorbus.' + (slugify(state.cfg.name).replace(/-/g, '') || 'juego');
    root = el('div', 'ge34-xp-backdrop'); root.append(el('div', 'ge34-xp')); root.firstChild.setAttribute('role', 'dialog'); root.firstChild.setAttribute('aria-modal', 'true'); root.firstChild.setAttribute('aria-label', 'Exportar juego');
    document.body.append(root); requestAnimationFrame(() => root.classList.add('is-open')); document.addEventListener('keydown', onKey); render(); root.querySelector('button')?.focus();
  }
  function onKey(ev) { if (ev.key === 'Escape') close(); }
  function close() { if (!root) return; const r = root; root = null; document.removeEventListener('keydown', onKey); r.classList.remove('is-open'); stopPreview(); setTimeout(() => r.remove(), 180); }
  const api = { open, close, state, loadPlayerBundle };
  window.GorbusExport = api; return api;
}
