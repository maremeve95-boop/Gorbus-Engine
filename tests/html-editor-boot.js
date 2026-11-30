// Boots the HTML runtime UI against the real (patched) index.html DOM, with a minimal stand-in for the editor bridge.
import { initGorbusHTMLRuntime } from '/src/html-runtime/ui.js';
const $ = (id) => document.getElementById(id);
window.__log = [];
window.__enginePlaying = false;
const bridge = {
  version: '3.3.0',
  log: (m, t) => window.__log.push({ m, t: t || '' }),
  toast: (m) => { window.__toast = m; },
  openModal: (title, body, actions = []) => { $('modalTitle').textContent = title; $('modalBody').innerHTML = body; $('modalActions').innerHTML = ''; actions.forEach((a) => { const b = document.createElement('button'); b.textContent = a.label; b.className = a.primary ? 'primary' : ''; b.onclick = () => a.action(); $('modalActions').appendChild(b); }); $('modalBackdrop').classList.remove('hidden'); },
  closeModal: () => $('modalBackdrop').classList.add('hidden'),
  markDirty: () => { window.__dirty = true; },
  isEnginePlaying: () => window.__enginePlaying,
};
document.getElementById('gorbusIntro')?.remove();document.getElementById('startScreen')?.classList.add('hidden');document.getElementById('startScreen')?.setAttribute('style','display:none');document.querySelectorAll('.app-shell').forEach((el) => el.classList.remove('hidden'));
document.querySelector('#viewport').style.cssText = 'position:relative;width:720px;height:420px';
window.GorbusHTMLApi = initGorbusHTMLRuntime(bridge);
window.__booted = true;
