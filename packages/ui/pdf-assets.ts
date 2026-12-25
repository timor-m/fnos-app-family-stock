import {readFileSync,readdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname,join} from 'node:path';
import type {Plugin} from 'vite';

// PDF resources must stay local, including CJK character maps and image decoders.
export function pdfAssets():Plugin {
 const root=dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
 const assets=new Map<string,Buffer>();
 for(const directory of ['cmaps','standard_fonts','wasm'])for(const name of readdirSync(join(root,directory))){
  assets.set(`pdf-preview/${directory}/${name}`,readFileSync(join(root,directory,name)));
 }
 return {name:'document-pdf-assets',
  generateBundle(){for(const [fileName,source] of assets)this.emitFile({type:'asset',fileName,source});},
  configureServer(server){server.middlewares.use((req,res,next)=>{
   const path=(req.url||'').split('?')[0],base=server.config.base;
   const key=path.startsWith(base)?path.slice(base.length):'';
   const source=assets.get(key);if(!source)return next();
   res.setHeader('Content-Type',key.endsWith('.wasm')?'application/wasm':key.endsWith('.js')?'text/javascript':'application/octet-stream');
   res.end(source);
  });}
 };
}
