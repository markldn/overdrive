// Adapted from pack_webgl_demo. Run from the project root with esbuild 0.25.
import fs from 'node:fs';
import path from 'node:path';
const {build} = await import(process.env.ESBUILD || 'esbuild');
const read = file=>fs.readFileSync(file,'utf8');
const page=read(process.argv[3]||'index.html').replace(/<script type="importmap">[\s\S]*?<\/script>/,'');
const moduleTag=/<script type="module">([\s\S]*?)<\/script>/;
const main=page.match(moduleTag)[1]
  .replace("await (await fetch('./audio_analysis/audio_timeline.json')).json()",()=>read('audio_analysis/audio_timeline.json'))
  .replace('await import(path)',()=> 'await ({'+
    [...page.matchAll(/await load\('([^']+)'/g)].map(([,file])=>JSON.stringify(file)+':()=>import('+JSON.stringify(file)+')').join(',')+'})[path]()');
const result=await build({
  stdin:{contents:main,resolveDir:path.dirname(path.resolve(process.argv[3]||"index.html"))},bundle:true,format:'esm',target:'es2022',
  alias:{'three/addons':path.resolve('js/vendor/examples/jsm'),'three':path.resolve('js/vendor/build/three.module.min.js')},
  minify:true,write:false
});
const code=result.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
fs.writeFileSync(process.argv[2]||'overdrive.html',page.replace(moduleTag,()=>
  '<!-- Three.js\n'+read('js/vendor/LICENSE')+'-->\n<script type="module">'+code+'</script>'));
