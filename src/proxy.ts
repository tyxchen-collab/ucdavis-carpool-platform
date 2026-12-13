import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { localPublicConfig } from '@/lib/auth-policy';
import {authCookieOptions,authCookieWrite} from '@/lib/supabase/cookie-policy';
import {enforceAdmission} from '@/lib/supabase/admission';
export async function proxy(request: NextRequest) {
  const config = localPublicConfig(process.env);
  let response = NextResponse.next({ request });
  response.headers.set('Cache-Control', 'private, no-store');
  if (!config) return response;
  const client = enforceAdmission(createServerClient(config.url, config.key, {
    cookieOptions: authCookieOptions(config),
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(values, headers) {
        values.forEach(({ name, value }) => request.cookies.set(name, value));
        // Forward refreshed cookies to Server Components as well as the browser.
        response = NextResponse.next({ request });
        response.headers.set('Cache-Control', 'private, no-store');
        values.forEach(({ name, value, options }) => response.cookies.set(name, value, authCookieWrite(config,name,value,options)));
        Object.entries(headers).forEach(([name, value]) => response.headers.set(name, value));
      },
    },
  }));
  try { await client.auth.getUser(); } catch { /* Protected pages/actions fail closed independently. */ }
  return response;
}
export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'] };
