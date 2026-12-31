import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('v11 version + vendor split + boot screen wiring',()=>{
  assert.equal(JSON.parse(read('package.json')).version,'11.0.0');
  assert.match(read('vite.config.js'),/manualChunks/);
  assert.match(read('vite.config.js'),/node_modules\/three/);
  assert.match(read('index.html'),/id="boot"/);
  assert.match(read('src/main.js'),/getElementById\('boot'\)/);
});
test('all major systems wired in main loop with isolation',()=>{
  const m=read('src/main.js');
  for(const s of ['Riding','Dragon AI','Combat','Egg system','Sanctuary','Palace','Adventure','Dungeons','Atmosphere','Render'])
    assert.ok(m.includes(`safe('${s}'`),s);
  assert.match(m,/adaptive quality/i);
  assert.match(m,/crystalT/); // throttled proximity scan
});
test('no new dependencies, save keys unchanged',()=>{
  const pkg=JSON.parse(read('package.json'));
  assert.deepEqual(Object.keys(pkg.dependencies),['three']);
  assert.match(read('src/dragon/save.js'),/dragonLegendsV4/);
});
test('hud responsive breakpoints present',()=>{
  const css=read('src/style.css');
  for(const q of ['max-width:1280px','max-width:760px','max-width:640px','prefers-reduced-motion'])
    assert.ok(css.includes(q),q);
});
test('audio assets referenced by generators exist',()=>{
  const files=fs.readdirSync(new URL('../public/audio',import.meta.url));
  assert.ok(files.length>=50,files.length);
  for(const f of files)assert.ok(fs.statSync(new URL('../public/audio/'+f,import.meta.url)).size>0,f);
});
