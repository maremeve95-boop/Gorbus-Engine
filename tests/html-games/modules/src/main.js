import { Engine, loadData, where } from './engine.js';
import { add, tpl, re } from 'util/math.js';
const e = new Engine();
const lvl = await import('../levels/l1.js');
const name = './levels/l' + 1 + '.js';
const dynamic = await import(name.replace('./levels','../levels'));
const info = await loadData();
window.__mod = { title: e.title, area: e.area, add: add(1,2), lvl: lvl.default, dynamic: dynamic.default, info, side: globalThis.__side, tpl, reOk: re.test('/// not a comment'), whereIsVirtual: where.startsWith('https://ge-game.invalid/') };
console.log('modulos ok');
