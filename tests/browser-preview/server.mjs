// Isolated synthetic preview. Not a Next route; no .env or real client is loaded.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),webpack=require('next/dist/compiled/webpack/webpack').webpack;
const folder=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(folder,'../..'),output=path.join(folder,'.build');
const boundary=path.join(folder,'boundaries.tsx');
const aliases=Object.fromEntries(['next/navigation','next/link','@/lib/auth','@/lib/supabase/server','@/lib/trip-browse-store','@/lib/participation-page','@/app/participation/actions','@/app/participation/recovery','@/app/trips/new/actions','@/lib/conversation-store','@/app/conversation/actions'].map(name=>[name+'$',boundary]));
const compiler=webpack({mode:'development',target:'web',devtool:false,entry:path.join(folder,'app.tsx'),output:{path:output,filename:'bundle.js'},resolve:{extensions:['.tsx','.ts','.mjs','.js'],alias:{...aliases,'@':path.join(root,'src')}},module:{rules:[{test:/\.tsx?$/,exclude:/node_modules/,use:path.join(folder,'swc.cjs')}]},plugins:[new webpack.ProvidePlugin({Buffer:[path.join(folder,'buffer.cjs'),'Buffer']}),new webpack.DefinePlugin({'process.env':JSON.stringify({DAVIS_PARTICIPATION_READY:'false',DAVIS_AUTH_READY:'false',NODE_ENV:'development'})})],performance:{hints:false}});
await new Promise((resolve,reject)=>compiler.run((error,stats)=>{compiler.close(()=>{});if(error||stats.hasErrors())reject(error||Error(stats.toString({all:false,errors:true})));else resolve();}));
const postcss=require('postcss'),tailwind=require('@tailwindcss/postcss');
const css=await postcss([tailwind()]).process(await fs.readFile(path.join(root,'src/app/globals.css'),'utf8'),{from:path.join(root,'src/app/globals.css')});
const extra='.preview-banner{background:#243f2d;color:#fffdf4;padding:10px 16px;text-align:center;font-size:13px}.preview-tools{padding-block:12px;border-bottom:1px solid #dce3d6}.preview-tools summary{cursor:pointer;min-height:30px}.preview-tools nav,.preview-tools form{display:flex;flex-wrap:wrap;gap:14px;margin-block:12px}.preview-tools label{display:grid;gap:5px}.preview-tools a{text-decoration:underline}.preview-tools select,.preview-tools button{border:1px solid #76956c;padding:8px;border-radius:6px}.preview-tools a:focus-visible,summary:focus-visible{outline:3px solid #517d41;outline-offset:3px}';
const html='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Davis Carpool · 合成预览</title><link rel="stylesheet" href="/styles.css"></head><body><div id="root"></div><script src="/bundle.js" defer></script></body></html>';
const bundle=await fs.readFile(path.join(output,'bundle.js'));
const server=http.createServer((req,res)=>{
 if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return;}
 const pathname=new URL(req.url,'http://127.0.0.1').pathname;
 const asset=pathname==='/bundle.js'?[bundle,'text/javascript; charset=utf-8']:pathname==='/styles.css'?[css.css+'\n'+extra,'text/css; charset=utf-8']:['/','/preview'].includes(pathname)?[html,'text/html; charset=utf-8']:null;
 res.setHeader('Content-Security-Policy',"default-src 'self'; connect-src 'none'; img-src 'self' data:; style-src 'self'; script-src 'self'; form-action 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'");
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 if(!asset){res.writeHead(404);res.end();return;}res.setHeader('Content-Type',asset[1]);res.end(req.method==='HEAD'?'':asset[0]);
});
server.listen(4187,'127.0.0.1',()=>console.log('Synthetic-only preview: http://127.0.0.1:4187/preview (CSP connect-src none; production flags OFF)'));
