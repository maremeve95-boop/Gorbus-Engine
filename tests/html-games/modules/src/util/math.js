export const add=(a,b)=>a+b;
export const re = /[/]+\/\/ not a comment/g; // regex with slashes
export const tpl = `${add(1,1)} import './fake.js' // in template`;
export * from './extra.js';
