// GE 3.4.0 — Gorbus AI attachments core. Pure ES module (no DOM): unit-tested in Node, used by src/gorbus-ai-attachments.js.
import { readZip, normalizePath } from '../html-runtime/vfs.js';

export const DEFAULT_LIMITS = Object.freeze({
  maxFiles: 60,                 // files that can be attached at once
  maxFileBytes: 512 * 1024,     // one text file
  maxTotalBytes: 2 * 1024 * 1024, // all text sent to the model
  maxImageBytes: 5 * 1024 * 1024,
  maxZipBytes: 25 * 1024 * 1024,  // uncompressed size accepted from one ZIP
  maxZipEntries: 1500,
  warnTokens: 60000,            // ask for confirmation above this estimate
  hardTokens: 250000,           // refuse to send above this estimate (user can deselect or raise the limit)
});
const LIMIT_KEYS = Object.keys(DEFAULT_LIMITS);
export const LIMITS_STORAGE_KEY = 'gorbus-ai-attachment-limits-v1';

export function normalizeLimits(input = {}) {
  const out = { ...DEFAULT_LIMITS };
  for (const key of LIMIT_KEYS) {
    const n = Number(input[key]);
    if (Number.isFinite(n) && n > 0) out[key] = Math.min(Math.round(n), key.endsWith('Bytes') ? 200 * 1024 * 1024 : 2_000_000);
  }
  return out;
}
export function loadLimits(storage) { try { return normalizeLimits(JSON.parse(storage?.getItem(LIMITS_STORAGE_KEY) || '{}')); } catch { return { ...DEFAULT_LIMITS }; } }
export function saveLimits(storage, limits) { try { storage?.setItem(LIMITS_STORAGE_KEY, JSON.stringify(normalizeLimits(limits))); return true; } catch { return false; } }

const TEXT_EXT = new Set(['js','mjs','cjs','jsx','ts','tsx','html','htm','css','scss','less','json','jsonc','md','mdx','txt','csv','tsv','xml','svg','yml','yaml','toml','ini','cfg','conf','env','py','go','rs','java','kt','c','h','cpp','hpp','cs','php','rb','swift','sql','sh','bash','zsh','ps1','lua','luau','glsl','vert','frag','wgsl','shader','vue','svelte','astro','gradle','properties','log','diff','patch','rst','tex','gitignore','editorconfig','dockerfile','makefile','tmx','obj','mtl']);
const IMAGE_EXT = new Set(['png','jpg','jpeg','gif','webp','bmp','avif']);
const IMAGE_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif' };
const IGNORED_DIR = /(^|\/)(node_modules|\.git|\.svn|\.hg|dist|build|out|target|\.next|\.nuxt|\.cache|\.vite|coverage|__pycache__|__MACOSX|\.idea|\.vscode)(\/|$)|(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini|package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/i;

export function extOf(name) {
  const base = String(name || '').split('/').pop().toLowerCase();
  if (['dockerfile', 'makefile'].includes(base)) return base;
  if (base.startsWith('.') && base.indexOf('.', 1) < 0) return base.slice(1); // .env, .gitignore
  const dot = base.lastIndexOf('.');
  return dot >= 0 ? base.slice(dot + 1) : '';
}
export function classify(name) {
  const ext = extOf(name);
  if (ext === 'gorbus') return { kind: 'gorbus', format: 'gorbus' };
  if (ext === 'zip') return { kind: 'zip', format: 'zip' };
  if (ext === 'pdf') return { kind: 'pdf', format: 'pdf' };
  if (IMAGE_EXT.has(ext)) return { kind: 'image', format: ext };
  if (TEXT_EXT.has(ext) || ext === '') return { kind: 'text', format: ext || 'txt' };
  return { kind: 'binary', format: ext };
}
export const isIgnoredPath = (path) => IGNORED_DIR.test(String(path || '').replace(/\\/g, '/'));
export const estimateTokens = (chars) => Math.ceil(Number(chars || 0) / 3.6);
export function formatBytes(n) { n = Number(n) || 0; return n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB' : (n / 1048576).toFixed(1) + ' MB'; }

/** What the configured model can really receive. Unknown models are treated as text-only on purpose. */
export function modelCapabilities(modelId) {
  const id = String(modelId || '').toLowerCase();
  const vision = /(claude|gpt-4o|gpt-4\.1|gpt-5|gemini|pixtral|llava|qwen.*vl|llama-?3\.2.*vision)/.test(id);
  const pdf = /(claude|gemini)/.test(id);
  return { text: true, image: vision, pdf, label: modelId || 'modelo desconocido' };
}

let nextId = 1;
const newId = () => 'att-' + Date.now().toString(36) + '-' + (nextId++);

function decodeText(bytes) {
  const probe = bytes.subarray(0, Math.min(bytes.length, 8192));
  for (let i = 0; i < probe.length; i++) if (probe[i] === 0) return null; // NUL byte → binary
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return null; }
}

/** Pre-scans a ZIP central directory (without inflating anything) to refuse bombs before extraction. */
export function scanZip(bytes, limits) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('no es un ZIP válido');
  const total = view.getUint16(eocd + 10, true); let cursor = view.getUint32(eocd + 16, true);
  if (total > limits.maxZipEntries) throw new Error(`contiene ${total} entradas (límite ${limits.maxZipEntries})`);
  let declared = 0;
  for (let n = 0; n < total; n++) {
    if (cursor + 46 > bytes.length || view.getUint32(cursor, true) !== 0x02014b50) throw new Error('directorio central dañado');
    declared += view.getUint32(cursor + 24, true);
    if (declared > limits.maxZipBytes) throw new Error(`se expande a más de ${formatBytes(limits.maxZipBytes)} (límite de extracción)`);
    cursor += 46 + view.getUint16(cursor + 28, true) + view.getUint16(cursor + 30, true) + view.getUint16(cursor + 32, true);
  }
  return { entries: total, declaredBytes: declared };
}

const GORBUS_OBJECT_LIMIT = 300;
/** Interprets the real .gorbus structure (GorbusScene JSON) into readable entries. Base64 model data is never sent. */
export function parseGorbusProject(text, fileName = 'proyecto.gorbus') {
  let data;
  try { data = typeof text === 'string' ? JSON.parse(text) : text; } catch (error) { throw new Error('JSON no válido: ' + (error?.message || error)); }
  if (!data || data.format !== 'GorbusScene' || !Array.isArray(data.objects)) throw new Error('no tiene el formato GorbusScene (faltan «format» u «objects»)');
  const base = String(fileName).replace(/\.gorbus$/i, '') || 'proyecto';
  const lines = [];
  const f = (n) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : n);
  const vec = (v) => (Array.isArray(v) ? '(' + v.map(f).join(', ') + ')' : '—');
  lines.push(`# Proyecto Gorbus: ${data.project || base}`, '', `- Formato: GorbusScene v${data.version ?? '?'} · creado con ${data.createdWith || 'Gorbus Engine'}`, `- Modo: ${String(data.mode || '3d').toUpperCase()} · lenguaje de scripts: ${data.scriptLanguage || 'Luau'}`, `- Objetos: ${data.objects.length}`);
  const scripts = data.files && typeof data.files === 'object' ? Object.keys(data.files) : [];
  lines.push(`- Scripts: ${scripts.length ? scripts.join(', ') : 'ninguno'}`);
  if (Array.isArray(data.htmlGames) && data.htmlGames.length) lines.push(`- Juegos HTML referenciados: ${data.htmlGames.length}`);
  lines.push('', '## Objetos', '| Nombre | Tipo | Posición | Rotación | Escala | Física | Componentes | Script |', '|---|---|---|---|---|---|---|---|');
  let modelBytes = 0;
  data.objects.slice(0, GORBUS_OBJECT_LIMIT).forEach((o) => {
    const phys = o?.physics ? `${o.physics.type || 'cuerpo'}${o.physics.friction != null ? ' fr=' + f(o.physics.friction) : ''}` : '—';
    const model = o?.kind === 'MODEL' ? ` [modelo ${o.modelFilename || ''}, ${formatBytes(Math.round(String(o.modelData || '').length * 0.75))}, datos binarios omitidos]` : '';
    if (o?.kind === 'MODEL') modelBytes += Math.round(String(o.modelData || '').length * 0.75);
    lines.push(`| ${String(o?.name ?? '?').replace(/\|/g, '/')}${model} | ${o?.kind || ''}/${o?.type || ''}${o?.prefabType ? ' (' + o.prefabType + ')' : ''} | ${vec(o?.position)} | ${vec(o?.rotation)} | ${vec(o?.scale)} | ${phys} | ${(o?.components || []).join(', ') || '—'} | ${o?.scriptPath || '—'} |`);
  });
  if (data.objects.length > GORBUS_OBJECT_LIMIT) lines.push('', `… ${data.objects.length - GORBUS_OBJECT_LIMIT} objetos más no listados.`);
  if (modelBytes) lines.push('', `Los modelos 3D embebidos (${formatBytes(modelBytes)}) no se incluyen: son datos binarios en base64.`);
  const entries = [{ path: `${base}/proyecto-resumen.md`, text: lines.join('\n'), format: 'md', derived: true, note: 'Resumen generado desde la estructura del .gorbus' }];
  const main = typeof data.luauScript === 'string' ? data.luauScript : data.files?.['main.luau'];
  if (typeof main === 'string' && main.trim()) entries.push({ path: `${base}/scripts/main.luau`, text: main, format: 'luau', derived: true });
  for (const [path, content] of Object.entries(data.files || {})) {
    if (path === 'main.luau' || typeof content !== 'string') continue;
    const clean = normalizePath(path);
    if (clean === null || clean === '') continue; // unsafe path inside the project
    entries.push({ path: `${base}/scripts/${clean}`, text: content, format: clean.split('.').pop().toLowerCase() || 'luau', derived: true });
  }
  return { entries, stats: { objects: data.objects.length, scripts: scripts.length, mode: data.mode || '3d', project: data.project || base } };
}

/**
 * Turns sources into attachment entries. A source is { path, size, bytes(): Promise<Uint8Array> }.
 * Returns { added, rejected, ignored, warnings }. Nothing is silently dropped: every skip has a reason.
 */
export async function ingestSources(sources, existing, limits, caps, origin = 'archivo') {
  const result = { added: [], rejected: [], ignored: 0, warnings: [] };
  const taken = new Set(existing.map((e) => e.path));
  const sum = () => existing.concat(result.added).filter((e) => e.kind === 'text').reduce((s, e) => s + e.size, 0);
  const count = () => existing.length + result.added.length;
  const reject = (name, reason) => result.rejected.push({ name, reason });
  const push = (entry) => {
    if (count() >= limits.maxFiles) { reject(entry.path, `se alcanzó el máximo de ${limits.maxFiles} archivos`); return; }
    if (entry.kind === 'text' && sum() + entry.size > limits.maxTotalBytes) { reject(entry.path, `superaría el total de ${formatBytes(limits.maxTotalBytes)} (límite configurable)`); return; }
    let path = entry.path;
    if (taken.has(path)) { const sameContent = existing.concat(result.added).find((e) => e.path === path && e.size === entry.size); if (sameContent) return; let i = 2; while (taken.has(`${path} (${i})`)) i++; path = `${path} (${i})`; }
    taken.add(path); result.added.push({ ...entry, path, name: path.split('/').pop() });
  };
  const text = (path, bytes, o = {}) => {
    const decoded = decodeText(bytes);
    if (decoded === null) { reject(path, 'no es texto UTF-8 legible (parece binario)'); return; }
    if (bytes.byteLength > limits.maxFileBytes) { reject(path, `pesa ${formatBytes(bytes.byteLength)} y el límite por archivo es ${formatBytes(limits.maxFileBytes)}`); return; }
    push({ id: newId(), path, kind: 'text', format: o.format || extOf(path) || 'txt', size: bytes.byteLength, content: decoded, selected: true, status: 'ok', origin: o.origin || origin, derived: Boolean(o.derived), note: o.note || '' });
  };
  const handle = async (src, depth, originLabel) => {
    const path = String(src.path || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!path) return;
    if (isIgnoredPath(path)) { result.ignored++; return; }
    const { kind, format } = classify(path);
    if (kind === 'binary') { reject(path, `formato .${format || '?'} no procesable por Gorbus AI`); return; }
    if (kind === 'image' || kind === 'pdf') {
      const can = kind === 'image' ? caps.image : caps.pdf;
      const size = src.size;
      if (can && kind === 'image' && size > limits.maxImageBytes) { reject(path, `la imagen pesa ${formatBytes(size)} (límite ${formatBytes(limits.maxImageBytes)})`); return; }
      const entry = { id: newId(), path, kind, format, size, selected: can, status: can ? 'ok' : 'unsupported', origin: originLabel, note: can ? '' : `El modelo actual (${caps.label}) solo procesa texto: este archivo NO se enviará.` };
      if (can) { const b = await src.bytes(); entry.bytes = b; entry.mime = kind === 'image' ? IMAGE_MIME[format] : 'application/pdf'; }
      push(entry); return;
    }
    let bytes;
    try { bytes = await src.bytes(); } catch (error) { reject(path, 'no se pudo leer: ' + (error?.message || error)); return; }
    if (kind === 'zip') {
      if (depth > 0) { reject(path, 'ZIP dentro de otro ZIP: no se extrae (seguridad)'); return; }
      try { scanZip(bytes, limits); } catch (error) { reject(path, 'ZIP rechazado: ' + error.message); return; }
      let pkg;
      try { pkg = await readZip(bytes, path); } catch (error) { reject(path, 'ZIP rechazado: ' + (error?.message || error)); return; }
      for (const w of pkg.warnings) result.warnings.push(`${path}: ${w}`);
      const unsafe = pkg.warnings.filter((w) => /seguridad/i.test(w)).length;
      if (unsafe) result.warnings.push(`${path}: se omitieron ${unsafe} entrada(s) con ruta peligrosa (ZIP Slip).`);
      for (const inner of pkg.paths()) {
        const label = `${path.split('/').pop()}:`;
        await handle({ path: `${path.replace(/\.zip$/i, '')}/${inner}`, size: pkg.get(inner).data.byteLength, bytes: async () => pkg.get(inner).data }, depth + 1, 'zip ' + label.slice(0, -1));
      }
      return;
    }
    if (kind === 'gorbus') {
      try {
        const parsed = parseGorbusProject(decodeText(bytes) ?? '', path.split('/').pop());
        for (const e of parsed.entries) text(e.path, new TextEncoder().encode(e.text), { format: e.format, derived: true, note: e.note, origin: '.gorbus' });
      } catch (error) { reject(path, 'proyecto .gorbus no válido: ' + (error?.message || error)); }
      return;
    }
    text(path, bytes, { origin: originLabel });
  };
  for (const src of sources) await handle(src, 0, origin);
  return result;
}

/** Evaluates the selected entries against the limits before sending. */
export function assessSend(entries, limits) {
  const chosen = entries.filter((e) => e.selected && e.status === 'ok');
  const textBytes = chosen.filter((e) => e.kind === 'text').reduce((s, e) => s + e.size, 0);
  const tokens = estimateTokens(textBytes);
  const messages = []; let level = 'ok';
  if (tokens > limits.hardTokens) { level = 'block'; messages.push(`Los archivos seleccionados suman unos ${tokens.toLocaleString('es')} tokens y superan el máximo de ${limits.hardTokens.toLocaleString('es')}. Deselecciona archivos o aumenta el límite.`); }
  else if (tokens > limits.warnTokens) { level = 'warn'; messages.push(`Estás a punto de enviar unos ${tokens.toLocaleString('es')} tokens (${formatBytes(textBytes)}). Consume mucho contexto y puede ser lento o fallar.`); }
  const skipped = entries.filter((e) => e.selected && e.status !== 'ok');
  if (skipped.length) messages.push(`${skipped.length} archivo(s) no se enviarán porque el modelo no puede procesarlos.`);
  return { level, tokens, textBytes, count: chosen.length, messages };
}

const escapeMarker = (s) => String(s).replace(/<<<(END_)?GORBUS_FILE/g, '<<<$1GORBUS_FILE_ESCAPED');
/** Builds what actually reaches the model: delimited files + an explicit manifest of what was NOT received. */
export function buildPayload(entries) {
  const chosen = entries.filter((e) => e.selected && e.status === 'ok' && e.kind === 'text');
  const media = entries.filter((e) => e.selected && e.status === 'ok' && (e.kind === 'image' || e.kind === 'pdf') && e.bytes);
  const attachments = chosen.map((e, i) => {
    const header = `<<<GORBUS_FILE index=${i + 1}/${chosen.length} path="${String(e.path).replace(/"/g, "'")}" format="${e.format}" bytes=${e.size}${e.derived ? ' derived="true"' : ''}>>>`;
    return { name: e.path, type: e.format, size: e.size, truncated: false, content: `${header}\n${escapeMarker(e.content)}\n<<<END_GORBUS_FILE path="${String(e.path).replace(/"/g, "'")}">>>` };
  });
  const notReceived = entries.filter((e) => !(e.selected && e.status === 'ok')).map((e) => ({ name: e.path, reason: !e.selected ? 'el usuario no lo seleccionó' : e.note || 'no procesable' }));
  return { attachments, media, notReceived, files: attachments.length + media.length, bytes: chosen.reduce((s, e) => s + e.size, 0) };
}
