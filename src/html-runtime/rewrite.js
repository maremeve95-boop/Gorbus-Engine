// Gorbus HTML Runtime — source rewriting.
//
// Goal: keep the game's original code. Classic scripts and inline classic scripts are NEVER modified.
// We only touch:
//   * URL attributes in the HTML markup and url()/@import in CSS (replaced by VFS placeholders that the
//     iframe loader resolves to blob: URLs it creates itself);
//   * ES modules: relative import/export specifiers become `vfs:<path>` (resolved through an import map),
//     `import(` goes through globalThis.__GE_IMPORT__ and `import.meta.url` becomes the virtual URL.
// Everything else is byte-for-byte identical to what the author wrote.

import { dirname, isExternalReference, isHtmlPath, isCssPath, isScriptPath, normalizePath, resolveReference, splitReference } from './vfs.js';

export const PLACEHOLDER = '\u2063';
export const VIRTUAL_ORIGIN = 'https://ge-game.invalid';

export const placeholder = (path, hash = '') => `${PLACEHOLDER}GEVFS:${encodeURIComponent(path)}${PLACEHOLDER}${hash}`;
export const moduleSpecifier = (path) => 'vfs:' + path.split('/').map(encodeURIComponent).join('/');
export const virtualUrl = (path) => VIRTUAL_ORIGIN + '/' + path.split('/').map(encodeURIComponent).join('/');

// ---------------------------------------------------------------------------------------------
// CSS
// ---------------------------------------------------------------------------------------------

export function rewriteCss(css, fromPath, has, refs = new Set(), missing = new Set()) {
  const swap = (ref) => {
    const path = resolveReference(ref.trim(), fromPath);
    if (path === null) return null;
    if (has(path)) { refs.add(path); return placeholder(path, splitReference(ref.trim()).hash); }
    missing.add(path);
    return null;
  };
  return css
    .replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s][^)]*?))\s*\)/gi, (match, a, b, c) => {
      const ref = a ?? b ?? c ?? '';
      const quote = a !== undefined ? '"' : b !== undefined ? "'" : '"';
      const replacement = swap(ref);
      return replacement ? `url(${quote}${replacement}${quote})` : match;
    })
    .replace(/@import\s+(["'])([^"']+)\1/gi, (match, quote, ref) => {
      const replacement = swap(ref);
      return replacement ? `@import ${quote}${replacement}${quote}` : match;
    });
}

// ---------------------------------------------------------------------------------------------
// JavaScript tokenizer (just enough to find import/export specifiers safely)
// ---------------------------------------------------------------------------------------------

const ID_START = /[A-Za-z_$\u0080-\uffff]/;
const ID_PART = /[A-Za-z0-9_$\u0080-\uffff]/;
const KEYWORDS_BEFORE_REGEX = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await', 'extends']);

function skipString(src, i) {
  const quote = src[i];
  let j = i + 1;
  while (j < src.length) {
    const c = src[j];
    if (c === '\\') { j += 2; continue; }
    if (c === quote) return j + 1;
    if (c === '\n' && quote !== '`') return j; // unterminated; let the real parser complain
    j++;
  }
  return j;
}
function skipTemplate(src, i) {
  let j = i + 1;
  while (j < src.length) {
    const c = src[j];
    if (c === '\\') { j += 2; continue; }
    if (c === '`') return j + 1;
    if (c === '$' && src[j + 1] === '{') { j = skipBalanced(src, j + 2); continue; }
    j++;
  }
  return j;
}
function skipBalanced(src, i) {
  let depth = 1;
  let j = i;
  while (j < src.length && depth > 0) {
    const c = src[j];
    if (c === '"' || c === "'") { j = skipString(src, j); continue; }
    if (c === '`') { j = skipTemplate(src, j); continue; }
    if (c === '/' && src[j + 1] === '/') { while (j < src.length && src[j] !== '\n') j++; continue; }
    if (c === '/' && src[j + 1] === '*') { const end = src.indexOf('*/', j + 2); j = end < 0 ? src.length : end + 2; continue; }
    if (c === '{') depth++;
    else if (c === '}') depth--;
    j++;
  }
  return j;
}
function skipRegex(src, i) {
  let j = i + 1;
  let inClass = false;
  while (j < src.length) {
    const c = src[j];
    if (c === '\\') { j += 2; continue; }
    if (c === '\n') return j;
    if (c === '[') inClass = true;
    else if (c === ']') inClass = false;
    else if (c === '/' && !inClass) { j++; while (j < src.length && ID_PART.test(src[j])) j++; return j; }
    j++;
  }
  return j;
}

export function tokenizeJs(src) {
  const tokens = [];
  const n = src.length;
  let i = 0;
  let prev = null;
  const push = (token) => { tokens.push(token); prev = token; };
  while (i < n) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\u00a0' || c === '\ufeff') { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { const end = src.indexOf('*/', i + 2); i = end < 0 ? n : end + 2; continue; }
    if (c === '"' || c === "'") { const end = skipString(src, i); push({ type: 'str', start: i, end, quote: c, value: src.slice(i + 1, end - 1) }); i = end; continue; }
    if (c === '`') { const end = skipTemplate(src, i); push({ type: 'tpl', start: i, end }); i = end; continue; }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      let j = i + 1;
      while (j < n && /[0-9A-Za-z_.]/.test(src[j])) j++;
      push({ type: 'num', start: i, end: j }); i = j; continue;
    }
    if (ID_START.test(c)) {
      let j = i + 1;
      while (j < n && ID_PART.test(src[j])) j++;
      push({ type: 'id', start: i, end: j, value: src.slice(i, j) }); i = j; continue;
    }
    if (c === '/') {
      const divisionBefore = prev && (prev.type === 'num' || prev.type === 'str' || prev.type === 'tpl' || (prev.type === 'id' && !KEYWORDS_BEFORE_REGEX.has(prev.value)) || (prev.type === 'punct' && (prev.value === ')' || prev.value === ']' || prev.value === '}')));
      if (!divisionBefore) { const end = skipRegex(src, i); push({ type: 'regex', start: i, end }); i = end; continue; }
    }
    push({ type: 'punct', start: i, end: i + 1, value: c });
    i++;
  }
  return tokens;
}

/**
 * Rewrites an ES module. `has(path)` tells whether a package file exists.
 * Returns { code, imports } where imports is the list of package paths this module depends on.
 */
export function rewriteModule(src, fromPath, has, missing = new Set()) {
  const tokens = tokenizeJs(src);
  const edits = [];
  const imports = [];
  const mapSpecifier = (token) => {
    const spec = token.value;
    if (!(spec.startsWith('./') || spec.startsWith('../') || spec.startsWith('/'))) return;
    const path = resolveReference(spec, fromPath);
    if (path === null) return;
    if (!has(path)) { missing.add(path); return; }
    imports.push(path);
    edits.push([token.start + 1, token.end - 1, moduleSpecifier(path)]);
  };
  const isPunct = (t, v) => t && t.type === 'punct' && t.value === v;
  const isId = (t, v) => t && t.type === 'id' && t.value === v;
  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k];
    if (t.type !== 'id') continue;
    if (isPunct(tokens[k - 1], '.')) continue; // obj.import / obj.export
    if (t.value === 'import') {
      const next = tokens[k + 1];
      if (isPunct(next, '(')) {
        edits.push([t.start, next.end, `globalThis.__GE_IMPORT__(${JSON.stringify(fromPath)},`]);
      } else if (isPunct(next, '.') && isId(tokens[k + 2], 'meta')) {
        if (isPunct(tokens[k + 3], '.') && isId(tokens[k + 4], 'url')) {
          edits.push([t.start, tokens[k + 4].end, JSON.stringify(virtualUrl(fromPath))]);
          k += 4;
        }
      } else if (next && next.type === 'str') {
        mapSpecifier(next);
      } else {
        for (let m = k + 1; m < tokens.length && m < k + 600; m++) {
          const u = tokens[m];
          if (isPunct(u, ';')) break;
          if (u.type === 'str' && isId(tokens[m - 1], 'from')) { mapSpecifier(u); break; }
        }
      }
    } else if (t.value === 'export') {
      const next = tokens[k + 1];
      if (isPunct(next, '*')) {
        for (let m = k + 2; m < k + 8 && m < tokens.length; m++) if (tokens[m].type === 'str' && isId(tokens[m - 1], 'from')) { mapSpecifier(tokens[m]); break; }
      } else if (isPunct(next, '{')) {
        let m = k + 2;
        while (m < tokens.length && !isPunct(tokens[m], '}')) m++;
        if (isId(tokens[m + 1], 'from') && tokens[m + 2]?.type === 'str') mapSpecifier(tokens[m + 2]);
      }
    }
  }
  if (!edits.length) return { code: src, imports };
  edits.sort((a, b) => b[0] - a[0]);
  let code = src;
  for (const [start, end, text] of edits) code = code.slice(0, start) + text + code.slice(end);
  return { code, imports };
}

/** Cheap check used to decide whether a .js file is an ES module even if no <script type=module> points at it. */
export function looksLikeModule(src) {
  return /^\s*(import\s*(?:[\w*{'"$]|\s)|export\s+(?:default|const|let|var|function|class|async|\*|\{))/m.test(src);
}

// ---------------------------------------------------------------------------------------------
// HTML
// ---------------------------------------------------------------------------------------------

const URL_ATTRS = {
  script: ['src'], link: ['href'], img: ['src', 'srcset'], source: ['src', 'srcset'], audio: ['src'], video: ['src', 'poster'], track: ['src'],
  embed: ['src'], object: ['data'], iframe: ['src'], input: ['src'], image: ['href', 'xlink:href'], use: ['href', 'xlink:href'], body: ['background'], frame: ['src'],
};
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title']);
const decodeAmp = (value) => value.replace(/&amp;/gi, '&');

function parseTag(html, start) {
  // html[start] === '<' and a letter follows
  let i = start + 1;
  const n = html.length;
  while (i < n && /[A-Za-z0-9:-]/.test(html[i])) i++;
  const name = html.slice(start + 1, i).toLowerCase();
  const attrs = [];
  for (;;) {
    while (i < n && /[\s/]/.test(html[i])) i++;
    if (i >= n) return { name, attrs, end: n, selfClosing: false };
    if (html[i] === '>') { i++; break; }
    const nameStart = i;
    while (i < n && !/[\s=>]/.test(html[i]) && !(html[i] === '/' && html[i + 1] === '>')) i++;
    const attrName = html.slice(nameStart, i).toLowerCase();
    while (i < n && /\s/.test(html[i])) i++;
    if (html[i] === '=') {
      i++;
      while (i < n && /\s/.test(html[i])) i++;
      const quote = html[i] === '"' || html[i] === "'" ? html[i] : '';
      let valueStart = i;
      if (quote) { valueStart = i + 1; i = html.indexOf(quote, valueStart); if (i < 0) i = n; }
      else { while (i < n && !/[\s>]/.test(html[i])) i++; }
      attrs.push({ name: attrName, start: valueStart, end: i, quote, value: html.slice(valueStart, i) });
      if (quote) i++;
    } else if (attrName) {
      attrs.push({ name: attrName, start: i, end: i, quote: '', value: null });
    }
  }
  return { name, attrs, end: i };
}

/**
 * Rewrites an HTML document. `ctx` = { path, has(path), injectHead?: string }.
 * Returns { html, moduleRoots, importMap, missing, refs }.
 */
export function rewriteHtml(html, ctx) {
  const { path: fromPath, has } = ctx;
  const refs = new Set();
  const missing = new Set();
  const moduleRoots = new Set();
  const importMap = { imports: {}, scopes: {} };
  const out = [];
  const n = html.length;
  let i = 0;
  let injected = false;
  const inject = () => { if (!injected) { injected = true; return ctx.injectHead || ''; } return ''; };

  const swapRef = (raw) => {
    const ref = decodeAmp(raw).trim();
    const path = resolveReference(ref, fromPath);
    if (path === null) return null;
    if (has(path)) { refs.add(path); return placeholder(path, splitReference(ref).hash); }
    missing.add(path);
    return null;
  };
  const rewriteAttrValue = (tag, attr) => {
    if (attr.value === null || attr.value === '') return null;
    if (attr.name === 'srcset') {
      const parts = attr.value.split(',').map((part) => {
        const trimmed = part.trim();
        if (!trimmed) return part;
        const [url, ...descriptor] = trimmed.split(/\s+/);
        const swapped = swapRef(url);
        return swapped ? [swapped, ...descriptor].join(' ') : part;
      });
      return parts.join(', ');
    }
    if (tag === 'link') return swapRef(attr.value);
    return swapRef(attr.value);
  };

  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt < 0) { out.push(html.slice(i)); break; }
    out.push(html.slice(i, lt));
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      const stop = end < 0 ? n : end + 3;
      out.push(html.slice(lt, stop)); i = stop; continue;
    }
    if (html[lt + 1] === '!' || html[lt + 1] === '?') {
      const end = html.indexOf('>', lt);
      const stop = end < 0 ? n : end + 1;
      out.push(html.slice(lt, stop)); i = stop; continue;
    }
    if (html[lt + 1] === '/') {
      const end = html.indexOf('>', lt);
      const stop = end < 0 ? n : end + 1;
      const closing = html.slice(lt, stop);
      if (/^<\/head\b/i.test(closing)) out.push(inject());
      out.push(closing); i = stop; continue;
    }
    if (!/[A-Za-z]/.test(html[lt + 1] || '')) { out.push('<'); i = lt + 1; continue; }

    const tag = parseTag(html, lt);
    const edits = [];
    const attrMap = Object.fromEntries(tag.attrs.map((a) => [a.name, a]));
    const type = (attrMap.type?.value || '').toLowerCase();
    let skipDefault = false;
    if (tag.name === 'base') skipDefault = true; // replaced by the runtime's virtual base
    for (const attr of tag.attrs) {
      if (attr.name === 'style' && attr.value) {
        const rewritten = rewriteCss(decodeAmp(attr.value), fromPath, has, refs, missing);
        if (rewritten !== decodeAmp(attr.value)) edits.push([attr.start, attr.end, rewritten]);
        continue;
      }
      const wanted = URL_ATTRS[tag.name];
      if (!wanted || !wanted.includes(attr.name)) continue;
      if (tag.name === 'link' && /\b(canonical|alternate|author|help|license|next|prev|search)\b/i.test(attrMap.rel?.value || '')) continue;
      if (tag.name === 'input' && (attrMap.type?.value || '').toLowerCase() !== 'image') continue;
      if (tag.name === 'script' && type === 'module' && attr.name === 'src') {
        const modulePath = resolveReference(decodeAmp(attr.value || ''), fromPath);
        if (modulePath && has(modulePath)) moduleRoots.add(modulePath);
      }
      if (tag.name === 'link' && /modulepreload/i.test(attrMap.rel?.value || '')) {
        const modulePath = resolveReference(decodeAmp(attr.value || ''), fromPath);
        if (modulePath && has(modulePath)) moduleRoots.add(modulePath);
      }
      const replacement = rewriteAttrValue(tag.name, attr);
      if (replacement !== null) edits.push([attr.start, attr.end, replacement]);
    }
    let tagText = html.slice(lt, tag.end);
    if (edits.length) {
      edits.sort((a, b) => b[0] - a[0]);
      for (const [start, end, text] of edits) tagText = tagText.slice(0, start - lt) + text + tagText.slice(end - lt);
    }
    if (skipDefault) tagText = '';
    if (tag.name === 'head' || (tag.name === 'html' && !/<head[\s>]/i.test(html))) {
      out.push(tagText, inject());
      if (tag.name === 'html' && !/<head[\s>]/i.test(html)) { /* head will be implied by the parser after our injection */ }
      i = tag.end; continue;
    }
    out.push(tagText);
    i = tag.end;

    if (RAW_TEXT.has(tag.name)) {
      const closeRe = new RegExp(`</${tag.name}\\b`, 'i');
      const rest = html.slice(i);
      const m = closeRe.exec(rest);
      const content = m ? rest.slice(0, m.index) : rest;
      let rewritten = content;
      if (tag.name === 'style') rewritten = rewriteCss(content, fromPath, has, refs, missing);
      else if (tag.name === 'script' && !attrMap.src) {
        if (type === 'module') {
          const result = rewriteModule(content, fromPath, has, missing);
          rewritten = result.code;
          result.imports.forEach((p) => moduleRoots.add(p));
        } else if (type === 'importmap') {
          try {
            const parsed = JSON.parse(content);
            const fix = (value) => {
              if (typeof value !== 'string') return value;
              const isDir = value.endsWith('/');
              const path = resolveReference(isDir ? value + '.' : value, fromPath);
              if (path === null) return value;
              if (isDir) return `vfsdir:${path ? path + '/' : ''}`;
              if (!has(path)) { missing.add(path); return value; }
              return moduleSpecifier(path);
            };
            for (const [k, v] of Object.entries(parsed.imports || {})) if (!(k in importMap.imports)) importMap.imports[k] = fix(v);
            for (const [scope, mappings] of Object.entries(parsed.scopes || {})) {
              importMap.scopes[scope] = importMap.scopes[scope] || {};
              for (const [k, v] of Object.entries(mappings)) importMap.scopes[scope][k] = fix(v);
            }
            // Merged into the single generated import map: drop the original element entirely (an empty one is invalid JSON).
            const closeEnd = m ? html.indexOf('>', i + m.index) : -1;
            out.pop();
            i = closeEnd < 0 ? n : closeEnd + 1;
            continue;
          } catch { /* leave a malformed import map alone */ }
        }
      }
      out.push(rewritten);
      i += content.length;
    }
  }
  let result = out.join('');
  if (!injected) {
    const head = inject();
    if (/<html[\s>]/i.test(result)) result = result.replace(/<html[^>]*>/i, (m) => m + head);
    else result = '<!doctype html><html><head>' + head + '</head><body>' + result + '</body></html>';
  }
  return { html: result, moduleRoots, importMap, missing, refs };
}

// ---------------------------------------------------------------------------------------------
// Bundle
// ---------------------------------------------------------------------------------------------

/**
 * Prepares everything the iframe loader needs. `pkg` is a GamePackage. Returns
 * { entry, html, importMap, files:[{path,mime,text?,data?}], missing:[...], warnings:[...] }.
 */
export function buildBundle(pkg, entry, options = {}) {
  if (!pkg.has(entry)) throw new Error(`No existe el archivo de entrada: ${entry}`);
  const has = (path) => pkg.has(path);
  const missing = new Set();
  const warnings = [...pkg.warnings];
  const entryResult = rewriteHtml(pkg.text(entry), { path: entry, has, injectHead: options.injectHead || '' });
  entryResult.missing.forEach((p) => missing.add(p));
  const moduleSet = new Set(entryResult.moduleRoots);
  const queue = [...moduleSet];
  const rewrittenModules = new Map();
  const processModule = (path) => {
    if (rewrittenModules.has(path)) return;
    const result = rewriteModule(pkg.text(path), path, has, missing);
    rewrittenModules.set(path, result.code);
    for (const dep of result.imports) if (!moduleSet.has(dep)) { moduleSet.add(dep); queue.push(dep); }
  };
  while (queue.length) { const next = queue.pop(); if (isScriptPath(next)) processModule(next); }

  const files = [];
  for (const path of pkg.paths()) {
    const file = pkg.get(path);
    if (path === entry) { files.push({ path, mime: file.mime, text: entryResult.html, role: 'entry' }); continue; }
    if (isHtmlPath(path)) {
      const result = rewriteHtml(pkg.text(path), { path, has });
      result.missing.forEach((p) => missing.add(p));
      files.push({ path, mime: 'text/html', text: result.html, role: 'html' });
    } else if (isCssPath(path)) {
      files.push({ path, mime: 'text/css', text: rewriteCss(pkg.text(path), path, has, new Set(), missing), role: 'css' });
    } else if (isScriptPath(path)) {
      if (!rewrittenModules.has(path) && looksLikeModule(pkg.text(path))) processModule(path);
      if (rewrittenModules.has(path)) files.push({ path, mime: 'text/javascript', text: rewrittenModules.get(path), role: 'module' });
      else files.push({ path, mime: 'text/javascript', data: file.data, role: 'script' });
    } else {
      files.push({ path, mime: file.mime, data: file.data, role: 'asset' });
    }
  }
  // Expand directory-prefix import map entries into explicit keys (import maps cannot chain through vfs:).
  const importMap = { imports: {}, scopes: entryResult.importMap.scopes };
  for (const [key, value] of Object.entries(entryResult.importMap.imports)) {
    if (typeof value === 'string' && value.startsWith('vfsdir:')) {
      const dir = value.slice(7);
      for (const f of files) if (f.path.startsWith(dir) && isScriptPath(f.path)) importMap.imports[key + f.path.slice(dir.length)] = moduleSpecifier(f.path);
    } else importMap.imports[key] = value;
  }
  for (const scope of Object.keys(importMap.scopes)) {
    for (const [k, v] of Object.entries(importMap.scopes[scope])) if (typeof v === 'string' && v.startsWith('vfsdir:')) delete importMap.scopes[scope][k];
  }
  const ignorable = (p) => /(favicon\.ico|\.map)$/i.test(p);
  return { entry, html: entryResult.html, importMap, files, missing: [...missing].filter((p) => !ignorable(p)).sort(), warnings, entryDir: dirname(entry) };
}

export { dirname, normalizePath, isExternalReference };
