export function normalizeEmail(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}
export function isUcdavisEmail(value: unknown): boolean {
  const email = normalizeEmail(value);
  return email.length <= 254 && /^[^@\s]+@ucdavis\.edu$/.test(email);
}
export function safeNext(value: unknown, fallback = '/dashboard'): string {
  // Only known protected destinations, never arbitrary paths, encodings or origins.
  return typeof value === 'string' && ((value === value.trim() && /^\/trips\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/conversation$/i.test(value)) || ['/dashboard', '/profile', '/trips/new', '/trips', '/operations/reports'].includes(value) || (value === value.trim() && /^\/dashboard\/trips\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/requests$/i.test(value)) || (value.length === 43 && /^\/trips\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))) ? value : fallback;
}
export type AuthUser = { id: string; email?: string; email_confirmed_at?: string; is_anonymous?: boolean; banned_until?: string | null };
export function isEligibleUser(user: AuthUser | null, now = Date.now()): boolean {
  return !!user && !!user.id && isUcdavisEmail(user.email) && !!user.email_confirmed_at &&
    Number.isFinite(Date.parse(user.email_confirmed_at)) && !user.is_anonymous &&
    (!user.banned_until || Date.parse(user.banned_until) <= now);
}
export function validateCredentials(email: string, password: string, registering: boolean): string | null {
  if (!isUcdavisEmail(email)) return '请使用以 @ucdavis.edu 结尾的 UC Davis 邮箱。';
  if (!password || password.length > 256 || (registering && password.length < 12))
    return registering ? '密码需为 12 至 256 个字符。' : '请输入有效的密码。';
  return null;
}
export function validateProfile(nickname: string, bio: string): string | null {
  if (!nickname || [...nickname].length > 30) return '称呼不能为空，且最多为 30 个字。';
  if ([...bio].length > 300) return '个人简介最多为 300 个字。';
  return null;
}
export function authError(code?: string): string {
  if (code === 'email_not_confirmed') return '请先验证邮箱，再登录。';
  if (code === 'invalid_credentials') return '邮箱或密码不正确，请重试。';
  if (['over_email_send_rate_limit', 'over_request_rate_limit'].includes(code || '')) return '操作过于频繁，请稍后再试。';
  if (code === 'weak_password') return '密码强度不足，请使用更长且不易猜测的密码。';
  if (code === 'otp_expired') return '验证链接已失效，请重新发送验证邮件。';
  return '暂时无法完成操作，请稍后重试。';
}
type AuthEnv=Record<string,string|undefined>;
const configurationError=()=>new Error('认证配置不可用。');
export function authOrigin(env:AuthEnv=process.env):string {
  if(env.DAVIS_INTEGRATION_MODE!==undefined&&!['true','false'].includes(env.DAVIS_INTEGRATION_MODE))throw configurationError();
  const hosted=env.VERCEL_ENV!==undefined||env.DAVIS_SUPABASE_PROJECT_REF!==undefined;
  if(hosted){
    if(env.VERCEL_ENV!=='production'||env.NODE_ENV!=='production'||env.DAVIS_INTEGRATION_MODE==='true')throw configurationError();
    const value=env.DAVIS_APP_ORIGIN;if(!value)throw configurationError();
    let u:URL;try{u=new URL(value);}catch{throw configurationError();}
    if(u.protocol!=='https:'||u.origin!==value||u.port||u.username||u.password||!u.hostname.includes('.')||u.hostname.length>253||!(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/).test(u.hostname)||/^[\d.]+$/.test(u.hostname)||u.hostname.includes(':')||/(^|\.)(localhost|local|internal|invalid|test)$/.test(u.hostname)||/\.(nip\.io|sslip\.io|localtest\.me)$/.test(u.hostname))throw configurationError();
    return value;
  }
  if(env.DAVIS_INTEGRATION_MODE==='true'){if(env.DAVIS_APP_ORIGIN!=='http://127.0.0.1:3100')throw configurationError();return env.DAVIS_APP_ORIGIN;}
  if(env.NODE_ENV==='production'||(env.DAVIS_APP_ORIGIN!==undefined&&env.DAVIS_APP_ORIGIN!=='http://127.0.0.1:3000'))throw configurationError();
  return 'http://127.0.0.1:3000';
}
export function localPublicConfig(env:AuthEnv) {
  if(env.DAVIS_AUTH_READY!=='true')return null;
  const origin=authOrigin(env),production=env.VERCEL_ENV==='production',integration=env.DAVIS_INTEGRATION_MODE==='true';
  const ref=env.DAVIS_SUPABASE_PROJECT_REF;
  if(production&&(!ref||!(/^[a-z0-9]{20}$/).test(ref)||env.DAVIS_PILOT_ADMISSION_READY!=='true'))throw configurationError();
  const url=env.NEXT_PUBLIC_SUPABASE_URL,key=env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const expectedUrl=production?`https://${ref}.supabase.co`:integration?'http://127.0.0.1:55421':'http://127.0.0.1:54321';
  if(url!==expectedUrl||!key)throw configurationError();
  if(!/^sb_publishable_[A-Za-z0-9_-]{12,}$/.test(key)){
    let payload;try{payload=JSON.parse(Buffer.from(key.split('.')[1],'base64url').toString());}catch{throw configurationError();}
    if(payload.role!=='anon'||(production&&payload.ref!==ref))throw configurationError();
  }
  return {url,key,origin,production,cookieName:production?`__Host-davis-${ref}-auth-token`:integration?'sb-davis-integration-auth-token':undefined};
}

// Provider boundary allows authentication tests without a running Auth server.
type PasswordAuth = {
  signInWithPassword(input: {email:string;password:string}): Promise<{data:{user:AuthUser|null};error:{code?:string}|null}>;
  getUser(): Promise<{data:{user:AuthUser|null};error:unknown}>;
  signOut(input:{scope:'local'}): Promise<{error:unknown}>;
};
export async function passwordLogin(auth:PasswordAuth,email:string,password:string):Promise<string|null> {
  const validation=validateCredentials(email,password,false);
  if(validation)return validation;
  try {
    const result=await auth.signInWithPassword({email:normalizeEmail(email),password});
    if(result.error)return authError(result.error.code);
    const current=await auth.getUser();
    if(current.error||!isEligibleUser(current.data.user)) {
      await auth.signOut({scope:'local'});
      return '请先验证有效的 UC Davis 邮箱，再登录。';
    }
    return null;
  }catch{return authError();}
}

export function validConfirmation(token: string | null, type: string | null): token is string {
  return !!token && token.length <= 2048 && type === 'email';
}

export const validAuthCode = (value:unknown):value is string => typeof value==='string' && value===value.trim() && /^[A-Za-z0-9_-]{16,512}$/.test(value);
