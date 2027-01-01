import test from 'node:test';import assert from 'node:assert';import fs from 'node:fs';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('boot screen paints during load with progress + error surface',()=>{
  const h=read('index.html'),m=read('src/main.js');
  assert.match(h,/id="boot-msg"/);assert.match(h,/__dragonLegendsBootError/);
  assert.ok((m.match(/await bootStep\(/g)||[]).length>=6);
});
test('initial quality adapts to device, ready signal after first frame',()=>{
  const m=read('src/main.js');
  assert.match(m,/swiftshader\|llvmpipe\|software/i);
  assert.match(m,/applyQuality\(3\)/);assert.match(m,/applyQuality\(2\)/);
  assert.match(m,/__dragonLegendsReady=performance\.now\(\)/);
  assert.match(m,/nowMs-bootNow>1500/);
});
