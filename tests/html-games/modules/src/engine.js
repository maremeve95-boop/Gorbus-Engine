import config from 'cfg';
import { mul } from 'util/math.js';
import './side-effect.js';
export class Engine { constructor(){ this.title=config.title; this.area=mul(config.speed,4);} }
export const where = import.meta.url;
export async function loadData(){ const r = await fetch(new URL('../data/info.json', import.meta.url)); return r.json(); }
