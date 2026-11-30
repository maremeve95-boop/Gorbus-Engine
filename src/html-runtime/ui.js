// Gorbus HTML Runtime — editor integration (panel, import flow, project library, Play/Pause/Stop, public API).
import { HtmlGameHost } from './host.js';
import { packageFromFiles, packageFromDataTransfer, writeZip } from './vfs.js';
import { saveGame, listGames, loadGame, deleteGame, loadSaves, applySaveEvent, flushSaves, clearSaves, updateGameMeta } from './store.js';
import { HTML_RUNTIME_CSS } from './styles.js';

const $ = (id) => document.getElementById(id);
const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const formatBytes = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
const SIZES = { free: null, '16:9': [16, 9], '4:3': [4, 3], '1:1': [1, 1], '9:16': [9, 16] };

export function initGorbusHTMLRuntime(bridge = {}) {
  if (window.GorbusHTML?.initialised) return window.GorbusHTML;
  const log = bridge.log || ((m, t) => console.log(t || 'info', m));
  const toast = bridge.toast || (() => {});
  const version = bridge.version || '3.3.0';
  const style = document.createElement('style'); style.id = 'geHtmlRuntimeStyles'; style.textContent = HTML_RUNTIME_CSS; document.head.appendChild(style);

  let games = [];
  let activeId = null;
  let activeMeta = null;
  let saves = { local: {} };
  let aspect = 'free';
  let fps = 0;
  let coverTimer = null;
  let panel = null, stage = null, refs = {};
  const emitted = [];
  const listeners = new Map();

  const host = new HtmlGameHost({ container: document.createElement('div'), onEvent: onHostEvent });

  // ------------------------------------------------------------------------------------------------ panel -----------
  function ensurePanel() {
    if (panel) return panel;
    const viewport = $('viewport'); if (!viewport) return null;
    panel = document.createElement('div'); panel.id = 'geHtmlPanel'; panel.className = 'ge-html-panel hidden';
    panel.innerHTML = '<div class="ge-html-bar">' +
      '<span class="ge-title" id="geHtmlTitle">Juego HTML</span><span class="ge-chip" id="geHtmlState">detenido</span><span class="ge-chip" id="geHtmlFps">— FPS</span>' +
      '<button type="button" id="geHtmlRun" title="Ejecutar / reiniciar">▶ Ejecutar</button><button type="button" id="geHtmlPause" title="Pausar / continuar" disabled>Ⅱ</button><button type="button" id="geHtmlStop" title="Detener" disabled>■</button>' +
      '<span class="ge-html-spacer"></span>' +
      '<button type="button" id="geHtmlMute" title="Silenciar">🔊</button><input type="range" id="geHtmlVol" min="0" max="100" value="100" title="Volumen">' +
      '<select id="geHtmlAspect" title="Proporción de pantalla"><option value="free">Libre</option><option value="16:9">16:9</option><option value="4:3">4:3</option><option value="1:1">1:1</option><option value="9:16">9:16 móvil</option></select>' +
      '<select id="geHtmlTouch" title="Controles táctiles"><option value="auto">Táctil: auto</option><option value="off">Táctil: no</option><option value="wasd">Táctil: WASD</option><option value="arrows">Táctil: flechas</option></select>' +
      '<button type="button" id="geHtmlFull" title="Pantalla completa">⛶</button><button type="button" id="geHtmlShot" title="Capturar imagen">📷</button>' +
      '<button type="button" id="geHtmlZip" title="Exportar paquete .zip">⇩ .zip</button><button type="button" id="geHtmlSettings" title="Ajustes del juego">⚙</button><button type="button" id="geHtmlClose" title="Cerrar panel">✕</button></div>' +
      '<div class="ge-html-stage" id="geHtmlStage"><div class="ge-html-empty" id="geHtmlEmpty">Importa un juego HTML (archivo .html, carpeta o .zip) y se ejecutará aquí con su código original.<br><button type="button" id="geHtmlImportInline">＋ Importar juego HTML</button></div></div>';
    viewport.appendChild(panel);
    stage = $('geHtmlStage'); host.container = stage;
    refs = { title: $('geHtmlTitle'), state: $('geHtmlState'), fps: $('geHtmlFps'), run: $('geHtmlRun'), pause: $('geHtmlPause'), stop: $('geHtmlStop'), mute: $('geHtmlMute'), vol: $('geHtmlVol'), empty: $('geHtmlEmpty') };
    refs.run.onclick = () => runActive();
    refs.pause.onclick = () => host.togglePause();
    refs.stop.onclick = () => stopGame();
    refs.mute.onclick = () => { host.setAudio({ muted: !host.settings.muted }); refreshAudio(); };
    refs.vol.oninput = () => { host.setAudio({ volume: Number(refs.vol.value) / 100, muted: false }); refreshAudio(); };
    $('geHtmlAspect').onchange = (e) => { aspect = e.target.value; fitStage(); };
    $('geHtmlTouch').onchange = (e) => { host.setTouchControls(e.target.value); persistSettings({ touchControls: e.target.value }); };
    $('geHtmlFull').onclick = () => host.requestFullscreen();
    $('geHtmlShot').onclick = () => screenshotDownload();
    $('geHtmlZip').onclick = () => exportZip();
    $('geHtmlSettings').onclick = () => openSettings();
    $('geHtmlClose').onclick = () => closePanel();
    $('geHtmlImportInline').onclick = () => openImport();
    new ResizeObserver(fitStage).observe(stage);
    return panel;
  }
  function fitStage() {
    if (!stage) return;
    const ratio = SIZES[aspect]; const frame = stage.querySelector('.ge-html-frame');
    stage.classList.toggle('fixed', !!ratio);
    if (!ratio) { stage.style.removeProperty('--ge-w'); stage.style.removeProperty('--ge-h'); return; }
    const w = stage.clientWidth, h = stage.clientHeight; let fw = w, fh = (w * ratio[1]) / ratio[0];
    if (fh > h) { fh = h; fw = (h * ratio[0]) / ratio[1]; }
    stage.style.setProperty('--ge-w', Math.floor(fw) + 'px'); stage.style.setProperty('--ge-h', Math.floor(fh) + 'px');
    void frame;
  }
  function showPanel() { ensurePanel()?.classList.remove('hidden'); }
  function closePanel() { stopGame(); panel?.classList.add('hidden'); }
  const panelOpen = () => !!panel && !panel.classList.contains('hidden');
  function refreshAudio() { if (!refs.mute) return; refs.mute.textContent = host.settings.muted || host.settings.volume === 0 ? '🔇' : '🔊'; }
  function refreshState() {
    if (!refs.state) return;
    const map = { idle: ['detenido', ''], loading: ['cargando…', 'run'], running: ['en ejecución', 'run'], paused: ['en pausa', 'pause'], error: ['error', 'err'] };
    const [label, cls] = map[host.state] || map.idle;
    refs.state.textContent = label; refs.state.className = 'ge-chip ' + cls;
    refs.run.textContent = host.running ? '⟳ Reiniciar' : '▶ Ejecutar'; refs.run.disabled = !activeId;
    refs.pause.disabled = !(host.state === 'running' || host.state === 'paused'); refs.pause.textContent = host.state === 'paused' ? '▶' : 'Ⅱ';
    refs.stop.disabled = !host.running;
    refs.empty.style.display = host.iframe ? 'none' : '';
    // Let the engine toolbar act as transport for the HTML game while it runs.
    const engineBusy = bridge.isEnginePlaying?.();
    if (!engineBusy) {
      const p = $('playBtn'), pa = $('pauseBtn'), st = $('stopBtn');
      if (p) { p.classList.toggle('playing', host.running); p.innerHTML = host.running ? '<span>●</span> Playing' : '<span>▶</span> Play'; }
      if (pa) pa.disabled = !(host.state === 'running' || host.state === 'paused');
      if (st) st.disabled = !host.running;
    }
    renderList();
  }

  // ------------------------------------------------------------------------------------------------ events ----------
  function onHostEvent(event) {
    switch (event.type) {
      case 'state': refreshState(); break;
      case 'console': log('[HTML] ' + event.text, event.level === 'error' ? 'error' : event.level === 'warn' ? 'error' : ''); break;
      case 'error': log('[HTML] ' + event.message + (event.source ? ` (${event.source}:${event.line})` : ''), 'error'); break;
      case 'stats': fps = event.fps; if (refs.fps) refs.fps.textContent = event.fps + ' FPS'; if (event.title && refs.title && activeMeta) refs.title.textContent = activeMeta.name + ' — ' + event.title; break;
      case 'storage': if (activeId) applySaveEvent(activeId, saves, event); break;
      case 'emit': emitted.push({ name: event.name, data: event.data, t: Date.now() }); if (emitted.length > 200) emitted.shift(); (listeners.get(event.name) || []).forEach((fn) => fn(event.data)); window.dispatchEvent(new CustomEvent('gorbus:html-emit', { detail: event })); break;
      case 'entry': if (activeMeta) { activeMeta.entry = event.entry; } break;
      case 'dom-ready': scheduleCover(); break;
    }
    if (event.type === 'state') {
      if (event.state === 'running') host.setAudio({}); }
  }
  function scheduleCover() {
    clearTimeout(coverTimer);
    if (!activeId || activeMeta?.cover) return;
    const id = activeId;
    coverTimer = setTimeout(async () => { try { const shot = await host.capture(320); if (id === activeId) { activeMeta.cover = shot.dataUrl; await updateGameMeta(id, { cover: shot.dataUrl }); refreshList(); } } catch { /* no canvas */ } }, 3000);
  }

  // ------------------------------------------------------------------------------------------------ library ---------
  async function refreshList() { games = await listGames(); renderList(); }
  function renderList() {
    const container = $('geHtmlGames'); if (!container) return;
    container.innerHTML = '<h4>JUEGOS HTML</h4>' + (games.length ? '' : '<div class="ge-none">Aún no hay juegos HTML importados.</div>');
    for (const game of games) {
      const row = document.createElement('div'); row.className = 'ge-html-game' + (game.id === activeId ? ' active' : '');
      row.innerHTML = (game.cover ? `<img src="${game.cover}" alt="" width="40" height="28" style="object-fit:cover;border-radius:4px">` : '<span>▣</span>') + `<strong title="${esc(game.name)}">${esc(game.name)}</strong><small>${game.fileCount} arch. · ${formatBytes(game.size)}</small>` +
        '<button type="button" data-act="run">▶</button><button type="button" data-act="del" title="Eliminar">🗑</button>';
      row.querySelector('[data-act=run]').onclick = () => openGame(game.id);
      row.querySelector('[data-act=del]').onclick = () => confirmDelete(game);
      container.appendChild(row);
    }
  }
  function mountLibrarySection() {
    const content = $('projectContent'); if (!content || $('geHtmlGames')) return;
    const section = document.createElement('div'); section.id = 'geHtmlGames'; section.className = 'ge-html-games';
    content.appendChild(section);
    const actions = content.querySelector('.project-actions');
    if (actions && !$('geHtmlImportBtn')) { const b = document.createElement('button'); b.id = 'geHtmlImportBtn'; b.type = 'button'; b.textContent = '▶ Importar juego HTML'; b.onclick = () => openImport(); actions.appendChild(b); }
  }
  function mountToolbox() {
    const grid = $('toolboxGrid'); if (!grid || $('geHtmlToolboxItem')) return;
    const b = document.createElement('button'); b.className = 'toolbox-item'; b.id = 'geHtmlToolboxItem'; b.type = 'button'; b.dataset.toolboxCategory = 'assets'; b.dataset.toolboxLabel = 'Juego HTML';
    b.innerHTML = '<span class="toolbox-preview preview-model">&lt;/&gt;</span><strong>Juego HTML</strong><small>HTML / ZIP</small>';
    b.onclick = () => openImport(); grid.appendChild(b);
  }

  // ------------------------------------------------------------------------------------------------ import ----------
  let fileInput = null, folderInput = null;
  function ensureInputs() {
    if (fileInput) return;
    fileInput = document.createElement('input'); fileInput.type = 'file'; fileInput.multiple = true; fileInput.hidden = true; fileInput.accept = '.html,.htm,.zip,.js,.mjs,.css,.json,image/*,audio/*,video/*,font/*,.wasm,.glb,.gltf,.bin,.txt,.xml,.svg';
    folderInput = document.createElement('input'); folderInput.type = 'file'; folderInput.hidden = true; folderInput.setAttribute('webkitdirectory', ''); folderInput.setAttribute('directory', '');
    for (const input of [fileInput, folderInput]) { input.addEventListener('change', async () => { const files = [...input.files]; input.value = ''; if (files.length) await importFiles(files); }); document.body.appendChild(input); }
  }
  function openImport() {
    ensureInputs(); showPanel();
    if (!bridge.openModal) { fileInput.click(); return; }
    bridge.openModal('Importar juego HTML', '<div class="ge-html-form"><div class="ge-note">Se ejecuta con su HTML, CSS y JavaScript originales dentro de un entorno aislado (sandbox). Elige cómo traerlo:</div></div>', [
      { label: 'Archivo(s) o .zip…', primary: true, action: () => { bridge.closeModal?.(); fileInput.click(); } },
      { label: 'Carpeta…', action: () => { bridge.closeModal?.(); folderInput.click(); } },
      { label: 'Cancelar', action: () => bridge.closeModal?.() },
    ]);
  }
  async function importFiles(files) { try { await confirmImport(await packageFromFiles(files)); } catch (error) { log('No se pudo importar el juego HTML: ' + (error.message || error), 'error'); toast('No se pudo importar: ' + (error.message || error)); } }
  async function importDataTransfer(dt) { try { await confirmImport(await packageFromDataTransfer(dt)); } catch (error) { log('No se pudo importar el juego HTML: ' + (error.message || error), 'error'); toast('No se pudo importar: ' + (error.message || error)); } }

  function confirmImport(pkg) {
    const candidates = pkg.entryCandidates();
    if (!candidates.length) throw new Error('El paquete no contiene ningún archivo .html.');
    showPanel();
    const run = async () => {
      const name = ($('geImpName')?.value || pkg.name).trim() || 'Juego HTML';
      const settings = { allowNetwork: $('geImpNet')?.checked !== false, sameOrigin: !!$('geImpCompat')?.checked, touchControls: 'auto' };
      if (settings.sameOrigin && !confirm('El modo compatibilidad elimina el aislamiento: el juego podrá leer los datos del editor. Úsalo solo con juegos de confianza. ¿Continuar?')) return;
      bridge.closeModal?.();
      const meta = await saveGame({ name, entry: $('geImpEntry')?.value || candidates[0], settings }, pkg);
      await refreshList(); bridge.markDirty?.();
      log(`Juego HTML importado: ${name} · ${pkg.fileCount} archivos · ${formatBytes(pkg.totalBytes)}`, 'success');
      pkg.warnings.forEach((w) => log('[HTML] ' + w, 'error'));
      await openGame(meta.id);
    };
    if (!bridge.openModal) return run();
    const body = '<div class="ge-html-form">' +
      `<label>Nombre <input type="text" id="geImpName" value="${esc(pkg.name)}"></label>` +
      `<label>Archivo de entrada <select id="geImpEntry">${candidates.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select></label>` +
      '<label><input type="checkbox" id="geImpNet" checked> Permitir red externa (CDN, APIs)</label>' +
      '<label><input type="checkbox" id="geImpCompat"> Modo compatibilidad (IndexedDB) <span class="ge-warn">— sin aislamiento</span></label>' +
      `<div class="ge-note">${pkg.fileCount} archivos · ${formatBytes(pkg.totalBytes)}. El código original no se modifica: solo se resuelven rutas de recursos y especificadores de módulos ES.</div></div>`;
    bridge.openModal('Importar juego HTML', body, [{ label: 'Importar y ejecutar', primary: true, action: run }, { label: 'Cancelar', action: () => bridge.closeModal?.() }]);
  }

  // ------------------------------------------------------------------------------------------------ running ----------
  async function openGame(id) {
    const loaded = await loadGame(id);
    if (!loaded) { toast('No se encontró ese juego en la biblioteca.'); return; }
    host.stop(true);
    activeId = id; activeMeta = loaded.meta; host.pkg = loaded.pkg; host.entry = loaded.meta.entry;
    saves = await loadSaves(id);
    showPanel(); refs.title.textContent = loaded.meta.name; $('geHtmlTouch').value = loaded.meta.settings?.touchControls || 'auto';
    await runActive();
  }
  async function runActive() {
    if (bridge.isEnginePlaying?.()) { toast('Detén el Play de la escena antes de ejecutar el juego HTML.'); return; }
    if (!activeId || !host.pkg) { openImport(); return; }
    showPanel();
    try {
      await host.run(host.pkg, { entry: activeMeta.entry, settings: { ...activeMeta.settings, volume: host.settings.volume, muted: host.settings.muted }, storage: saves });
      fitStage(); refreshAudio(); refreshState();
    } catch (error) { log('No se pudo ejecutar el juego HTML: ' + (error.message || error), 'error'); toast('No se pudo ejecutar: ' + (error.message || error)); refreshState(); }
  }
  function stopGame() { clearTimeout(coverTimer); if (activeId) flushSaves(activeId, saves); host.stop(); refreshState(); }
  async function persistSettings(patch) { if (!activeMeta) return; activeMeta.settings = { ...activeMeta.settings, ...patch }; await updateGameMeta(activeId, { settings: activeMeta.settings }); }
  function confirmDelete(game) {
    const doDelete = async () => { bridge.closeModal?.(); if (game.id === activeId) { stopGame(); activeId = null; activeMeta = null; host.pkg = null; } await deleteGame(game.id); await refreshList(); bridge.markDirty?.(); log(`Juego HTML eliminado: ${game.name}`, 'success'); refreshState(); };
    if (!bridge.openModal) return doDelete();
    bridge.openModal('Eliminar juego HTML', `<div class="ge-html-form"><div class="ge-note">Se borrará «${esc(game.name)}» y sus datos guardados de este navegador. Esta acción no se puede deshacer.</div></div>`, [{ label: 'Eliminar', primary: true, action: doDelete }, { label: 'Cancelar', action: () => bridge.closeModal?.() }]);
  }
  function openSettings() {
    if (!activeMeta) return;
    const s = activeMeta.settings || {};
    const keys = Object.keys(saves.local).filter((k) => !k.startsWith('__gorbus:'));
    const body = '<div class="ge-html-form">' +
      `<label><input type="checkbox" id="geSetNet" ${s.allowNetwork !== false ? 'checked' : ''}> Permitir red externa (desactívalo para probar sin conexión)</label>` +
      `<label><input type="checkbox" id="geSetCompat" ${s.sameOrigin ? 'checked' : ''}> Modo compatibilidad (IndexedDB) <span class="ge-warn">— sin aislamiento</span></label>` +
      `<div class="ge-note">Datos guardados por el juego (localStorage): ${Object.keys(saves.local).length} clave(s)${keys.length ? ': ' + esc(keys.slice(0, 6).join(', ')) : ''}.</div></div>`;
    bridge.openModal?.('Ajustes: ' + activeMeta.name, body, [
      { label: 'Aplicar y reiniciar', primary: true, action: async () => { const net = $('geSetNet').checked, compat = $('geSetCompat').checked; if (compat && !s.sameOrigin && !confirm('El modo compatibilidad elimina el aislamiento. ¿Continuar?')) return; bridge.closeModal?.(); await persistSettings({ allowNetwork: net, sameOrigin: compat }); runActive(); } },
      { label: 'Borrar datos guardados', action: async () => { bridge.closeModal?.(); saves = { local: {} }; await clearSaves(activeId); toast('Datos guardados borrados.'); if (host.running) runActive(); } },
      { label: 'Cerrar', action: () => bridge.closeModal?.() },
    ]);
  }
  function download(blob, filename) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1500); }
  const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'juego-html';
  async function exportZip() {
    if (!host.pkg) { toast('No hay ningún juego cargado.'); return; }
    const bytes = await writeZip(host.pkg); download(new Blob([bytes], { type: 'application/zip' }), slug(activeMeta?.name || 'juego-html') + '.zip'); toast('Paquete exportado con los archivos originales.');
  }
  async function screenshotDownload() {
    try { const shot = await host.capture(1280); const blob = await (await fetch(shot.dataUrl)).blob(); download(blob, slug(activeMeta?.name || 'juego') + '.jpg'); toast('Captura guardada.'); }
    catch (error) { toast('No se pudo capturar: ' + (error.message || error)); }
  }

  // ------------------------------------------------------------------------------------- engine integration --------
  document.addEventListener('click', (event) => {
    const target = event.target.closest?.('#playBtn, #pauseBtn, #stopBtn'); if (!target) return;
    if (bridge.isEnginePlaying?.()) return;
    if (target.id === 'playBtn' && panelOpen() && activeId && !host.running) { event.stopImmediatePropagation(); event.preventDefault(); runActive(); }
    else if (target.id === 'playBtn' && host.running) { event.stopImmediatePropagation(); event.preventDefault(); }
    else if (target.id === 'pauseBtn' && host.running) { event.stopImmediatePropagation(); event.preventDefault(); host.togglePause(); }
    else if (target.id === 'stopBtn' && host.running) { event.stopImmediatePropagation(); event.preventDefault(); stopGame(); }
  }, true);
  window.addEventListener('keydown', (event) => {
    if (!host.running || !panelOpen()) return;
    const tag = event.target?.tagName; if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    event.stopImmediatePropagation();
  }, true);
  const viewport = $('viewport');
  viewport?.addEventListener('drop', (event) => {
    const items = [...(event.dataTransfer?.items || [])];
    const wants = items.some((item) => { const entry = item.webkitGetAsEntry?.(); return entry?.isDirectory || /\.(html?|zip)$/i.test(entry?.name || item.getAsFile?.()?.name || ''); });
    if (!wants) return;
    event.preventDefault(); event.stopImmediatePropagation(); $('dropHint')?.classList.add('hidden');
    importDataTransfer(event.dataTransfer);
  }, true);

  mountLibrarySection(); mountToolbox(); ensurePanel(); refreshList();

  const api = {
    initialised: true, version, host,
    openImport, importFiles, importDataTransfer, openGame, stop: stopGame, restart: () => runActive(),
    pause: () => host.pause(), resume: () => host.resume(), capture: (w) => host.capture(w),
    isRunning: () => host.running, isPanelOpen: panelOpen, games: () => games.slice(), activeId: () => activeId,
    sendToGame: (name, json) => { let data = json; try { data = JSON.parse(json); } catch { /* keep as string */ } host.sendMessage(name, data); },
    pollEventsJSON: () => JSON.stringify(emitted.splice(0, emitted.length)),
    onGameEvent: (name, fn) => { listeners.set(name, [...(listeners.get(name) || []), fn]); },
    serializeRefs: () => (activeMeta ? [{ id: activeMeta.id, name: activeMeta.name, entry: activeMeta.entry }] : undefined),
    restoreRefs: async (list) => {
      if (host.running) stopGame();
      activeId = null; activeMeta = null; host.pkg = null;
      const first = Array.isArray(list) ? list[0] : null;
      if (first?.id) {
        const found = (await listGames()).find((g) => g.id === first.id);
        if (found) { const loaded = await loadGame(first.id); activeId = first.id; activeMeta = loaded.meta; host.pkg = loaded.pkg; saves = await loadSaves(first.id); showPanel(); refs.title.textContent = loaded.meta.name; }
        else log(`El proyecto usa el juego HTML «${first.name}», que no está en la biblioteca de este navegador. Impórtalo de nuevo o abre el .zip original.`, 'error');
      }
      refreshState();
    },
    flush: () => (activeId ? flushSaves(activeId, saves) : Promise.resolve()),
  };
  window.GorbusHTML = api;
  refreshState();
  return api;
}
