import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
export const dynamic='force-dynamic';
export async function GET(){
  if(process.env.DAVIS_INTEGRATION_MODE!=='true'||process.env.DAVIS_APP_ORIGIN!=='http://127.0.0.1:3100'||process.env.NEXT_PUBLIC_SUPABASE_URL!=='http://127.0.0.1:55421')return new Response(null,{status:404});
  return new Response(await readFile(join(process.cwd(),'supabase/templates/confirmation.html'),'utf8'),{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store'}});
}
