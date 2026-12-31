import {readdirSync,readFileSync,mkdirSync,writeFileSync,existsSync} from 'node:fs';
mkdirSync('public/audio',{recursive:true});
for(const f of readdirSync('audio-b64')){if(!f.endsWith('.wav.b64'))continue;const out='public/audio/'+f.slice(0,-4);if(!existsSync(out))writeFileSync(out,Buffer.from(readFileSync('audio-b64/'+f,'utf8'),'base64'));}
console.log('audio ready');
