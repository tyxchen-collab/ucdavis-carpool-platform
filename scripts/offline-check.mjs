// Small cross-platform launcher; reuses the existing offline transport guard.
import {spawnSync} from 'node:child_process';
import {readdirSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const mode=process.argv[2];
if(!['test','typecheck','build'].includes(mode)||process.argv.length!==3)throw Error('Expected test, typecheck or build');
if(readdirSync(root).some(n=>n.startsWith('.env')&&n!=='.env.example'))throw Error('Offline checks require a checkout without private .env files');
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('DAVIS_')&&!k.startsWith('VERCEL')&&!k.startsWith('NEXT_PUBLIC_SUPABASE')&&!k.startsWith('SUPABASE')&&!k.startsWith('PG')&&!['NODE_OPTIONS','DATABASE_URL'].includes(k)));
Object.assign(env,{DAVIS_AUTH_READY:'false',DAVIS_PILOT_ADMISSION_READY:'false',DAVIS_PARTICIPATION_READY:'false',DAVIS_CONVERSATION_READY:'false',DAVIS_MODERATION_READY:'false',DAVIS_INTEGRATION_MODE:'false',NEXT_TELEMETRY_DISABLED:'1',NODE_OPTIONS:'--require='+JSON.stringify(path.join(root,'tests/helpers/offline-build.cjs'))});
function run(args){const r=spawnSync(process.execPath,args,{cwd:root,env,stdio:'inherit',timeout:mode==='build'?300000:120000});if(r.error){console.error('OFFLINE_CHECK_FAILED');process.exit(1);}if(r.status!==0)process.exit(r.status??1);}
const next=path.join(root,'node_modules/next/dist/bin/next');
if(mode==='test')run(['--test','--test-reporter=tap',...readdirSync(path.join(root,'tests')).filter(n=>n.endsWith('.test.mjs')).sort().map(n=>'tests/'+n)]);
if(mode==='build')run([next,'build','--webpack']);
if(mode==='typecheck'){if(!existsSync(path.join(root,'next-env.d.ts')))run([next,'typegen']);run([path.join(root,'node_modules/typescript/bin/tsc'),'--noEmit','--incremental','false']);}
