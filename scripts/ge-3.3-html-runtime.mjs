// GE 3.3.0 — patches that wire the HTML runtime (src/html-runtime/*) into the generated editor sources.
// Every patch is idempotent and throws if an anchor is missing or ambiguous, like the earlier release patches.
function replaceOnce(source, before, after, label) {
  const at = source.indexOf(before);
  if (at < 0 || source.indexOf(before, at + before.length) >= 0) throw new Error('GE 3.3.0 patch could not safely locate unique anchor: ' + label);
  return source.slice(0, at) + after + source.slice(at + before.length);
}

export function patchGE330Main(original) {
  let main = original;
  if (!main.includes("from './html-runtime/ui.js'")) {
    main = replaceOnce(main, "import { initGorbusV2Studio } from './gorbus-v2-studio.js';",
      "import { initGorbusV2Studio } from './gorbus-v2-studio.js';\nimport { initGorbusHTMLRuntime } from './html-runtime/ui.js';", 'html runtime import');
  }
  if (!main.includes('initGorbusHTMLRuntime({')) {
    const init = [
      'initGorbusHTMLRuntime({',
      "  version:'3.3.0',log,toast,openModal,closeModal,markDirty,",
      '  isEnginePlaying:()=>Boolean(isPlaying)',
      '});'
    ].join('\n');
    main = replaceOnce(main, 'installGE320StartScreen();\nrequestAnimationFrame(animate);', 'installGE320StartScreen();\n' + init + '\nrequestAnimationFrame(animate);', 'html runtime init');
  }
  if (!main.includes('htmlGames:window.GorbusHTML')) {
    main = replaceOnce(main, 'luauScript:scriptSource,files:projectFiles,', 'luauScript:scriptSource,files:projectFiles,htmlGames:window.GorbusHTML?.serializeRefs?.(),', 'scene serialization of html games');
  }
  if (!main.includes('GorbusHTML?.restoreRefs?.(data.htmlGames)')) {
    main = replaceOnce(main, "log('Escena abierta correctamente.','success');", "window.GorbusHTML?.restoreRefs?.(data.htmlGames);log('Escena abierta correctamente.','success');", 'scene restore of html games');
  }
  if (!main.includes('GorbusHTML?.restoreRefs?.([])')) {
    main = replaceOnce(main, "function newScene(){\n  if(!confirm('¿Crear una escena nueva? Los cambios no guardados se perderán.')) return;",
      "function newScene(){\n  if(!confirm('¿Crear una escena nueva? Los cambios no guardados se perderán.')) return;\n  window.GorbusHTML?.restoreRefs?.([]);", 'new scene resets html game');
  }
  if (!main.includes("label:'▶ Importar juego HTML...'")) {
    main = replaceOnce(main, "{label:'＋ Importar modelo 3D...',action:()=>$('modelFileInput').click()}],",
      "{label:'＋ Importar modelo 3D...',action:()=>$('modelFileInput').click()},{label:'▶ Importar juego HTML...',action:()=>window.GorbusHTML?.openImport?.()}],", 'file menu html import');
  }
  if (!main.includes('htmlSend:')) {
    main = replaceOnce(main, 'getPerformanceStatsJSON:()=>JSON.stringify(gorbusProfilerStats),',
      "getPerformanceStatsJSON:()=>JSON.stringify(gorbusProfilerStats),\n    htmlSend:(name,json)=>{window.GorbusHTML?.sendToGame?.(String(name),String(json??'null'));return Boolean(window.GorbusHTML?.isRunning?.());},\n    htmlPollEventsJSON:()=>window.GorbusHTML?.pollEventsJSON?.()||'[]',\n    htmlIsRunning:()=>Boolean(window.GorbusHTML?.isRunning?.()),",
      'luau html bridge');
  }
  if (!main.includes('Gorbus.htmlSend(')) {
    main = replaceOnce(main, '- Gorbus.getSceneObjectCount(): devuelve el número de objetos editables.',
      '- Gorbus.getSceneObjectCount(): devuelve el número de objetos editables.\n- Gorbus.htmlSend(name, json): envía un mensaje a un juego HTML en ejecución (el juego lo recibe con Gorbus.on(name, fn)).\n- Gorbus.htmlPollEventsJSON(): devuelve y vacía los eventos que el juego HTML emitió con Gorbus.emit(name, data).\n- Gorbus.htmlIsRunning(): indica si hay un juego HTML ejecutándose.', 'document html bridge');
  }
  main = main.replaceAll('Gorbus Engine 3.2.0 listo.', 'Gorbus Engine 3.3.0 listo.').replaceAll('-- Gorbus Engine 3.2.0 · First Person Explorer', '-- Gorbus Engine 3.3.0 · First Person Explorer');
  return main;
}

export function patchGE330HTML(original) {
  let html = original.replaceAll('3.2.0', '3.3.0');
  html = html.replace('editor 2D/3D con física Rapier, Luau, biblioteca de experiencias y plantillas.', 'editor 2D/3D con física Rapier, Luau, juegos HTML importables, biblioteca de experiencias y plantillas.');
  return html;
}
