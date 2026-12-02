// GE 3.4.0 — thumbnail glue for the project library (cards, capture button, custom image, persistence across save/import/export).
import { captureThreeViewport, thumbnailFromFile, putThumbnail, getThumbnail, deleteThumbnail, cachedThumbnail, defaultCoverUrl, isSafeThumbnail, reframeDataUrl } from './thumbnails.js';

const AUTO_REFRESH_MS = 5 * 60 * 1000;
const nextFrames = (n) => new Promise((ok) => { const step = () => (--n <= 0 ? ok() : requestAnimationFrame(step)); requestAnimationFrame(step); });
const idle = (fn) => (window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 200));

export function initGorbusThumbnails(bridge = {}) {
  if (window.GorbusThumbs?.initialised) return window.GorbusThumbs;
  const toast = bridge.toast || (() => {});
  const rerender = () => bridge.rerender?.();
  let pendingEmbedded = null;
  const inFlight = new Set();

  async function captureEditor() {
    const e = window.GorbusEngine; if (!e?.renderer || !e.scene || !e.camera) throw new Error('El visor aún no está listo.');
    const hidden = [];
    const hide = (o) => { if (o && o.visible) { hidden.push(o); o.visible = false; } };
    try { hide(e.grid); hide(e.axes); const helper = e.transform?.getHelper?.(); hide(helper); } catch { /* helpers are optional */ }
    try { return captureThreeViewport({ renderer: e.renderer, scene: e.scene, camera: e.camera, THREE: e.THREE }); }
    finally { hidden.forEach((o) => { o.visible = true; }); e.renderer.render(e.scene, e.camera); }
  }

  async function captureCurrent(id, { manual = false } = {}) {
    if (!id || inFlight.has(id)) return null; inFlight.add(id);
    try {
      await nextFrames(2);
      const shot = await captureEditor();
      await putThumbnail(id, shot.dataUrl, manual ? 'manual' : 'auto');
      rerender(); if (manual) toast('Miniatura generada desde el juego.');
      return shot;
    } catch (error) { if (manual) toast(String(error.message || error)); return null; }
    finally { inFlight.delete(id); }
  }

  const api = {
    initialised: true,
    thumbnailFor: (id) => cachedThumbnail(id)?.dataUrl || null,
    /** Called after every save: migrates the old localStorage cover, keeps embedded/custom images and refreshes only automatic ones. */
    async onProjectSaved({ id, legacy, embedded } = {}) {
      if (!id) return;
      const found = await getThumbnail(id);
      const incoming = isSafeThumbnail(embedded) ? embedded : pendingEmbedded; pendingEmbedded = null;
      if (!found && isSafeThumbnail(incoming)) { await putThumbnail(id, incoming, 'import'); rerender(); return; }
      if (!found && isSafeThumbnail(legacy)) { try { await putThumbnail(id, await reframeDataUrl(legacy), 'auto'); rerender(); } catch { /* ignore */ } }
      const rec = await getThumbnail(id);
      const stale = !rec || (rec.source === 'auto' && Date.now() - rec.updatedAt > AUTO_REFRESH_MS);
      if (stale && !window.GorbusEngine?.isPlaying) idle(() => captureCurrent(id));
    },
    noteLoadedScene(data) { pendingEmbedded = isSafeThumbnail(data?.thumbnail) ? data.thumbnail : null; },
    /** Returns the scene with the project's thumbnail embedded so downloaded .gorbus files keep their cover. */
    withThumbnail(scene, id) { const t = cachedThumbnail(id); return t ? { ...scene, thumbnail: t.dataUrl } : scene; },
    captureCurrent,
    async setCustom(id, file) { try { await putThumbnail(id, await thumbnailFromFile(file), 'custom'); rerender(); toast('Miniatura personalizada guardada.'); } catch (error) { toast(String(error.message || error)); } },
    async setFromDataUrl(id, dataUrl, source = 'manual') { await putThumbnail(id, await reframeDataUrl(dataUrl), source); rerender(); },
    remove: deleteThumbnail, get: getThumbnail,
    /** Library card (16:9 cover, name, open / edit / run and a menu with thumbnail actions). */
    renderCard(record, hooks = {}) {
      const card = document.createElement('article'); card.className = 'library-project-card ge34-card'; card.dataset.projectId = record.id;
      const cover = document.createElement('button'); cover.type = 'button'; cover.className = 'library-project-cover ge34-cover'; cover.title = 'Abrir ' + (record.name || 'proyecto');
      const img = document.createElement('img'); img.alt = 'Miniatura de ' + (record.name || 'proyecto'); img.decoding = 'async'; img.loading = 'lazy'; img.width = 640; img.height = 360;
      const mode = record.scene?.mode === '2d' ? '2d' : '3d';
      img.src = defaultCoverUrl(record.name || 'Proyecto', mode); img.classList.add('is-default');
      getThumbnail(record.id).then((rec) => {
        const src = rec?.dataUrl || (isSafeThumbnail(record.thumbnail) ? record.thumbnail : null);
        if (src) { img.src = src; img.classList.remove('is-default'); }
      }).catch(() => {});
      cover.append(img); const badge = document.createElement('span'); badge.className = 'ge34-mode-badge'; badge.textContent = mode.toUpperCase(); cover.append(badge);
      cover.addEventListener('click', () => hooks.open?.(record));
      const meta = document.createElement('div'); meta.className = 'library-project-meta';
      const title = document.createElement('strong'); title.textContent = record.name || 'Proyecto sin título'; title.title = title.textContent;
      const details = document.createElement('small'); details.textContent = (hooks.templateName || 'Proyecto') + ' · ' + (hooks.dateText || '');
      meta.append(title, details);
      const actions = document.createElement('div'); actions.className = 'library-project-actions ge34-actions';
      const mk = (label, cls, fn, tip) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; if (cls) b.className = cls; if (tip) b.title = tip; b.addEventListener('click', (ev) => { ev.stopPropagation(); fn(); }); return b; };
      const menu = document.createElement('details'); menu.className = 'ge34-menu';
      const summary = document.createElement('summary'); summary.textContent = '⋯'; summary.setAttribute('aria-label', 'Más acciones de ' + (record.name || 'proyecto')); menu.append(summary);
      const pop = document.createElement('div'); pop.className = 'ge34-menu-pop';
      const close = () => { menu.open = false; };
      pop.append(
        mk('Generar miniatura', '', async () => { close(); await hooks.open?.(record); await nextFrames(3); await captureCurrent(record.id, { manual: true }); }, 'Abre el proyecto y captura una nueva imagen del visor'),
        mk('Imagen personalizada…', '', () => { close(); window.__gorbusCoverTarget = record.id; document.getElementById('projectCoverInput')?.click(); }),
        mk('Quitar miniatura', '', async () => { close(); await deleteThumbnail(record.id); rerender(); }),
        mk(record.archived ? 'Restaurar' : 'Archivar', '', () => { close(); hooks.archive?.(record); }),
      );
      menu.append(pop);
      actions.append(mk('Abrir', 'is-primary', () => hooks.open?.(record)), mk('Editar', '', () => hooks.edit?.(record), 'Abre el proyecto en el editor de scripts'), mk('Ejecutar', '', () => hooks.run?.(record), 'Abre y ejecuta el juego'), menu);
      card.append(cover, meta, actions); return card;
    },
  };
  window.GorbusThumbs = api;
  document.addEventListener('click', (ev) => { document.querySelectorAll('.ge34-menu[open]').forEach((m) => { if (!m.contains(ev.target)) m.open = false; }); });
  return api;
}
