function replaceOnce(source, before, after, label) {
  const first = source.indexOf(before);
  if (first < 0 || source.indexOf(before, first + before.length) >= 0) {
    throw new Error(`GE 2.1.0 patch could not safely locate unique anchor: ${label}`);
  }
  return source.slice(0, first) + after + source.slice(first + before.length);
}

function replaceIfPresent(source, before, after, label) {
  if (!source.includes(before)) return source;
  return replaceOnce(source, before, after, label);
}

function replaceLastOnce(source, before, after, label) {
  const first = source.lastIndexOf(before);
  if (first < 0) throw new Error(`GE 2.1.0 patch could not locate anchor: ${label}`);
  return source.slice(0, first) + after + source.slice(first + before.length);
}
function replaceFirstOnce(source, before, after, label) {
  const first = source.indexOf(before);
  if (first < 0) throw new Error(`GE 2.1.0 patch could not locate anchor: ${label}`);
  return source.slice(0, first) + after + source.slice(first + before.length);
}

const releaseHelpers = String.raw`let activeScriptPath = 'main.luau';
let webPreviewFrame = null;
let projectThumbnailBusy = false;
const gorbusECS = new Map();
let gorbusEntitySequence = 0;
let gorbusAnimationStartTime = 0;

function isSafeProjectFilePath(path) {
  if (typeof path !== 'string' || path.length > 180 || path.startsWith('/') || path.includes('..') || path.includes('\\')) return false;
  return path === 'main.luau'
    || /^Scripts\/[A-Za-z0-9_-][A-Za-z0-9._/-]*\.luau$/i.test(path)
    || /^Web\/[A-Za-z0-9_-][A-Za-z0-9._/-]*\.(html?|css|js|json)$/i.test(path);
}

function escapeScriptHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}

function highlightGorbusCode(source) {
  const tokens = String(source).split(/(--[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:local|function|end|if|then|else|elseif|for|while|do|return|true|false|nil|and|or|not|repeat|until|break|continue|type|export|as)\b|\b(?:number|string|boolean|any|Vector3)\b|\b\d+(?:\.\d+)?\b)/gi);
  return tokens.map(token => {
    if (/^--/.test(token)) return '<span class="syntax-comment">' + escapeScriptHtml(token) + '</span>';
    if (/^("|')/.test(token)) return '<span class="syntax-string">' + escapeScriptHtml(token) + '</span>';
    if (/^(local|function|end|if|then|else|elseif|for|while|do|return|true|false|nil|and|or|not|repeat|until|break|continue|type|export|as)$/i.test(token)) return '<span class="syntax-keyword">' + escapeScriptHtml(token) + '</span>';
    if (/^(number|string|boolean|any|Vector3)$/i.test(token)) return '<span class="syntax-type">' + escapeScriptHtml(token) + '</span>';
    if (/^\d/.test(token)) return '<span class="syntax-number">' + escapeScriptHtml(token) + '</span>';
    return escapeScriptHtml(token);
  }).join('') + '\n';
}

function refreshScriptWindow() {
  const editor = document.getElementById('luaEditor');
  const tabs = document.getElementById('scriptDocumentTabs');
  if (!editor || !tabs) return;
  const paths = Object.keys(projectFiles).filter(isSafeProjectFilePath).sort((a,b) => a === 'main.luau' ? -1 : b === 'main.luau' ? 1 : a.localeCompare(b));
  if (!paths.includes('main.luau')) paths.unshift('main.luau');
  tabs.innerHTML = '';
  for (const path of paths) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'script-document-tab' + (path === activeScriptPath ? ' active' : '');
    button.textContent = path.split('/').pop();
    button.title = path;
    button.addEventListener('click', () => activateProjectFile(path));
    tabs.appendChild(button);
  }
  const add = document.createElement('button');
  add.type = 'button'; add.className = 'script-document-add'; add.textContent = '+'; add.title = 'Nuevo archivo de script';
  add.addEventListener('click', createProjectScriptWindow); tabs.appendChild(add);
  const fileLabel = document.getElementById('scriptWindowFileName');
  if (fileLabel) fileLabel.textContent = activeScriptPath;
  const resetButton=document.getElementById('scriptResetBtn');if(resetButton)resetButton.disabled=activeScriptPath!=='main.luau';
  updateScriptWindowDecorations();
}

function updateScriptWindowDecorations() {
  const editor = document.getElementById('luaEditor');
  if (!editor) return;
  const highlight = document.getElementById('luaHighlight');
  const lineNumbers = document.getElementById('luaLineNumbers');
  const source = editor.value || '';
  if (highlight) highlight.innerHTML = highlightGorbusCode(source);
  if (lineNumbers) lineNumbers.textContent = Array.from({length:Math.max(1, source.split('\n').length)},(_,i)=>String(i+1)).join('\\n');
  if (highlight) { highlight.scrollTop = editor.scrollTop; highlight.scrollLeft = editor.scrollLeft; }
  if (lineNumbers) lineNumbers.scrollTop = editor.scrollTop;
}

function saveActiveProjectFile() {
  const editor = document.getElementById('luaEditor');
  if (!editor || !isSafeProjectFilePath(activeScriptPath)) return;
  projectFiles[activeScriptPath] = editor.value;
  if (activeScriptPath === 'main.luau') scriptSource = editor.value;
}

function activateProjectFile(path) {
  if (!isSafeProjectFilePath(path) || typeof projectFiles[path] !== 'string') return false;
  saveActiveProjectFile(); activeScriptPath = path;
  const editor = document.getElementById('luaEditor');
  if (!editor) return false;
  editor.value = projectFiles[path];
  editor.dataset.language = path.endsWith('.luau') ? 'luau' : path.split('.').pop();
  if (path === 'main.luau') scriptSource = editor.value;
  const status = document.getElementById('luaStatus');
  if (status) status.textContent = (path.endsWith('.luau') ? 'Luau' : path.split('.').pop().toUpperCase()) + ' · ' + path;
  refreshScriptWindow(); editor.scrollTop = 0; editor.setSelectionRange(0,0); updateScriptWindowDecorations();
  return true;
}

function createProjectScriptWindow() {
  const body = '<label class="modal-note" for="newScriptPath">Ruta del archivo (ej. Scripts/Player.luau o Web/index.html)</label><input id="newScriptPath" class="modal-input" maxlength="120" value="Scripts/NewScript.luau">';
  openModal('Nueva ventana de código', body, [
    {label:'Cancelar',action:closeModal},
    {label:'Crear archivo',primary:true,action:()=>{
      const path = document.getElementById('newScriptPath')?.value?.trim();
      if (!isSafeProjectFilePath(path) || path === 'main.luau') { toast('Ruta no válida. Usa Scripts/*.luau o Web/*.html, *.css, *.js.'); return; }
      if (Object.prototype.hasOwnProperty.call(projectFiles,path)) { toast('Ya existe un archivo con esa ruta.'); return; }
      projectFiles[path] = path.endsWith('.html') ? '<!doctype html>\n<html lang="es">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>Mi interfaz</title>\n</head>\n<body>\n<h1>Mi interfaz Gorbus</h1>\n</body>\n</html>\n' : path.endsWith('.css') ? '/* Estilos de la interfaz del juego */\n' : path.endsWith('.js') ? '// Lógica de la interfaz web\n' : '--!strict\n-- Script individual de Gorbus\n\nfunction onStart()\n    Gorbus.log("Script listo")\nend\n\nfunction onUpdate(dt: number)\nend\n';
      closeModal(); activateProjectFile(path); markDirty(); toast('Ventana creada: ' + path);
    }}
  ]);
}

function captureProjectThumbnail() {
  try {
    renderer.render(scene,camera);
    const source = renderer.domElement;
    const canvas = document.createElement('canvas'); canvas.width=480; canvas.height=270;
    const context=canvas.getContext('2d'); if(!context) return null;
    const ratio=Math.min(canvas.width/source.width,canvas.height/source.height);
    const width=Math.max(1,Math.round(source.width*ratio)),height=Math.max(1,Math.round(source.height*ratio));
    context.fillStyle='#11151d';context.fillRect(0,0,canvas.width,canvas.height);
    context.drawImage(source,(canvas.width-width)/2,(canvas.height-height)/2,width,height);
    return canvas.toDataURL('image/jpeg',.68);
  } catch { return null; }
}

function setProjectCoverFromFile(projectRecordId,file) {
  if (!file || !['image/png','image/jpeg'].includes(file.type)) { toast('La portada solo admite PNG o JPG.'); return; }
  if (file.size > 4 * 1024 * 1024) { toast('La imagen supera el límite de 4 MB.'); return; }
  const reader=new FileReader();
  reader.onload=()=>{
    const image=new Image();
    image.onload=()=>{
      const canvas=document.createElement('canvas');canvas.width=480;canvas.height=270;
      const ctx=canvas.getContext('2d');if(!ctx){toast('No se pudo procesar la imagen.');return;}
      const scale=Math.min(canvas.width/image.width,canvas.height/image.height);
      const w=image.width*scale,h=image.height*scale;
      ctx.fillStyle='#11151d';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,(canvas.width-w)/2,(canvas.height-h)/2,w,h);
      const records=getProjectRecords();const record=records.find(item=>item.id===projectRecordId);if(!record)return;
      record.thumbnail=canvas.toDataURL('image/jpeg',.72);
      try{localStorage.setItem(PROJECTS_KEY,JSON.stringify(records));renderGorbusProjectLibrary();toast('Portada personalizada guardada.');}
      catch{toast('No hay espacio local suficiente para guardar esa portada.');}
    };
    image.onerror=()=>toast('No se pudo leer la imagen de portada.');image.src=String(reader.result||'');
  };
  reader.onerror=()=>toast('No se pudo leer el archivo de imagen.');reader.readAsDataURL(file);
}

function renderProjectLibraryCard(record) {
  const safeCover = typeof record.thumbnail === 'string' && /^data:image\/(?:jpeg|png);base64,/i.test(record.thumbnail) ? record.thumbnail : '';
  const art = templateCatalog[record.template]?.art || 'art-baseplate';
  const card=document.createElement('article');card.className='library-project-card';
  const cover=document.createElement('button');cover.type='button';cover.className='library-project-cover';cover.title='Abrir '+(record.name||'proyecto');
  if(safeCover){const img=document.createElement('img');img.src=safeCover;img.alt='Captura de '+(record.name||'proyecto');cover.appendChild(img);}else{const artNode=document.createElement('div');artNode.className='recent-card-art '+art;artNode.innerHTML='<span class="art-cube"></span><span class="art-platform"></span><span class="art-sun"></span>';cover.appendChild(artNode);}
  cover.addEventListener('click',()=>openProjectRecord(record));
  const meta=document.createElement('div');meta.className='library-project-meta';
  const title=document.createElement('strong');title.textContent=record.name||'Proyecto sin título';
  const details=document.createElement('small');details.textContent=(templateCatalog[record.template]?.name||'Proyecto')+' · '+formatProjectDate(record.updatedAt);
  meta.append(title,details);
  const actions=document.createElement('div');actions.className='library-project-actions';
  const coverButton=document.createElement('button');coverButton.type='button';coverButton.textContent='Portada';coverButton.title='Elegir imagen PNG/JPG';coverButton.addEventListener('click',()=>{window.__gorbusCoverTarget=record.id;document.getElementById('projectCoverInput')?.click();});
  const archive=document.createElement('button');archive.type='button';archive.textContent=record.archived?'Restaurar':'Archivar';archive.addEventListener('click',()=>{const list=getProjectRecords();const target=list.find(item=>item.id===record.id);if(target){target.archived=!target.archived;localStorage.setItem(PROJECTS_KEY,JSON.stringify(list));renderGorbusProjectLibrary();}});
  actions.append(coverButton,archive);card.append(cover,meta,actions);return card;
}

function renderGorbusProjectLibrary() {
  const records=getProjectRecords().sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0));
  const active=records.filter(record=>!record.archived), archived=records.filter(record=>record.archived);
  const render=(id,list,empty)=>{const target=document.getElementById(id);if(!target)return;target.innerHTML='';if(!list.length){const node=document.createElement('div');node.className='recent-empty';node.innerHTML='<span>▣</span><strong>'+empty+'</strong><small>Los proyectos se guardan en este navegador.</small>';target.appendChild(node);return;}list.forEach(record=>target.appendChild(renderProjectLibraryCard(record)));};
  render('recentProjectGrid',active.slice(0,4),'Aún no hay proyectos');
  render('allProjectGrid',active,'No hay proyectos todavía');
  render('recentAllProjectGrid',active.slice(0,12),'No hay proyectos recientes');
  render('archiveProjectGrid',archived,'El archivo está vacío');
  const count=document.getElementById('homeArchiveCount');if(count)count.textContent=String(archived.length);
  const query=(document.getElementById('projectLibrarySearch')?.value||'').trim().toLowerCase();
  if(query){const filtered=active.filter(record=>(record.name||'').toLowerCase().includes(query));render('allProjectGrid',filtered,'No hay resultados para esa búsqueda.');}
}

function switchReleaseHomeTab(tab) {
  const valid=['home','projects','templates','recent','archive'];
  if(!valid.includes(tab))tab='home';
  ['home','projects','templates','recent','archive'].forEach(name=>{
    const view=document.getElementById('homeView'+name[0].toUpperCase()+name.slice(1));
    if(view)view.classList.toggle('hidden',name!==tab);
  });
  document.querySelectorAll('[data-home-tab]').forEach(button=>button.classList.toggle('active',button.dataset.homeTab===tab));
  renderGorbusProjectLibrary();
}

function showProjectWebPreview() {
  const html=projectFiles['Web/index.html'];
  if(typeof html!=='string'){toast('No existe Web/index.html. Pídele a Gorbus AI que prepare la interfaz web.');return false;}
  webPreviewFrame?.remove();
  let documentHtml=html;
  const css=projectFiles['Web/styles.css']||projectFiles['Web/style.css']||'';
  const js=projectFiles['Web/main.js']||projectFiles['Web/script.js']||'';
  if(css){documentHtml=documentHtml.replace(/<link\b[^>]*href=["'][^"']+\.css[^"']*["'][^>]*>/gi,'');documentHtml=documentHtml.replace(/<\/head>/i,'<style>'+css.replace(/<\/style/gi,'<\\/style')+'</style></head>');}
  if(js){documentHtml=documentHtml.replace(/<script\b[^>]*src=["'][^"']+\.js[^"']*["'][^>]*>\s*<\/script>/gi,'');documentHtml=documentHtml.replace(/<\/body>/i,'<script>'+js.replace(/<\/script/gi,'<\\/script')+'</script></body>');}
  const csp="<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data: blob:; style-src 'unsafe-inline' data:; script-src 'unsafe-inline' blob:; font-src data:; connect-src 'none'; media-src data: blob:\">";
  documentHtml=documentHtml.replace(/<head[^>]*>/i,match=>match+csp);
  const frame=document.createElement('iframe');frame.id='gorbusWebPreviewFrame';frame.title='Vista previa HTML del proyecto';frame.setAttribute('sandbox','allow-scripts allow-pointer-lock');frame.srcdoc=documentHtml;
  const view=document.getElementById('viewport');if(!view)return false;
  const close=document.createElement('button');close.type='button';close.className='gorbus-web-preview-close';close.textContent='Cerrar vista web ×';close.addEventListener('click',()=>{frame.remove();close.remove();webPreviewFrame=null;});
  view.append(frame,close);webPreviewFrame=frame;return true;
}

function ensureWebUIProjectFiles() {
  if (typeof projectFiles['Web/index.html'] !== 'string') {
    projectFiles['Web/index.html'] = '<!doctype html>\n<html lang="es">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>Gorbus UI</title>\n<link rel="stylesheet" href="styles.css">\n</head>\n<body>\n<main id="gorbus-ui-root" class="gorbus-ui-root">\n  <header class="ui-header"><span class="ui-brand">GORBUS</span><span class="ui-status">INTERFAZ DE JUEGO</span></header>\n  <section class="ui-content"><h1>Tu interfaz empieza aquí</h1><p>Usa el constructor de componentes para añadir elementos.</p></section>\n</main>\n<script src="main.js"></script>\n</body>\n</html>\n';
  }
  if (typeof projectFiles['Web/styles.css'] !== 'string') {
    projectFiles['Web/styles.css'] = ':root{color-scheme:dark;font-family:Inter,system-ui,sans-serif;--ui-accent:#8b78ff;--ui-panel:#171d29;--ui-text:#edf0f7;--ui-muted:#98a5b8}\n*{box-sizing:border-box}body{margin:0;min-height:100vh;background:radial-gradient(circle at 75% 0,#272342,#0c111a 55%);color:var(--ui-text)}.gorbus-ui-root{width:min(1100px,100%);min-height:100vh;margin:auto;padding:clamp(16px,4vw,36px)}.ui-header{display:flex;justify-content:space-between;align-items:center;padding:15px 18px;border:1px solid #ffffff20;border-radius:12px;background:#111824cc}.ui-brand{font-weight:900;letter-spacing:.22em;color:#b9adff}.ui-status{font-size:10px;letter-spacing:.16em;color:var(--ui-muted)}.ui-content{margin-top:24px;padding:clamp(18px,4vw,32px);border:1px solid #ffffff1c;border-radius:16px;background:linear-gradient(140deg,#1b2433ed,#121824e8);box-shadow:0 18px 48px #0005}.ui-content h1{margin-top:0;font-size:clamp(24px,5vw,40px)}.ui-content p{color:var(--ui-muted);line-height:1.7}.gorbus-ui-button{padding:11px 17px;border:1px solid #9a8cff;border-radius:8px;background:linear-gradient(135deg,#7664dd,#5142a6);color:#fff;font:700 13px system-ui;cursor:pointer;box-shadow:0 7px 22px #6354ca44}.gorbus-ui-panel{margin:12px 0;padding:16px;border:1px solid #ffffff21;border-radius:12px;background:var(--ui-panel)}.gorbus-ui-image{display:grid;place-items:center;min-height:140px;border:1px dashed #737d90;border-radius:10px;color:var(--ui-muted);background:#0d121c}.gorbus-ui-progress{height:10px;overflow:hidden;border-radius:20px;background:#30394a}.gorbus-ui-progress span{display:block;width:65%;height:100%;border-radius:20px;background:linear-gradient(90deg,#6e5ad1,#9b8cff)}@media(max-width:620px){.gorbus-ui-root{padding:12px}.ui-header{align-items:flex-start;gap:8px;flex-direction:column}.ui-content{margin-top:14px}}\n';
  }
  if (typeof projectFiles['Web/main.js'] !== 'string') {
    projectFiles['Web/main.js'] = "document.querySelectorAll('[data-gorbus-action]').forEach(button=>button.addEventListener('click',()=>{const action=button.dataset.gorbusAction;document.dispatchEvent(new CustomEvent('gorbus-ui-action',{detail:{action}}));}));\n";
  }
}

function addWebUIComponent(kind,label) {
  ensureWebUIProjectFiles();
  const safeLabel=escapeScriptHtml(String(label||'Nuevo componente').slice(0,48));
  const ids={button:'gorbus-button',panel:'gorbus-panel',image:'gorbus-image',progress:'gorbus-progress',heading:'gorbus-heading'};
  if(!Object.prototype.hasOwnProperty.call(ids,kind))return false;
  const blocks={
    button:'<button class="gorbus-ui-button" type="button" data-gorbus-action="custom">'+safeLabel+'</button>',
    panel:'<section class="gorbus-ui-panel"><strong>'+safeLabel+'</strong><p>Contenido del panel</p></section>',
    image:'<div class="gorbus-ui-image" role="img" aria-label="'+safeLabel+'">'+safeLabel+' · sustituye por tu imagen</div>',
    progress:'<div class="gorbus-ui-progress" role="progressbar" aria-valuenow="65" aria-valuemin="0" aria-valuemax="100"><span></span></div>',
    heading:'<h2 class="gorbus-ui-heading">'+safeLabel+'</h2>'
  };
  let html=projectFiles['Web/index.html'];
  if(!html.includes('id="gorbus-ui-root"')){
    if(/<body[^>]*>/i.test(html))html=html.replace(/<body[^>]*>/i,match=>match+'\n<main id="gorbus-ui-root" class="gorbus-ui-root">').replace(/<\/body>/i,'</main>\n</body>');
    else html='<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="styles.css"></head><body><main id="gorbus-ui-root" class="gorbus-ui-root">'+html+'</main><script src="main.js"></script></body></html>';
  }
  const closeAt=html.toLowerCase().lastIndexOf('</main>');
  if(closeAt>=0)html=html.slice(0,closeAt)+blocks[kind]+'\n'+html.slice(closeAt);else html=html.replace(/<\/body>/i,blocks[kind]+'\n</body>');
  projectFiles['Web/index.html']=html;
  saveActiveProjectFile();markDirty();refreshScriptWindow();
  log('Componente UI añadido: '+kind+' · Web/index.html','success');
  return true;
}

function openProjectUIBuilder() {
  const body='<label class="modal-note" for="gorbusUIKind">Componente</label><select id="gorbusUIKind" class="modal-input"><option value="button">Botón interactivo</option><option value="panel">Panel</option><option value="heading">Título</option><option value="image">Espacio de imagen</option><option value="progress">Barra de progreso</option></select><label class="modal-note" for="gorbusUILabel">Texto o etiqueta</label><input id="gorbusUILabel" class="modal-input" maxlength="48" value="Nuevo componente"><p class="modal-note">Se añadirá al proyecto Web y podrás editar sus estilos o previsualizarlo en el viewport.</p>';
  openModal('Constructor de UI web',body,[{label:'Cancelar',action:closeModal},{label:'Añadir componente',primary:true,action:()=>{const kind=document.getElementById('gorbusUIKind')?.value;const label=document.getElementById('gorbusUILabel')?.value;const added=addWebUIComponent(kind,label);closeModal();if(added)toast('Componente añadido. Pulsa Vista Web para verlo.');}}]);
}

function createGorbusAsset(kind,name=null) {
  const group=new THREE.Group();const material=makeMaterial('#7b91a8');let label=name||String(kind).toUpperCase();
  const addPart=(geometry,color,position,scale=[1,1,1])=>{const mesh=new THREE.Mesh(geometry,makeMaterial(color));mesh.position.set(...position);mesh.scale.set(...scale);group.add(mesh);};
  if(kind==='tree'){label=name||'Stylized Tree';addPart(new THREE.CylinderGeometry(.14,.2,1.3,8),'#76543c',[0,.65,0]);addPart(new THREE.ConeGeometry(.8,1.6,9),'#3c9b73',[0,1.9,0]);addPart(new THREE.ConeGeometry(.58,1.2,9),'#54b887',[0,2.55,0]);}
  else if(kind==='rock'){label=name||'Rock';addPart(new THREE.DodecahedronGeometry(.8,1),'#778392',[0,.48,0],[1.15,.72,.92]);}
  else if(kind==='crate'){label=name||'Supply Crate';addPart(new THREE.BoxGeometry(1.2,1.2,1.2),'#9b7955',[0,.6,0]);addPart(new THREE.BoxGeometry(1.28,.12,1.28),'#d0a578',[0,.6,0]);}
  else if(kind==='lamp'){label=name||'Street Lamp';addPart(new THREE.CylinderGeometry(.06,.1,3.4,10),'#515d70',[0,1.7,0]);addPart(new THREE.BoxGeometry(.8,.14,.3),'#64758c',[.34,3.35,0]);addPart(new THREE.SphereGeometry(.22,12,10),'#ffe5a1',[.66,3.27,0]);}
  else if(kind==='stairs'){label=name||'Stair Set';for(let i=0;i<5;i++)addPart(new THREE.BoxGeometry(1.4,.28,.8),'#65738b',[0,.14+i*.28,-i*.78]);}
  else {toast('Asset desconocido.');return null;}
  group.position.set(selected?.position.x||0,0,selected?.position.z||0);group.userData.components=['Mesh Filter','Mesh Renderer'];group.userData.gorbusType='GROUP';
  return addEditable(group,uniqueName(label),'MESH',{components:group.userData.components});
}

function createCrowdBake(name='Crowd Bake 500',count=500,columns=25,spacing=1.15) {
  if(isPlaying)return null;
  const safeCount=Math.max(1,Math.min(1000,Math.floor(Number(count)||500)));
  const safeColumns=Math.max(1,Math.min(safeCount,Math.floor(Number(columns)||25)));
  const geometry=new THREE.CapsuleGeometry(.16,.62,4,8);
  const material=new THREE.MeshStandardMaterial({color:'#d9e2f0',roughness:.7,metalness:.05});
  const mesh=new THREE.InstancedMesh(geometry,material,safeCount);
  const dummy=new THREE.Object3D(),records=[];
  for(let i=0;i<safeCount;i++){
    const row=Math.floor(i/safeColumns),col=i%safeColumns;
    const x=(col-(safeColumns-1)/2)*spacing,z=-row*spacing;
    dummy.position.set(x,.85,z);dummy.rotation.y=(i%7)*.09;dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);
    records.push({x,y:.85,z,phase:(i*2.399)%6.283});
  }
  mesh.instanceMatrix.needsUpdate=true;mesh.userData.kind='CROWD';mesh.userData.gorbusType='CROWD';mesh.userData.crowdData={count:safeCount,columns:safeColumns,spacing:Math.max(.5,Math.min(4,Number(spacing)||1.15)),records};
  const object=addEditable(mesh,uniqueName(name),'CROWD',{components:['Instanced Mesh','Crowd Bake']});
  markDirty();log('Crowd Bake creado: '+safeCount+' figuras instanciadas. Son proxies ligeros, no rigs esqueléticos horneados.','success');return object;
}

function updateCrowdBakes(time) {
  if(!isPlaying)return;
  const dummy=new THREE.Object3D();
  for(const obj of editable){const data=obj.userData.crowdData;if(!data||!obj.isInstancedMesh)continue;for(let i=0;i<data.records.length;i++){const record=data.records[i];dummy.position.set(record.x,record.y+Math.sin(time*1.35+record.phase)*.045,record.z);dummy.rotation.set(0,Math.sin(time*.6+record.phase)*.04,0);dummy.updateMatrix();obj.setMatrixAt(i,dummy.matrix);}obj.instanceMatrix.needsUpdate=true;}
}

function setGorbusKeyframe(name,time,x,y,z,rx=0,ry=0,rz=0) {
  const obj=editable.find(item=>labelOf(item).toLowerCase()===String(name).toLowerCase());
  if(!obj||!Number.isFinite(Number(time)))return false;
  const frames=obj.userData.keyframes||(obj.userData.keyframes=[]);
  frames.push({time:Math.max(0,Number(time)),position:[Number(x)||0,Number(y)||0,Number(z)||0],rotation:[Number(rx)||0,Number(ry)||0,Number(rz)||0]});
  frames.sort((a,b)=>a.time-b.time);markDirty();return true;
}

function updateGorbusKeyframeAnimations(time) {
  if(!isPlaying)return;
  for(const obj of editable){const frames=obj.userData.keyframes;if(!Array.isArray(frames)||frames.length<2)continue;const duration=frames[frames.length-1].time;if(duration<=0)continue;const t=time%duration;let a=frames[0],b=frames[frames.length-1];for(let i=0;i<frames.length-1;i++){if(t>=frames[i].time&&t<=frames[i+1].time){a=frames[i];b=frames[i+1];break;}}const span=Math.max(.0001,b.time-a.time),alpha=Math.min(1,Math.max(0,(t-a.time)/span));obj.position.set(a.position[0]+(b.position[0]-a.position[0])*alpha,a.position[1]+(b.position[1]-a.position[1])*alpha,a.position[2]+(b.position[2]-a.position[2])*alpha);obj.rotation.set(a.rotation[0]+(b.rotation[0]-a.rotation[0])*alpha,a.rotation[1]+(b.rotation[1]-a.rotation[1])*alpha,a.rotation[2]+(b.rotation[2]-a.rotation[2])*alpha);obj.updateMatrixWorld();}
}
`;

export function patchGE210Main(original) {
  if (original.includes('function isSafeProjectFilePath(path)') && original.includes('Gorbus.firstPersonUpdate')) return original;
  let main = original;
  main = replaceOnce(main, "const PROJECTS_KEY = 'gorbus-engine-projects-v1';", "const PROJECTS_KEY = 'gorbus-engine-projects-v1';", 'release project editor state');
  main = replaceOnce(main, 'function renderRecentProjects(){', 'function renderLegacyProjectCards(){', 'retain legacy project card renderer without duplicate declaration');
  main = main.replaceAll('renderRecentProjects()', 'renderGorbusProjectLibrary()');
  main = replaceOnce(main, 'function serializeScene(){', releaseHelpers + '\nfunction serializeScene(){', 'release project and script helpers');
  main = main.replaceAll("createdWith:'Gorbus Engine 2.0.0 Patched'", "createdWith:'Gorbus Engine 2.1.0'");
  main = replaceOnce(main,
    "if($('luaEditor')){scriptSource=$('luaEditor').value;projectFiles['main.luau']=scriptSource;}",
    "if($('luaEditor')){saveActiveProjectFile();if(typeof projectFiles['main.luau']==='string')scriptSource=projectFiles['main.luau'];}",
    'serialize active script file'
  );
  main = replaceOnce(main,
    "rigProfile:obj.userData.rigProfile||null,rigPose:obj.userData.rigPose||null};})};",
    "rigProfile:obj.userData.rigProfile||null,rigPose:obj.userData.rigPose||null,crowdData:obj.userData.crowdData||null,keyframes:obj.userData.keyframes||null};})};",
    'serialize crowd bake and animation keyframes'
  );
  main = replaceOnce(main,
    "  const record={id:projectId,name:projectTitle,template:currentTemplate,updatedAt:Date.now(),scene:sceneData};",
    "  const previous=records.find(item=>item.id===projectId);\n  const record={id:projectId,name:projectTitle,template:currentTemplate,updatedAt:Date.now(),scene:sceneData,thumbnail:previous?.thumbnail||captureProjectThumbnail(),archived:Boolean(previous?.archived)};",
    'project thumbnails and archive state'
  );
  main = replaceOnce(main,
    "  baseplate:{name:'Baseplate 3D',description:'Una base limpia para empezar a crear.',art:'art-baseplate'},",
    "  baseplate:{name:'Baseplate 3D',description:'Una base limpia para empezar a crear.',art:'art-baseplate'},\n  fps:{name:'Primera persona',description:'Cápsula física, cámara FPS y controles WASD.',art:'art-fps'},",
    'FPS project template catalog'
  );
  main = replaceOnce(main,
    'function createProjectFromTemplate(name,template){',
    `function createFPSPlayerTemplate(){
  const floor=addTemplateFloor('FPS Ground');floor.scale.set(1.5,1,1.5);
  addTemplateBlock('FPS Wall North',[0,2,-10],'#34465b',[20,4,.5],false);
  addTemplateBlock('FPS Wall West',[-10,2,0],'#34465b',[.5,4,20],false);
  addTemplateBlock('FPS Wall East',[10,2,0],'#34465b',[.5,4,20],false);
  addTemplateBlock('FPS Cover A',[-3,.65,-2],'#63738b',[2.2,1.3,1.3],false);
  addTemplateBlock('FPS Cover B',[3,.85,-5],'#63738b',[2.2,1.7,1.3],false);
  const player=new THREE.Mesh(new THREE.CapsuleGeometry(.36,.88,6,16),makeMaterial('#8b78ff'));
  player.position.set(0,.8,6);player.userData.gorbusType='CAPSULE';player.userData.characterController=true;
  player.userData.components=['Mesh Filter','Mesh Renderer','Rigidbody','Capsule Collider','Script'];
  player.userData.physics={type:'dynamic',friction:.15,restitution:0,linearDamping:.03,angularDamping:1};
  addEditable(player,'Player','MESH',{components:player.userData.components,gorbusType:'CAPSULE'});
  createLight();
  scriptSource=['--!strict','-- Gorbus Engine 2.1.0 · First Person Controller','','local PLAYER = "Player"','function onStart()','    Gorbus.firstPersonStart(PLAYER, 1.58)','    Gorbus.log("FPS listo · WASD mover · Shift correr · Espacio saltar · ratón mirar")','end','','function onUpdate(dt: number)','    Gorbus.firstPersonUpdate(PLAYER, 6, 4.2, 1.58, 0.0022)','end','','function onStop()','    Gorbus.firstPersonStop(PLAYER)','end',''].join('\\n');
  projectFiles={'main.luau':scriptSource};activeScriptPath='main.luau';$('luaEditor').value=scriptSource;refreshScriptWindow();
  camera.position.set(7,5,12);orbit.target.set(0,1,1);orbit.update();
}
function createProjectFromTemplate(name,template){`,
    'FPS player template helper'
  );
  main = replaceOnce(main,
    "scriptSource=defaultLuauScript;projectFiles={'main.luau':scriptSource};legacyLuaScriptBackup=null;",
    "scriptSource=defaultLuauScript;projectFiles={'main.luau':scriptSource};activeScriptPath='main.luau';legacyLuaScriptBackup=null;",
    'reset active script document for new projects'
  );
  main = replaceOnce(main,
    "  if(currentTemplate==='baseplate'){",
    "  if(currentTemplate==='fps'){\n    createFPSPlayerTemplate();\n  }else if(currentTemplate==='baseplate'){",
    'FPS template creation branch'
  );
  main = replaceOnce(main,
    "  if(currentTemplate==='fps'){\n    createFPSPlayerTemplate();",
    "  if(currentTemplate==='fps'){\n    createFPSPlayerTemplate();",
    'FPS branch check'
  );
  main = replaceOnce(main,
    "(path==='main.luau'||/^Scripts\\/[A-Za-z0-9_-][A-Za-z0-9._/-]*\\.luau$/i.test(path))",
    "isSafeProjectFilePath(path)",
    'load web and script project files'
  );
  main = replaceOnce(main,
    "scriptSource=(data.scriptLanguage==='Luau'&&typeof (data.luauScript??data.luaScript)==='string')?(data.luauScript??data.luaScript):defaultLuauScript;projectFiles={};",
    "scriptSource=(data.scriptLanguage==='Luau'&&typeof (data.luauScript??data.luaScript)==='string')?(data.luauScript??data.luaScript):defaultLuauScript;projectFiles={};activeScriptPath='main.luau';",
    'reset active script path on scene load'
  );
  main = replaceOnce(main,
    "if(typeof item.uuid==='string'&&item.uuid.length<=64&&!editable.some(existing=>existing.uuid===item.uuid))obj.uuid=item.uuid;",
    "if(item.crowdData&&Array.isArray(item.crowdData.records)){const crowdRecords=item.crowdData.records.slice(0,1000);if(obj?.geometry)obj.geometry.dispose();if(Array.isArray(obj?.material))obj.material.forEach(material=>material?.dispose?.());else obj?.material?.dispose?.();obj=new THREE.InstancedMesh(new THREE.CapsuleGeometry(.16,.62,4,8),new THREE.MeshStandardMaterial({color:'#d9e2f0',roughness:.7,metalness:.05}),crowdRecords.length);const crowdDummy=new THREE.Object3D();crowdRecords.forEach((record,index)=>{crowdDummy.position.set(Number(record.x)||0,Number(record.y)||.85,Number(record.z)||0);crowdDummy.rotation.y=Number(record.phase)||0;crowdDummy.updateMatrix();obj.setMatrixAt(index,crowdDummy.matrix);});obj.instanceMatrix.needsUpdate=true;}if(typeof item.uuid==='string'&&item.uuid.length<=64&&!editable.some(existing=>existing.uuid===item.uuid))obj.uuid=item.uuid;",
    'restore instanced crowd bake geometry'
  );
  main = replaceOnce(main,
    "obj.position.fromArray(item.position||[0,.6,0]);obj.rotation.set(",
    "obj.userData.crowdData=item.crowdData||null;obj.userData.keyframes=Array.isArray(item.keyframes)?item.keyframes:null;obj.position.fromArray(item.position||[0,.6,0]);obj.rotation.set(",
    'restore crowd and keyframe metadata'
  );
  main = replaceOnce(main,
    "const isCharacterGrounded=(obj,body)=>{",
    `let fpYaw=0,fpPitch=0,fpEyeHeight=1.58,fpPlayerName='Player';
  const isCharacterGrounded=(obj,body)=>{`,
    'first person bridge state'
  );
  main = replaceOnce(main,
    "  if(bodyType==='dynamic'){\n    if(typeof desc.setCcdEnabled==='function')desc.setCcdEnabled(true);",
    "  if(bodyType==='dynamic'){\n    if(obj.userData.characterController){desc.setEnabledRotations?.(false,false,false);desc.setEnabledTranslations?.(true,true,true);desc.setAngularDamping?.(1); }\n    if(typeof desc.setCcdEnabled==='function')desc.setCcdEnabled(true);",
    'lock rotation for character controller bodies'
  );
  main = replaceOnce(main,
    "    isMouseButtonJustPressed:(button=0)=>mouseButtonsJustPressed.has(Number(button)||0),",
    `    isMouseButtonJustPressed:(button=0)=>mouseButtonsJustPressed.has(Number(button)||0),
    firstPersonStart:(playerName='Player',eyeHeight=1.58)=>{const obj=findObject(playerName);const body=obj&&physicsBodies.get(obj.uuid);if(!obj||!body||!body.isDynamic?.()||!componentHas(obj,'Capsule Collider')||!componentHas(obj,'Rigidbody')){luauLog('El jugador necesita una Capsule Collider y un Rigidbody dinámico.','error');return false;}fpPlayerName=String(playerName);fpEyeHeight=Math.max(.25,Math.min(2.2,Number(eyeHeight)||1.58)-.8);fpYaw=0;fpPitch=0;window.GorbusGE101?.setCameraMode?.('game',.05);obj.visible=false;const p=body.translation();window.GorbusGE101?.setGameCameraPosition?.(p.x,p.y+fpEyeHeight,p.z);window.GorbusGE101?.setGameCameraRotation?.(fpPitch,fpYaw,0);window.GorbusGE101?.lockMouse?.(true);return true;},
    firstPersonUpdate:(playerName='Player',speed=6,jumpImpulse=4.2,eyeHeight=1.58,sensitivity=.0022)=>{const name=String(playerName||fpPlayerName);const obj=findObject(name);const body=obj&&physicsBodies.get(obj.uuid);if(!obj||!body||!body.isDynamic?.())return false;const delta=window.GorbusGE101?.consumeMouseDelta?.()||{x:0,y:0};fpYaw-=(Number(delta.x)||0)*Math.max(.0002,Math.min(.01,Number(sensitivity)||.0022));fpPitch=Math.max(-1.48,Math.min(1.48,fpPitch-(Number(delta.y)||0)*Math.max(.0002,Math.min(.01,Number(sensitivity)||.0022))));window.GorbusGE101?.setGameCameraRotation?.(fpPitch,fpYaw,0);const pos=body.translation();fpEyeHeight=Math.max(.25,Math.min(2.2,Number(eyeHeight)||1.58)-.8);window.GorbusGE101?.setGameCameraPosition?.(pos.x,pos.y+fpEyeHeight,pos.z);const forward=new THREE.Vector3(-Math.sin(fpYaw),0,-Math.cos(fpYaw));const right=new THREE.Vector3(Math.cos(fpYaw),0,-Math.sin(fpYaw));const f=(keysDown.has('w')?1:0)-(keysDown.has('s')?1:0);const r=(keysDown.has('d')?1:0)-(keysDown.has('a')?1:0);const move=forward.multiplyScalar(f).add(right.multiplyScalar(r));if(move.lengthSq()>1)move.normalize();const current=body.linvel();const run=Math.max(0,Math.min(40,Number(speed)||6))*(keysDown.has('shift')?1.45:1);body.setLinvel({x:move.x*run,y:current.y,z:move.z*run},true);if(keysJustPressed.has('space')&&isCharacterGrounded(obj,body))body.applyImpulse({x:0,y:Math.max(0,Math.min(30,Number(jumpImpulse)||4.2)),z:0},true);return true;},
    firstPersonStop:(playerName='Player')=>{window.GorbusGE101?.lockMouse?.(false);const obj=findObject(playerName||fpPlayerName);if(obj)obj.visible=true;return true;},
    createEntity:(name='Entity')=>{if(gorbusECS.size>=10000){luauLog('Límite de ECS alcanzado (10.000 entidades).','error');return null;}const id='entity-'+(++gorbusEntitySequence);gorbusECS.set(id,{id,name:String(name),components:new Map()});return id;},
    addComponent:(entity,component,data={})=>{const record=gorbusECS.get(String(entity));if(!record)return false;record.components.set(String(component),data&&typeof data==='object'?{...data}:{});return true;},
    getComponent:(entity,component)=>{const record=gorbusECS.get(String(entity));return record?.components.get(String(component))||null;},
    removeComponent:(entity,component)=>{const record=gorbusECS.get(String(entity));return record?record.components.delete(String(component)):false;},
    destroyEntity:(entity)=>gorbusECS.delete(String(entity)),
    queryEntities:(...components)=>[...gorbusECS.values()].filter(record=>components.every(component=>record.components.has(String(component)))).map(record=>record.id),
    setKeyframe:(name,time,x,y,z,rx=0,ry=0,rz=0)=>setGorbusKeyframe(name,time,x,y,z,rx,ry,rz),
    showWebPreview:()=>showProjectWebPreview(),`,
    'FPS, ECS and project UI bridge APIs'
  );
  main = replaceOnce(main,
    "- Gorbus.controlCharacter(speed, jumpImpulse, playerName): controlador WASD nativo relativo a la dirección real de la cámara; admite Capsule Collider + Rigidbody. playerName es opcional y por defecto \"Player\".",
    `- Gorbus.controlCharacter(speed, jumpImpulse, playerName): controlador WASD relativo a la cámara para personajes con Rigidbody y Capsule Collider.
- Gorbus.firstPersonStart(playerName, eyeHeight): prepara cámara FPS, bloquea ratón y oculta solo la malla del jugador.
- Gorbus.firstPersonUpdate(playerName, speed, jumpImpulse, eyeHeight, sensitivity): controla cápsula física con WASD, sprint, salto y ratón; úsalo desde onUpdate.
- Gorbus.firstPersonStop(playerName): libera ratón y devuelve la visibilidad del jugador.
- Gorbus.createEntity(name), addComponent, getComponent, removeComponent, destroyEntity y queryEntities: ECS ligero para datos y lógica de juego Luau.
- Gorbus.setKeyframe(name,time,x,y,z,rx,ry,rz): añade claves de transformación a un objeto; el editor interpola entre ellas.
- Gorbus.showWebPreview(): muestra Web/index.html en un iframe aislado dentro del viewport.`,
    'document FPS ECS keyframe and Web APIs'
  );
  main = replaceOnce(main,
    'Los únicos paths admitidos son main.luau y Scripts/nombre.luau.',
    'Los paths admitidos son main.luau, Scripts/nombre.luau y Web/index.html, Web/styles.css, Web/main.js o Web/*.json.',
    'document approved Web project output paths for Gorbus AI'
  );
  const aiPromptAnchor = '- Usa dt para el movimiento temporal y evita crear objetos en cada fotograma.';
  const aiPromptInsert = [
    '- Crea el personaje como una CAPSULE real con Rigidbody dinámico + Capsule Collider; no uses un cubo como jugador si se pide primera persona.',
    '- Para FPS usa Gorbus.firstPersonStart("Player",1.58) en onStart, Gorbus.firstPersonUpdate("Player",6,4.2,1.58,.0022) en cada onUpdate y Gorbus.firstPersonStop("Player") en onStop.',
    '- No intentes controlar la cámara moviendo un cubo visual: player debe ser una cápsula con collider, el suelo debe tener collider fijo y el controlador FPS se encarga de velocidad y orientación.',
    '- Cuando el usuario adjunte un HTML, CSS o JS, analiza primero controles, reglas, estados, puntuación, niveles, assets, audio, HUD y dependencias. Devuelve un port jugable a Luau y recursos Web/ solo para UI/compatibilidad o vista previa; no devuelvas el HTML completo como si fuera un port nativo.',
    '- Si se solicita portar HTML, conserva una copia en Web/index.html, Web/styles.css y Web/main.js cuando sea útil, pero reconstruye la lógica jugable en main.luau con APIs Gorbus reales.',
    '- Incluye un plan de migración que separe lo portado, lo aproximado y lo que necesita adaptación manual.',
    aiPromptAnchor
  ].join('\n');
  main = replaceOnce(main, aiPromptAnchor, aiPromptInsert, 'Gorbus AI first person and HTML migration engineering workflow');
  main = replaceOnce(main,
    "function safeAiFilePath(path){return typeof path==='string'&&(path==='main.luau'||(/^Scripts\\/[A-Za-z0-9_-][A-Za-z0-9._/-]*\\.luau$/i.test(path)&&!path.includes('..')&&!path.startsWith('/')));}",
    "function safeAiFilePath(path){return isSafeProjectFilePath(path);}",
    'AI accepts safe Web project files'
  );
  main = main.replaceAll("file.content.length<=24000", "file.content.length<=180000");
  main = main.replaceAll("content.length<=24000", "content.length<=180000");
  main = main.replaceAll("content.slice(0,14000)", "content.slice(0,52000)");
  main = replaceOnce(main,
    "$('luaEditor').value=scriptSource;\n$('luaEditor').addEventListener('input',()=>{scriptSource=$('luaEditor').value;projectFiles['main.luau']=scriptSource;markDirty();$('luaStatus').textContent='Luau · Sin guardar';});",
    `$('luaEditor').value=scriptSource;
$('luaEditor').addEventListener('input',()=>{saveActiveProjectFile();markDirty();$('luaStatus').textContent=(activeScriptPath.endsWith('.luau')?'Luau':activeScriptPath.split('.').pop().toUpperCase())+' · Sin guardar';updateScriptWindowDecorations();});
$('luaEditor').addEventListener('scroll',updateScriptWindowDecorations);
$('luaEditor').addEventListener('input',updateScriptWindowDecorations);
activeScriptPath='main.luau';refreshScriptWindow();`,
    'multi-document script editor input binding'
  );
  main = replaceOnce(main,
    "    renderFixedAIModel();\n    scriptSource=$('luaEditor').value;projectFiles['main.luau']=scriptSource;\n    const sceneData=serializeScene();",
    "    renderFixedAIModel();\n    saveActiveProjectFile();if(typeof projectFiles['main.luau']==='string')scriptSource=projectFiles['main.luau'];\n    const sceneData=serializeScene();",
    'preserve active Web file when opening Gorbus AI'
  );
  main = main.replace("activeScript:'main.luau',availableScripts:Object.keys(projectFiles)","activeScript:activeScriptPath,availableScripts:Object.keys(projectFiles)");
  main = replaceOnce(main,
    "for(const file of aiDraftFiles){if(!safeAiFilePath(file.path)||typeof file.content!=='string')continue;projectFiles[file.path]=file.content;}\n  const createdObjects=applyAIObjectActions(aiDraftActions);",
    "for(const file of aiDraftFiles){if(!safeAiFilePath(file.path)||typeof file.content!=='string')continue;projectFiles[file.path]=file.content;}\n  if(aiDraftFiles.some(file=>file.path===activeScriptPath)&&typeof projectFiles[activeScriptPath]==='string')$('luaEditor').value=projectFiles[activeScriptPath];\n  refreshScriptWindow();\n  const createdObjects=applyAIObjectActions(aiDraftActions);",
    'refresh file editor when AI applies HTML and Luau files'
  );
  main = replaceOnce(main,
    "function runLuauEditor(){",
    "function runLuauEditor(){\n  if(activeScriptPath!=='main.luau')activateProjectFile('main.luau');",
    'run only the project entry Luau file'
  );
  main = replaceOnce(main,
    "$('scriptRunBtn').onclick=()=>{if(isPlaying){toast('Detén Play para ejecutar el script manualmente.');return;}runLuauEditor();};",
    "$('scriptRunBtn').onclick=()=>{if(isPlaying){toast('Detén Play para ejecutar el script manualmente.');return;}runLuauEditor();};\n$('scriptNewFileBtn') && ($('scriptNewFileBtn').onclick=createProjectScriptWindow);",
    'script editor new file action'
  );
  main = replaceOnce(main,
    "document.querySelectorAll('[data-home-tab]').forEach(button=>button.addEventListener('click',()=>switchHomeTab(button.dataset.homeTab)));",
    `document.querySelectorAll('[data-home-tab]').forEach(button=>button.addEventListener('click',()=>switchReleaseHomeTab(button.dataset.homeTab)));
$('projectLibrarySearch')?.addEventListener('input',renderGorbusProjectLibrary);
$('projectCoverInput')?.addEventListener('change',event=>{const file=event.target.files?.[0];if(file)setProjectCoverFromFile(window.__gorbusCoverTarget,file);event.target.value='';});
$('gorbusHtmlPortBtn')?.addEventListener('click',()=>$('gorbusHtmlPortInput')?.click());
$('gorbusHtmlPortInput')?.addEventListener('change',async event=>{const files=[...(event.target.files||[])];event.target.value='';if(!files.length)return;const attachments=window.GorbusAIAttachments||(window.GorbusAIAttachments=[]);for(const file of files){const extension=file.name.split('.').pop().toLowerCase();if(!['html','htm','css','js','json'].includes(extension)||file.size>128*1024){toast('Solo HTML/CSS/JS/JSON de hasta 128 KB por archivo.');continue;}if(attachments.length>=5){toast('Gorbus AI admite hasta cinco adjuntos.');break;}const existingBytes=attachments.reduce((total,item)=>total+String(item.content||'').length,0);if(existingBytes+file.size>384*1024){toast('Los adjuntos no pueden superar 384 KB en total.');break;}try{attachments.push({name:file.name,type:extension,size:file.size,content:await file.text()});}catch{toast('No se pudo leer '+file.name);}}openGorbusAI();$('gorbusAiPrompt').value='PORTAR ESTE JUEGO HTML5 A GORBUS ENGINE 2.1. Analiza los archivos adjuntos y el proyecto actual. Extrae controles, reglas, estados, puntuación, niveles, assets y UI. Reconstruye la lógica jugable en Luau usando únicamente APIs reales de Gorbus. Crea Web/index.html, Web/styles.css y Web/main.js solo para una UI/preview compatible cuando sea necesario. No te limites a copiar el HTML ni inventes APIs. Explica qué queda nativo, qué queda en vista web y qué requiere trabajo manual.';$('gorbusAiPrompt').focus();toast(files.length+' archivo(s) listos para analizar con Gorbus AI.');});
$('startGuideResource')?.addEventListener('click',openStartGuide);$('docsResource')?.addEventListener('click',()=>openModal('Documentación Gorbus Engine 2.1.0','<div class="component-options"><div class="component-option"><span>Luau API</span><small>onStart, onUpdate(dt), onStop, física, cámara FPS y entidades.</small></div><div class="component-option"><span>Port HTML</span><small>Adjunta HTML/CSS/JS en Gorbus AI para migrar lógica y UI.</small></div><div class="component-option"><span>Assets y mundos</span><small>Modelos GLB, colocación Rapier, assets procedurales y crowd instancing.</small></div></div>',[{label:'Cerrar',action:closeModal}]));
const dismissGorbusIntro=()=>{if($('gorbusIntroNever')?.checked)localStorage.setItem('gorbus-engine-intro-seen-v210','1');$('gorbusIntro')?.classList.add('dismissed');};$('gorbusIntroContinue')?.addEventListener('click',dismissGorbusIntro);if(localStorage.getItem('gorbus-engine-intro-seen-v210')==='1')$('gorbusIntro')?.classList.add('dismissed');
$('newMaterialBtn').onclick=()=>{if(!selected){toast('Selecciona un objeto para crear/asignar un material.');return;}openModal('Nuevo material', '<label class="modal-note" for="newMaterialColor">Color base</label><input id="newMaterialColor" type="color" value="#8b78ff" style="width:100%;height:42px">', [{label:'Cancelar',action:closeModal},{label:'Crear y asignar',primary:true,action:()=>{const mesh=selected.isMesh?selected:selected.children.find(child=>child.isMesh);if(!mesh){toast('El objeto no contiene una malla.');closeModal();return;}const color=$('newMaterialColor').value;mesh.material=makeMaterial(color);if(selected===mesh||selected.children.includes(mesh))populateInspector();markDirty();closeModal();toast('Material creado y asignado.');}}]);};
$('inspectorMenu').onclick=()=>showTopMenu($('inspectorMenu'),[{label:'Duplicar selección',action:()=>duplicateObject()},{label:'Renombrar',action:()=>renameObject()},{label:'Enfocar selección',action:()=>focusSelection()},{label:'Eliminar',action:()=>deleteObject()}]);
$('homeNewProject').onclick=()=>showCreateProject('baseplate');$('heroCreateProject').onclick=()=>showCreateProject('baseplate');$('projectsCreateProject').onclick=()=>showCreateProject('baseplate');
$('startGuideResource')?.setAttribute('role','button');$('docsResource')?.setAttribute('role','button');`,
    'launcher recent archive search and previously inert actions'
  );
  main = replaceOnce(main,
    "$('newMaterialBtn').onclick=()=>{if(!selected||!selected.isMesh){toast('Selecciona primero un objeto 3D.');return;}toast('Edita el color y la rugosidad desde el Inspector.');document.querySelector('.inspector-section:nth-of-type(2)')?.scrollIntoView({behavior:'smooth'});};",
    "$('newMaterialBtn').onclick=()=>{if(!selected){toast('Selecciona un objeto para asignarle un material.');return;}openModal('Nuevo material','<label class=\"modal-note\" for=\"newMaterialColor\">Color base</label><input id=\"newMaterialColor\" type=\"color\" value=\"#8b78ff\" style=\"width:100%;height:42px\">',[{label:'Cancelar',action:closeModal},{label:'Crear y asignar',primary:true,action:()=>{const mesh=selected.isMesh?selected:selected.children.find(child=>child.isMesh);if(!mesh){toast('El objeto no contiene una malla.');closeModal();return;}mesh.material=makeMaterial($('newMaterialColor').value);populateInspector();markDirty();closeModal();toast('Material creado y asignado.');}}]);};",
    'functional new material dialog'
  );
  main = replaceOnce(main,
    "$('inspectorMenu').onclick=()=>toast('Más opciones del Inspector llegarán en una próxima actualización.');",
    "$('inspectorMenu').onclick=()=>showTopMenu($('inspectorMenu'),[{label:'Duplicar selección',action:()=>duplicateObject()},{label:'Renombrar',action:()=>renameObject()},{label:'Enfocar selección',action:()=>focusSelection()},{label:'Eliminar',action:()=>deleteObject()}]);",
    'functional inspector context menu'
  );
  main = replaceOnce(main,
    "    await ensureRapier();buildPhysicsWorld();\n    isPlaying=true;",
    "    if(activeScriptPath!=='main.luau')activateProjectFile('main.luau');saveActiveProjectFile();\n    await ensureRapier();buildPhysicsWorld();\n    isPlaying=true;gorbusAnimationStartTime=performance.now()/1000;",
    'Play loads main Luau and starts animation timeline'
  );
  main = replaceOnce(main,
    "function animate(now){\n  requestAnimationFrame(animate);",
    "function animate(now){\n  requestAnimationFrame(animate);\n  updateCrowdBakes(now/1000-gorbusAnimationStartTime);updateGorbusKeyframeAnimations(now/1000-gorbusAnimationStartTime);",
    'release crowd and keyframe animation update'
  );
  main = replaceOnce(main,
    "document.querySelectorAll('[data-toolbox-action]').forEach(button=>button.addEventListener('click',()=>{const action=button.dataset.toolboxAction;if(action==='light')createLight();else if(action==='physics')makePhysicsTest();else if(action==='import')$('modelFileInput').click();else if(action==='script'){currentBottom='scripts';document.querySelector('[data-bottom=\"scripts\"]').click();$('luaEditor').focus();}}));",
    "document.querySelectorAll('[data-toolbox-action]').forEach(button=>button.addEventListener('click',()=>{const action=button.dataset.toolboxAction;if(action==='light')createLight();else if(action==='physics')makePhysicsTest();else if(action==='import')$('modelFileInput').click();else if(action==='script'){currentBottom='scripts';document.querySelector('[data-bottom=\"scripts\"]').click();$('luaEditor').focus();}}));\ndocument.querySelectorAll('[data-gorbus-asset]').forEach(button=>button.addEventListener('click',()=>createGorbusAsset(button.dataset.gorbusAsset)));$('toolboxCrowdBake')?.addEventListener('click',()=>createCrowdBake('Crowd Bake 500',500,25,1.15));$('webPreviewBtn')?.addEventListener('click',showProjectWebPreview);$('webUIBuilderBtn')?.addEventListener('click',openProjectUIBuilder);",
    'new toolbox assets crowd bake and HTML preview actions'
  );
  main = replaceFirstOnce(main,
    "migrateLegacyProject();renderGorbusProjectLibrary();switchHomeTab('home');",
    "migrateLegacyProject();renderGorbusProjectLibrary();switchReleaseHomeTab('home');",
    'return to launcher navigation'
  );
  main = replaceLastOnce(main,
    "migrateLegacyProject();renderGorbusProjectLibrary();switchHomeTab('home');",
    "migrateLegacyProject();renderGorbusProjectLibrary();switchReleaseHomeTab('home');",
    'startup launcher navigation'
  );
  main = replaceOnce(main,
    `if(typeof projectFiles['main.luau']==='string'){
    scriptSource=projectFiles['main.luau'];$('luaEditor').value=scriptSource;localStorage.setItem('gorbus-engine-main-luau',scriptSource);$('luaStatus').textContent='Luau · Actualizado por Gorbus AI';
  }`,
    `if(typeof projectFiles['main.luau']==='string'){
    scriptSource=projectFiles['main.luau'];if(activeScriptPath==='main.luau')$('luaEditor').value=scriptSource;localStorage.setItem('gorbus-engine-main-luau',scriptSource);$('luaStatus').textContent='Luau · Actualizado por Gorbus AI';refreshScriptWindow();
  }`,
    'refresh script file tabs after AI applies project files'
  );
  main = replaceOnce(main,
    "$('scriptSaveBtn').onclick=()=>{scriptSource=$('luaEditor').value;projectFiles['main.luau']=scriptSource;localStorage.setItem('gorbus-engine-main-luau',scriptSource);saveScene(false);$('luaStatus').textContent='Luau · Guardado';toast('main.luau guardado.');};",
    "$('scriptSaveBtn').onclick=()=>{saveActiveProjectFile();localStorage.setItem('gorbus-engine-main-luau',projectFiles['main.luau']||scriptSource);saveScene(false);$('luaStatus').textContent='Guardado · '+activeScriptPath;toast('Archivo guardado: '+activeScriptPath);};",
    'save active script document'
  );
  main = replaceOnce(main,
    "$('scriptDownloadBtn').onclick=()=>{scriptSource=$('luaEditor').value;const blob=new Blob([scriptSource],{type:'text/plain;charset=utf-8'});const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=`${slug(projectTitle)}.luau`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Archivo .luau descargado.');};",
    "$('scriptDownloadBtn').onclick=()=>{saveActiveProjectFile();const content=projectFiles[activeScriptPath]||'';const blob=new Blob([content],{type:'text/plain;charset=utf-8'});const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=activeScriptPath.split('/').pop()||'script.txt';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Archivo descargado: '+activeScriptPath);};",
    'download active project file'
  );
  main = replaceOnce(main,
    "$('luaEditor').value=scriptSource;localStorage.setItem('gorbus-engine-main-luau',scriptSource);data.objects.forEach(item=>{if(item.kind==='MODEL'",
    "$('luaEditor').value=scriptSource;localStorage.setItem('gorbus-engine-main-luau',scriptSource);refreshScriptWindow();data.objects.forEach(item=>{if(item.kind==='MODEL'",
    'refresh script tabs after scene load'
  );
  return main;
}

export function patchGE210HTML(original) {
  if(original.includes('id="gorbusIntro"')&&original.includes('id="toolboxCrowdBake"')&&original.includes('id="scriptDocumentTabs"'))return original;
  let html=original;
  html=html.replaceAll('Gorbus Engine 2.0.0','Gorbus Engine 2.1.0').replaceAll('GE 2.0.0 PATCHED','GE 2.1.0').replaceAll('2.0.0 Patched','2.1.0');
  html=replaceOnce(html,
    '<button class="start-nav-link" data-home-tab="templates">Plantillas</button>',
    '<button class="start-nav-link" data-home-tab="templates">Plantillas</button><button class="start-nav-link" data-home-tab="recent">Recientes</button><button class="start-nav-link" data-home-tab="archive">Archivo</button>',
    'launcher top tabs'
  );
  html=replaceOnce(html,
    '<button class="start-side-link" data-home-tab="templates"><span>▦</span> Plantillas</button>',
    '<button class="start-side-link" data-home-tab="templates"><span>▦</span> Plantillas</button><button class="start-side-link" data-home-tab="recent"><span>◷</span> Recientes</button><button class="start-side-link" data-home-tab="archive"><span>▤</span> Archivo <b id="homeArchiveCount">0</b></button>',
    'launcher sidebar recent archive'
  );
  html=replaceOnce(html,
    '<div class="start-resource"><span class="resource-dot purple"></span><div><strong>Aprende Gorbus</strong><small>Guías y primeros pasos</small></div></div>',
    '<button type="button" class="start-resource" id="startGuideResource"><span class="resource-dot purple"></span><div><strong>Aprende Gorbus</strong><small>Guías y primeros pasos</small></div></button>',
    'make guide resource functional'
  );
  html=replaceOnce(html,
    '<div class="start-resource"><span class="resource-dot mint"></span><div><strong>Documentación</strong><small>API, Luau y componentes</small></div></div>',
    '<button type="button" class="start-resource" id="docsResource"><span class="resource-dot mint"></span><div><strong>Documentación</strong><small>API, Luau y componentes</small></div></button>',
    'make documentation resource functional'
  );
  html=replaceOnce(html,
    '<div class="home-welcome-row"><div><div class="eyebrow">BIBLIOTECA</div><h1>Mis proyectos</h1><p>Abre tus mundos recientes o importa un archivo .gorbus.</p></div><button class="hero-button compact" id="projectsCreateProject">＋ Nuevo proyecto</button></div>',
    '<div class="home-welcome-row"><div><div class="eyebrow">BIBLIOTECA DE JUEGOS</div><h1>Mis juegos</h1><p>Capturas reales de tus proyectos, portadas personalizadas y acceso rápido.</p></div><div class="library-toolbar"><input id="projectLibrarySearch" type="search" placeholder="Buscar proyectos…" aria-label="Buscar proyectos"><button class="hero-button compact" id="projectsCreateProject">＋ Nuevo proyecto</button></div></div>',
    'project library toolbar'
  );
  html=replaceOnce(html,
    '        <section id="homeViewTemplates" class="home-view hidden">',
    '        <section id="homeViewRecent" class="home-view hidden"><div class="home-welcome-row"><div><div class="eyebrow">ACTIVIDAD</div><h1>Recientes</h1><p>Continúa trabajando en tus mundos más recientes.</p></div></div><div id="recentAllProjectGrid" class="all-project-grid"></div></section>\n        <section id="homeViewArchive" class="home-view hidden"><div class="home-welcome-row"><div><div class="eyebrow">BIBLIOTECA</div><h1>Archivo</h1><p>Proyectos archivados, listos para restaurar.</p></div></div><div id="archiveProjectGrid" class="all-project-grid"></div></section>\n        <section id="homeViewTemplates" class="home-view hidden">',
    'launcher recent and archive views'
  );
  const fpsTemplateAnchor='<button class="template-card" data-template="platformer"><div class="template-art art-platformer">';
  const fpsTemplateCard='<button class="template-card" data-template="fps"><div class="template-art art-fps"><span class="fps-crosshair">＋</span><span class="fps-floor"></span></div><div class="template-card-info"><div><strong>Primera persona</strong><small>Cápsula real y cámara FPS.</small></div><span class="template-type">3D</span></div></button>';
  if(html.includes(fpsTemplateAnchor)) html=html.replaceAll(fpsTemplateAnchor,fpsTemplateCard+fpsTemplateAnchor);
  if(!html.includes('id="webPreviewBtn"')) html=html.replace('<button id="mode2dBtn"', '<button id="webUIBuilderBtn" class="mini-toggle" title="Constructor de interfaz Web">UI</button><button id="webPreviewBtn" class="mini-toggle" title="Vista previa de Web/index.html">▣</button><button id="mode2dBtn"');
  html=html.replaceAll('GORBUS ENGINE · 2.0.0 PATCHED','GORBUS ENGINE · 2.1.0').replaceAll('Gorbus Engine 2.0.0','Gorbus Engine 2.1.0').replaceAll('2.0.0 PATCHED','2.1.0 RELEASE');
  html=html.replaceAll('class="start-version">2.0.0','class="start-version">2.1.0');
  html=replaceOnce(html,
    '<button class="toolbox-item" data-toolbox-category="assets" data-toolbox-label="Nuevo script Luau" data-toolbox-action="script"><span class="toolbox-preview preview-luau">λ</span><strong>Nuevo script</strong><small>Luau</small></button>',
    '<button class="toolbox-item" data-toolbox-category="assets" data-toolbox-label="Nuevo script Luau" data-toolbox-action="script"><span class="toolbox-preview preview-luau">λ</span><strong>Nuevo script</strong><small>Luau</small></button><button class="toolbox-item" id="toolboxCrowdBake" data-toolbox-category="assets" data-toolbox-label="Crowd Bake 500"><span class="toolbox-preview">▥</span><strong>Crowd Bake</strong><small>500 instancias</small></button><button class="toolbox-item" data-toolbox-category="assets" data-toolbox-label="Árbol procedural" data-gorbus-asset="tree"><span class="toolbox-preview">♣</span><strong>Árbol</strong><small>Procedural</small></button><button class="toolbox-item" data-toolbox-category="assets" data-toolbox-label="Roca procedural" data-gorbus-asset="rock"><span class="toolbox-preview">◆</span><strong>Roca</strong><small>Procedural</small></button><button class="toolbox-item" data-toolbox-category="assets" data-toolbox-label="Caja procedural" data-gorbus-asset="crate"><span class="toolbox-preview">▣</span><strong>Caja</strong><small>Procedural</small></button><button class="toolbox-item" data-toolbox-category="assets" data-toolbox-label="Farola procedural" data-gorbus-asset="lamp"><span class="toolbox-preview">☼</span><strong>Farola</strong><small>Procedural</small></button><button class="toolbox-item" data-toolbox-category="assets" data-toolbox-label="Escaleras" data-gorbus-asset="stairs"><span class="toolbox-preview">▤</span><strong>Escaleras</strong><small>Procedural</small></button>',
    'procedural asset toolbox'
  );
  html=replaceOnce(html,
    '<div class="script-toolbar"><div class="script-file"><span class="luau-icon">λ</span><strong>main.luau</strong><small id="luaStatus">Preparando Luau…</small></div>',
    '<div class="script-toolbar"><div class="script-file"><span class="luau-icon">λ</span><strong id="scriptWindowFileName">main.luau</strong><small id="luaStatus">Preparando Luau…</small></div>',
    'script window active path label'
  );
  html=replaceOnce(html,
    '<button id="scriptResetBtn" title="Restaurar ejemplo">Restaurar</button>',
    '<button id="scriptNewFileBtn" title="Crear nueva ventana de código">＋ Ventana</button><button id="scriptResetBtn" title="Restaurar ejemplo">Restaurar</button>',
    'script editor new file button'
  );
  html=replaceOnce(html,
    '<textarea id="luaEditor" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" aria-label="Editor de scripts Luau"></textarea>',
    '<div id="scriptDocumentTabs" class="script-document-tabs"></div><div id="scriptEditorShell" class="script-editor-shell"><div id="luaLineNumbers" class="script-line-numbers">1</div><pre id="luaHighlight" class="script-highlight" aria-hidden="true"></pre><textarea id="luaEditor" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" aria-label="Editor de scripts Luau"></textarea></div>',
    'script editor multi tab window and syntax overlay'
  );
  html=replaceOnce(html,
    '<div class="gorbus-ai-prompt-footer"><span>Enter para enviar · Shift + Enter para salto de línea</span><button id="gorbusAiSend" type="submit"><span>Enviar</span> ↑</button></div>',
    '<div class="gorbus-ai-prompt-footer"><span>Enter para enviar · Shift + Enter para salto de línea</span><button id="gorbusHtmlPortBtn" type="button" class="gorbus-html-port-button">↥ Portar HTML</button><button id="gorbusAiSend" type="submit"><span>Enviar</span> ↑</button></div>',
    'HTML migration action inside AI'
  );
  html=replaceOnce(html,
    '<div id="homeCreateBackdrop" class="home-modal-backdrop hidden">',
    '<div id="gorbusIntro" class="gorbus-intro" role="dialog" aria-modal="true"><div class="gorbus-intro-orbit"></div><div class="gorbus-intro-card"><div class="gorbus-intro-mark">G</div><div class="eyebrow">GORBUS ENGINE · 2.1.0</div><h1>Construye mundos.<br><em>Da vida a tus ideas.</em></h1><p>Editor 2D/3D, física Rapier, scripts Luau, herramientas de diseño de mundos y Gorbus AI para ayudarte a construir y portar tus juegos.</p><div class="gorbus-intro-actions"><label><input id="gorbusIntroNever" type="checkbox"> No volver a mostrar</label><button id="gorbusIntroContinue" type="button">Empezar a crear →</button></div></div></div>\n  <div id="homeCreateBackdrop" class="home-modal-backdrop hidden">',
    'Gorbus intro overlay'
  );
  html=replaceOnce(html,
    '<input type="file" id="sceneFileInput" accept=".json,.gorbus" hidden />',
    '<input type="file" id="sceneFileInput" accept=".json,.gorbus" hidden /><input id="projectCoverInput" type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" hidden><input id="gorbusHtmlPortInput" type="file" accept=".html,.htm,.css,.js,.json,text/html,text/css,application/javascript,application/json" multiple hidden>',
    'release project file inputs'
  );
  return html;
}

export function patchGE210CSS(original) {
  if (original.includes('/* Gorbus Engine 2.1.0 Release UI */')) return original;
  return original + String.raw`

/* Gorbus Engine 2.1.0 Release UI */
:root{--accent:#8d7aff;--accent-rgb:141,122,255;--launcher-bg:#0d1016;--launcher-panel:#151a23;--launcher-line:#2b3340;--launcher-text:#e7ebf3;--launcher-muted:#8995a8}
.start-screen{background:radial-gradient(ellipse at 75% 4%,#282044 0,transparent 30%),linear-gradient(145deg,#11151d,#0b0e14 65%);color:var(--launcher-text)}
.start-topbar{background:#121720eF;border-bottom:1px solid var(--launcher-line);backdrop-filter:blur(16px)}
.start-sidebar{background:#11161f;border-right:1px solid var(--launcher-line)}
.start-side-link{border-radius:8px;margin:2px 9px;width:calc(100% - 18px);transition:background .16s,border-color .16s}.start-side-link.active{background:#29243f;border-left:2px solid #9a87ff;color:#fff}.start-side-link:hover{background:#202735}
.start-resource{width:100%;display:flex;align-items:center;gap:10px;padding:10px 12px;border:0;border-radius:8px;background:transparent;color:inherit;text-align:left;cursor:pointer}.start-resource:hover{background:#202735}
.start-main{max-width:none}.home-view{max-width:1420px;margin:0 auto}.home-welcome-row h1{font-size:clamp(25px,3vw,34px);letter-spacing:-.7px}.home-hero{border:1px solid #413a62;border-radius:18px;background:radial-gradient(ellipse at 85% 50%,#342b5a,#1b1b2c 44%,#171c27);box-shadow:0 20px 55px #0005}.hero-button,.start-create-btn{border-radius:9px;box-shadow:0 8px 26px #7861ed35}.template-card{border:1px solid #303948;border-radius:12px;background:#171d27;overflow:hidden;transition:transform .18s,border-color .18s,box-shadow .18s}.template-card:hover{transform:translateY(-3px);border-color:#7e70d3;box-shadow:0 10px 26px #0004}
.all-project-grid,.recent-project-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:15px}.library-project-card{min-width:0;overflow:hidden;border:1px solid #2e3746;border-radius:12px;background:linear-gradient(180deg,#1a202b,#141922);transition:transform .18s,border-color .18s,box-shadow .18s}.library-project-card:hover{transform:translateY(-3px);border-color:#7669c4;box-shadow:0 15px 32px #0005}.library-project-cover{position:relative;display:block;width:100%;aspect-ratio:16/9;overflow:hidden;border:0;background:#0e131b;padding:0;cursor:pointer}.library-project-cover img{display:block;width:100%;height:100%;object-fit:cover}.library-project-cover .recent-card-art{position:absolute;inset:0}.library-project-meta{display:flex;flex-direction:column;gap:5px;padding:11px 12px 8px}.library-project-meta strong{font-size:12px;color:#edf0f7;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.library-project-meta small{font-size:9px;color:#8995a8}.library-project-actions{display:flex;justify-content:space-between;gap:8px;padding:0 10px 10px}.library-project-actions button{padding:6px 9px;border:1px solid #374255;border-radius:6px;background:#222a38;color:#b9c3d4;font-size:9px;cursor:pointer}.library-project-actions button:hover{border-color:#8b7aff;color:#fff}.library-toolbar{display:flex;align-items:center;gap:10px}.library-toolbar input{width:min(270px,40vw);height:36px;padding:0 11px;border:1px solid #384456;border-radius:8px;background:#171d27;color:#e9edf4;outline:none}.library-toolbar input:focus{border-color:#8878ea}.homeViewRecent,.homeViewArchive{min-height:300px}
.art-fps{position:relative;overflow:hidden;background:radial-gradient(circle at 50% 30%,#394d76,#111b2e 67%)}.fps-floor{position:absolute;left:8%;right:8%;bottom:-25%;height:70%;background:repeating-linear-gradient(90deg,transparent 0 42px,#91b6ff22 43px 44px),repeating-linear-gradient(0deg,#253b56 0 30px,#314d6a 31px 32px);transform:perspective(150px) rotateX(38deg)}.fps-crosshair{position:absolute;left:50%;top:43%;transform:translate(-50%,-50%);z-index:2;color:#fff;font-size:33px;text-shadow:0 0 18px #98bfff}
.gorbus-intro{position:fixed;inset:0;z-index:1000;display:grid;place-items:center;overflow:hidden;background:radial-gradient(circle at 50% 40%,#28234a,#080b11 68%);opacity:1;transition:opacity .45s,visibility .45s}.gorbus-intro.dismissed{opacity:0;visibility:hidden;pointer-events:none}.gorbus-intro-card{position:relative;z-index:2;width:min(620px,90vw);padding:clamp(24px,5vw,52px);border:1px solid #6657a0;border-radius:20px;background:#141a26eF;box-shadow:0 26px 90px #0009;text-align:center}.gorbus-intro-mark{display:grid;place-items:center;width:62px;height:62px;margin:0 auto 20px;border:1px solid #a48aff;border-radius:18px;background:linear-gradient(145deg,#7863dc,#30264f);font-size:33px;font-weight:900;color:#fff}.gorbus-intro-card h1{margin:10px 0;font-size:clamp(27px,5vw,45px);line-height:1.12;letter-spacing:-1px}.gorbus-intro-card h1 em{color:#b4a5ff;font-style:normal}.gorbus-intro-card p{max-width:480px;margin:0 auto;color:#a8b2c4;font-size:13px;line-height:1.8}.gorbus-intro-actions{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:27px}.gorbus-intro-actions label{display:flex;align-items:center;gap:7px;color:#a4aec0;font-size:10px}.gorbus-intro-actions button{height:40px;padding:0 17px;border:1px solid #9a8aff;border-radius:8px;background:#6c5ac2;color:#fff;font-weight:700;cursor:pointer}.gorbus-intro-orbit{position:absolute;width:min(75vw,700px);aspect-ratio:1;border:1px solid #8a7aff20;border-radius:50%;box-shadow:0 0 80px #7662df22,inset 0 0 80px #7662df11}
.script-document-tabs{display:flex;align-items:stretch;gap:2px;min-height:32px;overflow:auto;background:#141923;border-bottom:1px solid #303a4a;padding:3px 6px 0}.script-document-tab,.script-document-add{height:28px;max-width:190px;padding:0 11px;border:1px solid transparent;border-radius:5px 5px 0 0;background:transparent;color:#9da8ba;font:9px var(--mono);white-space:nowrap;cursor:pointer}.script-document-tab.active{border-color:#3a4659;border-bottom-color:#1a202b;background:#242c3a;color:#ecedfb}.script-document-add{font-size:17px;color:#c1b6ff}.script-editor-shell{position:relative;display:flex;flex:1;min-height:130px;overflow:hidden;background:#171c25}.script-line-numbers{position:relative;z-index:3;flex:0 0 42px;overflow:hidden;padding:10px 8px 18px 0;border-right:1px solid #29313e;background:#151a22;color:#576477;text-align:right;white-space:pre;font:11px/1.55 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;user-select:none}.script-highlight{position:absolute;z-index:1;inset:0 0 0 42px;margin:0;padding:10px 13px 18px;overflow:hidden;pointer-events:none;color:#d7deec;font:11px/1.55 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;tab-size:4;white-space:pre}.script-highlight .syntax-comment{color:#76869b}.script-highlight .syntax-string{color:#b9dca4}.script-highlight .syntax-keyword{color:#c6a9ff}.script-highlight .syntax-type{color:#80c8e8}.script-highlight .syntax-number{color:#e5b47a}#luaEditor{position:relative;z-index:2;flex:1;min-width:0;min-height:130px;width:100%;resize:none;padding:10px 13px;border:0;outline:0;background:transparent;color:transparent;-webkit-text-fill-color:transparent;caret-color:#fff;text-shadow:0 0 0 transparent;font:11px/1.55 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;tab-size:4;white-space:pre;overflow:auto}#luaEditor::selection{background:#7463c866;color:transparent}.scripts-content{min-height:0}.script-toolbar{flex-wrap:wrap}.script-actions button{white-space:nowrap}
.gorbus-web-preview-frame,#gorbusWebPreviewFrame{position:absolute;z-index:70;inset:0;width:100%;height:100%;border:0;background:#fff}.gorbus-web-preview-close{position:absolute;z-index:75;right:12px;top:12px;padding:7px 10px;border:1px solid #5b6280;border-radius:7px;background:#161c28;color:#fff;cursor:pointer}.gorbus-html-port-button{height:29px;padding:0 9px;border:1px solid #6c61ad;border-radius:6px;background:#25223c;color:#c9c0ff;font-size:9px;cursor:pointer}.gorbus-html-port-button:hover{background:#39315c;color:#fff}#webUIBuilderBtn{min-width:30px;font-size:9px;font-weight:800;color:#c5bbff}
@media(max-width:900px){.start-right-rail{display:none}.start-sidebar{width:185px;min-width:185px}.start-layout{grid-template-columns:185px minmax(0,1fr)}.library-toolbar{align-items:stretch;flex-direction:column}.library-toolbar input{width:100%}.all-project-grid,.recent-project-grid{grid-template-columns:repeat(auto-fill,minmax(165px,1fr))}}
@media(max-width:620px){.start-topbar{height:auto;min-height:58px;flex-wrap:wrap}.start-nav{order:3;width:100%;overflow:auto}.start-sidebar{display:none}.start-layout{display:block}.start-main{padding:18px 12px}.gorbus-intro-actions{align-items:stretch;flex-direction:column}.gorbus-intro-actions button{width:100%}.script-toolbar{height:auto;min-height:45px;padding:6px}.script-actions{flex-wrap:wrap}.script-actions button{font-size:8px}.script-document-tab{max-width:125px}.all-project-grid,.recent-project-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}}
`;
}
