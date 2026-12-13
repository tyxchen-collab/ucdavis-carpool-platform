import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { authOrigin, isEligibleUser, validConfirmation, validAuthCode } from '@/lib/auth-policy';
export async function GET(request: NextRequest) {
  let origin:string;try{origin=authOrigin();}catch{return new Response('认证暂不可用',{status:503,headers:{'Cache-Control':'private, no-store'}});}
  // Never use an incoming Host/next parameter as the redirect destination.
  const responseTo = (path: string) => {
    const response = NextResponse.redirect(new URL(path, origin));
    response.headers.set('Cache-Control','private, no-store');
    response.headers.set('Referrer-Policy','no-referrer');
    return response;
  };
  const token = request.nextUrl.searchParams.get('token_hash');
  const code = request.nextUrl.searchParams.get('code');
  const tokenFlow = validConfirmation(token, request.nextUrl.searchParams.get('type'));
  const codeFlow = validAuthCode(code);
  if ((tokenFlow && codeFlow) || (!tokenFlow && !codeFlow) || (codeFlow && token!==null)) return responseTo('/verify-email?reason=expired');
  const client = await createClient();
  if (!client) return responseTo('/login');
  try {
    const { error } = codeFlow ? await client.auth.exchangeCodeForSession(code) : await client.auth.verifyOtp({ token_hash: token!, type: 'email' });
    if (!error) {
      const { data, error: userError } = await client.auth.getUser();
      if (!userError && isEligibleUser(data.user)) return responseTo('/profile');
      await client.auth.signOut({ scope: 'local' });
    }
  } catch { /* Never log tokens or provider responses. */ }
  return responseTo('/verify-email?reason=expired');
}
