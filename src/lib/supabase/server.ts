import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { localPublicConfig } from '@/lib/auth-policy';
import {authCookieOptions,authCookieWrite} from './cookie-policy';
import {enforceAdmission} from './admission';
export async function createClient() {
  const store = await cookies();
  const config = localPublicConfig(process.env);
  if (!config) return null;
  return enforceAdmission(createServerClient(config.url, config.key, {
    global: { fetch: (input,init) => fetch(input,{...init,cache:'no-store'}) },
    cookieOptions: authCookieOptions(config),
    cookies: {
      getAll: () => store.getAll(),
      setAll(values) {
        // Server Components cannot write cookies. Proxy handles refresh there.
        try { values.forEach(({ name, value, options }) => store.set(name, value, authCookieWrite(config,name,value,options))); }
        catch { /* Only read-only render contexts rely on Proxy. */ }
      },
    },
  }));
}
