importScripts('mathlib.js');
onmessage=async e=>{const r=await fetch('../assets/tex.png');const buf=await r.arrayBuffer();postMessage({fib:fib(e.data.n),bytes:buf.byteLength>0});};
