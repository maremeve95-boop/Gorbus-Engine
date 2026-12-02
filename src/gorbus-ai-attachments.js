// GE 3.4.0 — Gorbus AI attachments UI. Multiple files, folders, ZIP, .gorbus, drag & drop, per-file selection,
// configurable limits and an explicit confirmation before anything is sent. Logic lives in ./ai-attachments/core.js.
import './gorbus-ai-attachments.css';
import { DEFAULT_LIMITS, loadLimits, saveLimits, normalizeLimits, ingestSources, assessSend, buildPayload, modelCapabilities, classify, extOf, formatBytes, estimateTokens } from './ai-attachments/core.js';

const FILE_ACCEPT = '.js,.mjs,.cjs,.jsx,.ts,.tsx,.html,.htm,.css,.scss,.less,.json,.jsonc,.md,.mdx,.txt,.csv,.xml,.svg,.yml,.yaml,.toml,.ini,.cfg,.conf,.env,.py,.go,.rs,.java,.kt,.c,.h,.cpp,.hpp,.cs,.php,.rb,.swift,.sql,.sh,.lua,.luau,.glsl,.vert,.frag,.wgsl,.vue,.svelte,.gradle,.properties,.log,.diff,.patch,.zip,.gorbus,.png,.jpg,.jpeg,.webp,.gif,.pdf';
const ICON_CLIP = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m21.4 11.05-8.49 8.49a6 6 0 0 1-8.49-8.49l9.2-9.19a4 4 0 0 1 5.65 5.65l-9.2 9.2a2 2 0 0 1-2.83-2.83l8.14-8.13"/></svg>';
const LIMIT_FIELDS = [
  ['maxFiles', 'Máx. archivos', 1], ['maxFileKB', 'Máx. KB por archivo', 1], ['maxTotalKB', 'Máx. KB de texto en total', 1],
  ['maxZipMB', 'Máx. MB al extraer un ZIP', 1], ['warnTokens', 'Avisar a partir de (tokens)', 1000], ['hardTokens', 'Bloquear a partir de (tokens)', 1000],
];
const limitView = (l) => ({ maxFiles: l.maxFiles, maxFileKB: Math.round(l.maxFileBytes / 1024), maxTotalKB: Math.round(l.maxTotalBytes / 1024), maxZipMB: Math.round(l.maxZipBytes / 1048576), warnTokens: l.warnTokens, hardTokens: l.hardTokens });

const state = { limits: loadLimits(globalThis.localStorage), busy: false };
const MODEL_ID = () => window.GorbusAIModelId || 'nvidia/nemotron-3-ultra-550b-a55b:free';
const caps = () => modelCapabilities(MODEL_ID());

/** The shared array stays compatible with older code (HTML-port importer pushes {name,type,size,content}). */
function entries() {
  const list = Array.isArray(window.GorbusAIAttachments) ? window.GorbusAIAttachments : (window.GorbusAIAttachments = []);
  list.forEach((item, i) => {
    if (item && !item.kind) {
      const path = item.path || item.name || 'adjunto-' + (i + 1);
      Object.assign(item, { id: item.id || 'att-legacy-' + i + '-' + Date.now().toString(36), path, kind: 'text', format: item.type || extOf(path) || 'txt', size: item.size ?? String(item.content || '').length, selected: true, status: 'ok', origin: 'importación HTML' });
    }
  });
  return list;
}
const emit = () => window.dispatchEvent(new CustomEvent('gorbus-ai-attachments-changed'));

// ---- public API used by main.js (patched in by scripts/ge-3.4-integration.mjs) --------------------------------
const API = {
  limits: () => ({ ...state.limits }),
  entries,
  buildPayload() { return buildPayload(entries()); },
  /** Fields appended to the JSON user message so the model knows exactly what it did and did not receive. */
  messageFields() {
    const p = buildPayload(entries());
    return { attachments: p.attachments.map(({ name, type, size, truncated, content }) => ({ name, type, size, truncated, content })), attachmentsNotReceived: p.notReceived, media: p.media };
  },
  sharedSummary() { const p = buildPayload(entries()); return p.files ? 'Archivos compartidos (' + p.files + '): ' + p.attachments.map((a) => a.name).join(', ') : ''; },
  /** Old messages keep only metadata, so large files are not re-sent inside the conversation history. */
  compactForHistory(json) {
    try { const o = JSON.parse(json); if (Array.isArray(o.attachments) && o.attachments.length) o.attachments = o.attachments.map((a) => ({ name: a.name, type: a.type, size: a.size, note: 'contenido enviado en un mensaje anterior' })); delete o.media; return JSON.stringify(o); } catch { return json; }
  },
  confirmBeforeSend: (prompt) => confirmDialog(prompt),
  async addSources(sources, origin) { return addSources(sources, origin); },
  clear() { entries().length = 0; emit(); },
  setLimits(next) { state.limits = normalizeLimits(next); saveLimits(globalThis.localStorage, state.limits); emit(); },
  assess() { return assessSend(entries(), state.limits); },
};
window.GorbusAIAttachmentsAPI = API;

// ---- ingest --------------------------------------------------------------------------------------------------
const fileSource = (file, pathOverride) => ({ path: pathOverride || file.webkitRelativePath || file.name, size: file.size, bytes: async () => new Uint8Array(await file.arrayBuffer()) });

async function addSources(sources, origin) {
  const ui = currentUi; if (ui) ui.setStatus('Leyendo y comprobando archivos…');
  const list = entries();
  const res = await ingestSources(sources, list, state.limits, caps(), origin);
  res.added.forEach((e) => list.push(e));
  emit();
  if (ui) ui.report(res);
  return res;
}
async function readDropped(dataTransfer, maxScan) {
  const sources = []; let scanned = 0;
  const walk = async (entry, prefix) => {
    if (scanned++ > maxScan) return;
    if (entry.isFile) { const file = await new Promise((ok, no) => entry.file(ok, no)); sources.push(fileSource(file, prefix + entry.name)); }
    else if (entry.isDirectory) {
      const reader = entry.createReader();
      for (;;) { const batch = await new Promise((ok, no) => reader.readEntries(ok, no)); if (!batch.length) break; for (const child of batch) await walk(child, prefix + entry.name + '/'); }
    }
  };
  const items = [...(dataTransfer.items || [])].filter((i) => i.kind === 'file');
  const roots = items.map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  if (roots.length) for (const r of roots) await walk(r, ''); else for (const f of dataTransfer.files || []) sources.push(fileSource(f));
  return { sources, truncatedScan: scanned > maxScan };
}

// ---- UI ------------------------------------------------------------------------------------------------------
let currentUi = null;
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

function installAttachments() {
  const form = document.querySelector('#gorbusAiPromptForm');
  const prompt = document.querySelector('#gorbusAiPrompt');
  if (!form || !prompt || form.querySelector('#gorbusAiAttachments')) return false;
  const row = el('div', 'gorbus-ai-attachments'); row.id = 'gorbusAiAttachments';
  row.innerHTML = `
    <div class="gorbus-ai-attachment-actions">
      <button type="button" class="gorbus-ai-attach-button" data-attach-files>${ICON_CLIP}<span>Archivos</span></button>
      <button type="button" class="gorbus-ai-attach-button" data-attach-folder><span>Carpeta</span></button>
      <button type="button" class="gorbus-ai-attach-button" data-attach-project title="Comparte la escena y los scripts del proyecto abierto"><span>Proyecto actual</span></button>
      <button type="button" class="gorbus-ai-attach-button is-quiet" data-attach-limits aria-expanded="false"><span>Límites</span></button>
      <button type="button" class="gorbus-ai-attach-button is-quiet" data-attach-clear hidden><span>Quitar todos</span></button>
      <span class="gorbus-ai-attachment-hint" data-attach-hint></span>
    </div>
    <div class="gorbus-ai-limits" data-attach-limits-panel hidden></div>
    <div class="gorbus-ai-attachment-list" data-attach-list role="list" aria-label="Archivos adjuntos"></div>
    <div class="gorbus-ai-attachment-summary" data-attach-summary aria-live="polite"></div>
    <p class="gorbus-ai-attachment-status" data-attachment-status aria-live="polite"></p>
    <ul class="gorbus-ai-attachment-issues" data-attach-issues hidden></ul>
    <input type="file" multiple hidden data-picker-files accept="${FILE_ACCEPT}">
    <input type="file" multiple hidden webkitdirectory data-picker-folder>`;
  prompt.insertAdjacentElement('afterend', row);
  const $ = (s) => row.querySelector(s);
  const list = $('[data-attach-list]'), summary = $('[data-attach-summary]'), status = $('[data-attachment-status]'), issues = $('[data-attach-issues]'), hint = $('[data-attach-hint]'), clearBtn = $('[data-attach-clear]'), limitsPanel = $('[data-attach-limits-panel]');

  const ui = {
    setStatus(msg, error = false) { status.textContent = msg || ''; status.classList.toggle('is-error', Boolean(error)); },
    report(res) {
      issues.replaceChildren();
      const rejected = res.rejected.slice(0, 40);
      rejected.forEach((r) => issues.append(el('li', '', `${r.name}: ${r.reason}`)));
      if (res.rejected.length > 40) issues.append(el('li', '', `… y ${res.rejected.length - 40} más`));
      res.warnings.slice(0, 10).forEach((w) => issues.append(el('li', 'is-warning', w)));
      issues.hidden = !issues.children.length;
      const parts = [];
      if (res.added.length) parts.push(`${res.added.length} archivo(s) añadido(s)`);
      if (res.ignored) parts.push(`${res.ignored} omitido(s) (carpetas de dependencias/compilación)`);
      if (res.rejected.length) parts.push(`${res.rejected.length} rechazado(s)`);
      this.setStatus(parts.join(' · ') || 'No había archivos nuevos.', res.rejected.length > 0 && !res.added.length);
    },
  };
  currentUi = ui;

  function render() {
    const all = entries();
    list.replaceChildren();
    all.forEach((e, i) => {
      const item = el('div', 'gorbus-ai-attachment-item' + (e.status !== 'ok' ? ' is-unsupported' : '') + (e.selected ? '' : ' is-off')); item.setAttribute('role', 'listitem');
      const cb = el('input'); cb.type = 'checkbox'; cb.checked = Boolean(e.selected); cb.disabled = e.status !== 'ok'; cb.setAttribute('aria-label', 'Enviar ' + e.path);
      cb.addEventListener('change', () => { e.selected = cb.checked; emit(); });
      const name = el('span', 'gorbus-ai-attachment-name', e.path); name.title = e.path;
      const fmt = el('span', 'gorbus-ai-attachment-badge', (e.format || '').toUpperCase() || 'TXT');
      const size = el('span', 'gorbus-ai-attachment-size', formatBytes(e.size));
      const origin = el('span', 'gorbus-ai-attachment-origin', e.origin || '');
      const rm = el('button', 'gorbus-ai-attachment-remove', '×'); rm.type = 'button'; rm.setAttribute('aria-label', 'Quitar ' + e.path);
      rm.addEventListener('click', () => { all.splice(i, 1); ui.setStatus('Adjunto eliminado.'); emit(); });
      item.append(cb, fmt, name, size, origin, rm);
      if (e.note) item.append(el('div', 'gorbus-ai-attachment-note', e.note));
      list.append(item);
    });
    const a = assessSend(all, state.limits);
    row.classList.toggle('has-files', all.length > 0);
    clearBtn.hidden = !all.length;
    summary.className = 'gorbus-ai-attachment-summary' + (a.level === 'block' ? ' is-block' : a.level === 'warn' ? ' is-warn' : '');
    summary.textContent = all.length ? `${a.count} de ${all.length} archivo(s) se enviarán · ${formatBytes(a.textBytes)} · ≈${a.tokens.toLocaleString('es')} tokens` + (a.messages.length ? ' — ' + a.messages.join(' ') : '') : '';
    const c = caps();
    hint.textContent = `Texto, código, ZIP, carpetas y .gorbus · ${c.image || c.pdf ? 'imágenes/PDF según modelo' : 'imágenes y PDF no se procesan con ' + c.label.split('/').pop().replace(/:.*/, '')}`;
  }
  row.querySelector('[data-attach-files]').addEventListener('click', () => $('[data-picker-files]').click());
  row.querySelector('[data-attach-folder]').addEventListener('click', () => $('[data-picker-folder]').click());
  $('[data-picker-files]').addEventListener('change', async (ev) => { const f = [...ev.target.files]; ev.target.value = ''; await addSources(f.map((x) => fileSource(x)), 'ordenador'); });
  $('[data-picker-folder]').addEventListener('change', async (ev) => { const f = [...ev.target.files]; ev.target.value = ''; await addSources(f.map((x) => fileSource(x)), 'carpeta'); });
  clearBtn.addEventListener('click', () => { API.clear(); ui.setStatus('Se quitaron todos los adjuntos.'); issues.hidden = true; });
  row.querySelector('[data-attach-project]').addEventListener('click', async () => {
    const engine = window.GorbusEngine;
    if (!engine?.serializeScene) { ui.setStatus('El motor aún no está listo para compartir el proyecto.', true); return; }
    try {
      const scene = engine.serializeScene(); const text = JSON.stringify(scene);
      const name = String(scene.project || 'proyecto').replace(/[\\/:*?"<>|]+/g, '_') + '.gorbus';
      const existing = entries().filter((e) => e.origin === 'proyecto actual'); for (const e of existing) entries().splice(entries().indexOf(e), 1); // refresh instead of duplicating
      await addSources([{ path: name, size: text.length, bytes: async () => new TextEncoder().encode(text) }], 'proyecto actual');
    } catch (error) { ui.setStatus('No se pudo leer el proyecto actual: ' + (error?.message || error), true); }
  });
  row.querySelector('[data-attach-limits]').addEventListener('click', (ev) => {
    limitsPanel.hidden = !limitsPanel.hidden; ev.currentTarget.setAttribute('aria-expanded', String(!limitsPanel.hidden));
    if (limitsPanel.hidden || limitsPanel.childElementCount) return;
    const view = limitView(state.limits); const grid = el('div', 'gorbus-ai-limits-grid');
    LIMIT_FIELDS.forEach(([key, label, step]) => { const l = el('label'); l.append(el('span', '', label)); const i = el('input'); i.type = 'number'; i.min = '1'; i.step = String(step); i.value = String(view[key]); i.dataset.limit = key; l.append(i); grid.append(l); });
    const save = el('button', 'gorbus-ai-attach-button', 'Guardar límites'); save.type = 'button';
    const reset = el('button', 'gorbus-ai-attach-button is-quiet', 'Valores por defecto'); reset.type = 'button';
    const apply = (v) => API.setLimits({ maxFiles: v.maxFiles, maxFileBytes: v.maxFileKB * 1024, maxTotalBytes: v.maxTotalKB * 1024, maxZipBytes: v.maxZipMB * 1048576, warnTokens: v.warnTokens, hardTokens: v.hardTokens, maxZipEntries: DEFAULT_LIMITS.maxZipEntries, maxImageBytes: DEFAULT_LIMITS.maxImageBytes });
    save.addEventListener('click', () => { const v = {}; grid.querySelectorAll('input').forEach((i) => { v[i.dataset.limit] = Number(i.value) || limitView(DEFAULT_LIMITS)[i.dataset.limit]; }); apply(v); ui.setStatus('Límites guardados.'); });
    reset.addEventListener('click', () => { apply(limitView(DEFAULT_LIMITS)); grid.querySelectorAll('input').forEach((i) => { i.value = String(limitView(DEFAULT_LIMITS)[i.dataset.limit]); }); ui.setStatus('Límites restablecidos.'); });
    limitsPanel.append(grid, save, reset, el('p', 'gorbus-ai-limits-note', 'Los límites evitan consumir demasiada memoria y tokens. Solo se aplican a este navegador.'));
  });
  // drag & drop (files and folders)
  form.addEventListener('dragover', (ev) => { if (!ev.dataTransfer?.types?.includes('Files')) return; ev.preventDefault(); row.classList.add('is-drop-target'); });
  form.addEventListener('dragleave', (ev) => { if (!form.contains(ev.relatedTarget)) row.classList.remove('is-drop-target'); });
  form.addEventListener('drop', async (ev) => {
    if (!ev.dataTransfer?.types?.includes('Files')) return;
    ev.preventDefault(); ev.stopPropagation(); row.classList.remove('is-drop-target');
    const { sources, truncatedScan } = await readDropped(ev.dataTransfer, state.limits.maxFiles * 40);
    const res = await addSources(sources, 'arrastrar y soltar');
    if (truncatedScan) ui.setStatus('La carpeta tiene demasiados archivos; solo se examinó una parte. ' + status.textContent, true);
  });
  window.addEventListener('gorbus-ai-attachments-changed', render);
  render();
  return true;
}

// ---- confirmation before sending -----------------------------------------------------------------------------
function confirmDialog() {
  const all = entries(); const a = assessSend(all, state.limits);
  if (!all.length) return Promise.resolve(true);
  return new Promise((resolve) => {
    const prev = document.activeElement;
    const back = el('div', 'gorbus-ai-confirm-backdrop'); const box = el('div', 'gorbus-ai-confirm'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Archivos que se enviarán a Gorbus AI');
    box.append(el('h3', '', 'Revisa lo que vas a compartir'));
    const sending = all.filter((e) => e.selected && e.status === 'ok'); const notSent = all.filter((e) => !(e.selected && e.status === 'ok'));
    box.append(el('p', 'gorbus-ai-confirm-sub', sending.length ? `Gorbus AI recibirá ${sending.length} archivo(s) completos: ${formatBytes(a.textBytes)} (≈${a.tokens.toLocaleString('es')} tokens).` : 'No hay archivos seleccionados: solo se enviará tu mensaje.'));
    const ul = el('ul', 'gorbus-ai-confirm-list'); sending.slice(0, 80).forEach((e) => ul.append(el('li', '', `${e.path} — ${formatBytes(e.size)}`))); if (sending.length > 80) ul.append(el('li', '', `… y ${sending.length - 80} más`)); box.append(ul);
    if (notSent.length) { box.append(el('p', 'gorbus-ai-confirm-sub', 'No se enviarán (Gorbus AI será informado de que no los recibió):')); const u2 = el('ul', 'gorbus-ai-confirm-list is-muted'); notSent.slice(0, 30).forEach((e) => u2.append(el('li', '', `${e.path} — ${e.selected ? e.note || 'no procesable' : 'no seleccionado'}`))); box.append(u2); }
    a.messages.forEach((m) => box.append(el('p', 'gorbus-ai-confirm-warn', m)));
    const bar = el('div', 'gorbus-ai-confirm-actions'); const cancel = el('button', 'gorbus-ai-attach-button is-quiet', a.level === 'block' ? 'Volver y ajustar' : 'Cancelar'); cancel.type = 'button';
    const ok = el('button', 'gorbus-ai-attach-button is-primary', a.level === 'warn' ? 'Enviar de todos modos' : 'Enviar'); ok.type = 'button'; if (a.level === 'block') ok.hidden = true;
    bar.append(cancel, ok); box.append(bar); back.append(box); document.body.append(back);
    const done = (v) => { document.removeEventListener('keydown', onKey, true); back.remove(); prev?.focus?.(); resolve(v); };
    const onKey = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); done(false); } };
    document.addEventListener('keydown', onKey, true);
    cancel.addEventListener('click', () => done(false)); ok.addEventListener('click', () => done(true)); back.addEventListener('mousedown', (ev) => { if (ev.target === back) done(false); });
    (a.level === 'block' ? cancel : ok).focus();
  });
}

function installLiveStatus() {
  const header = document.querySelector('.gorbus-ai-code-head');
  if (!header || header.querySelector('#gorbusAiLiveStatus')) return;
  const badge = el('span', 'gorbus-ai-live-status'); badge.id = 'gorbusAiLiveStatus'; badge.setAttribute('aria-live', 'polite');
  const language = header.querySelector('.ai-code-language');
  if (language) language.insertAdjacentElement('beforebegin', badge); else header.appendChild(badge);
}
let lastCount = -1;
function start() {
  installAttachments(); installLiveStatus();
  const n = entries().length; if (n !== lastCount) { lastCount = n; emit(); } // picks up files pushed by legacy code (HTML port importer)
}
start();
let scheduled = false;
new MutationObserver(() => { if (scheduled) return; scheduled = true; requestAnimationFrame(() => { scheduled = false; start(); }); }).observe(document.documentElement, { childList: true, subtree: true });
export { API as GorbusAIAttachmentsAPI, classify, estimateTokens };
