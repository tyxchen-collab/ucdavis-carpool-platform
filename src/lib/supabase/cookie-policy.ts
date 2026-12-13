import type { CookieOptions } from '@supabase/ssr';
type Scope={production:boolean;cookieName?:string};
export function authCookieOptions(scope:Scope){return {...(scope.cookieName?{name:scope.cookieName}:{}),httpOnly:true,sameSite:'lax' as const,secure:scope.production,path:'/'};}
// Apply at BOTH actual write boundaries: SSR's storage adapter replaces maxAge.
export function authCookieWrite(scope:Scope,name:string,value:string,options:CookieOptions={},now=Date.now()):CookieOptions {
  const {domain:_domain,maxAge,expires,...rest}=options;
  const fixed={...rest,httpOnly:true,sameSite:'lax' as const,secure:scope.production,path:'/'};
  if(value===''||(maxAge!==undefined&&maxAge<=0)||(expires&&expires.getTime()<=now))return {...fixed,maxAge:0,expires:new Date(0)};
  if(!scope.production)return {...fixed,...(maxAge!==undefined?{maxAge}:{}),...(expires?{expires}:{})};
  // All verifier slots/index and their chunks: bounded to the supported one-hour
  // email flow. Session cookies have no persistent expiry; Auth controls tokens.
  if(/-code-verifier(?:\.\d+)?$/.test(name)){
    const age=Math.min(3600,maxAge??3600,expires?Math.max(0,Math.floor((expires.getTime()-now)/1000)):3600);
    return {...fixed,maxAge:age,expires:new Date(now+age*1000)};
  }
  return fixed;
}
