import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeEmail,isUcdavisEmail,safeNext,isEligibleUser,validateCredentials,validateProfile,authError,localPublicConfig,passwordLogin,validConfirmation } from '../src/lib/auth-policy.ts';
globalThis.fetch=()=>{throw new Error('Offline authentication tests forbid network requests');};
const user={id:'test-id',email:'student@ucdavis.edu',email_confirmed_at:'2026-11-20T00:00:00Z'};
test('exact university domain rejects malformed addresses and lookalike domains',()=>{
 assert.equal(normalizeEmail(' Student@UCDAVIS.EDU '),'student@ucdavis.edu');assert.ok(isUcdavisEmail(' Student@UCDAVIS.EDU '));
 for(const value of ['x@dept.ucdavis.edu','x@ucdavis.edu.evil','x@evilucdavis.edu','x@@ucdavis.edu','@ucdavis.edu','x y@ucdavis.edu','x@ucdavis.edu\n.evil','x@ucdavıs.edu',null])assert.equal(isUcdavisEmail(value),false);
});
test('redirect allowlist rejects origins, encodings, nested redirects and control characters',()=>{
 for(const value of ['/profile','/trips/new','/dashboard'])assert.equal(safeNext(value),value);
 for(const value of ['https://evil.test','//evil.test','/\\evil.test','/%2f%2fevil.test','/profile?next=https://evil.test','/profile\n','/auth/confirm',['/profile'],null])assert.equal(safeNext(value),'/dashboard');
});
test('authorization requires a current verified university account',()=>{
 assert.ok(isEligibleUser(user));
 for(const candidate of [null,{...user,id:''},{...user,email_confirmed_at:undefined},{...user,email_confirmed_at:'invalid'},{...user,email:'x@example.invalid'},{...user,is_anonymous:true},{...user,banned_until:'2099-01-01'},{...user,banned_until:'invalid'}])assert.equal(isEligibleUser(candidate),false);
 assert.ok(isEligibleUser({...user,banned_until:'2020-01-01'}));
});
test('registration password and profile bounds',()=>{
 assert.equal(validateCredentials(user.email,'long-password-123',true),null);assert.ok(validateCredentials(user.email,'short',true));assert.ok(validateCredentials(user.email,'x'.repeat(257),false));
 assert.equal(validateProfile('同学',''),null);assert.ok(validateProfile('',''));assert.ok(validateProfile('字'.repeat(31),''));assert.ok(validateProfile('同学','字'.repeat(301)));
});
test('configuration defaults to disabled and rejects cloud URLs and privileged keys',()=>{
 assert.equal(localPublicConfig({}),null);
 const env={DAVIS_AUTH_READY:'true',NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:54321',NEXT_PUBLIC_SUPABASE_ANON_KEY:'sb_publishable_offline_test'};
 assert.equal(localPublicConfig(env).url,env.NEXT_PUBLIC_SUPABASE_URL);
 for(const url of ['https://example.supabase.co','http://127.0.0.1.evil:54321','http://localhost:54321'])assert.throws(()=>localPublicConfig({...env,NEXT_PUBLIC_SUPABASE_URL:url}));
 for(const key of ['sb_secret_test','bad',`x.${Buffer.from(JSON.stringify({role:'service_role'})).toString('base64url')}.x`])assert.throws(()=>localPublicConfig({...env,NEXT_PUBLIC_SUPABASE_ANON_KEY:key}));
 const anon=`x.${Buffer.from(JSON.stringify({role:'anon'})).toString('base64url')}.x`;assert.equal(localPublicConfig({...env,NEXT_PUBLIC_SUPABASE_ANON_KEY:anon}).key,anon);
});
function provider(current=user){
 const calls=[];return {calls,signInWithPassword:async input=>{calls.push(['login',input.email]);return {data:{user},error:null};},getUser:async()=>{calls.push(['getUser']);return {data:{user:current},error:null};},signOut:async()=>{calls.push(['logout']);return {error:null};}};
}
test('login checks fresh server user and signs out unverified or ineligible accounts',async()=>{
 const valid=provider();assert.equal(await passwordLogin(valid,' STUDENT@UCDAVIS.EDU ','password'),null);assert.deepEqual(valid.calls,[['login',user.email],['getUser']]);
 for(const invalid of [null,{...user,email_confirmed_at:undefined},{...user,email:'x@example.invalid'},{...user,is_anonymous:true}]){const auth=provider(invalid);assert.ok(await passwordLogin(auth,user.email,'password'));assert.equal(auth.calls.at(-1)[0],'logout');}
});
test('domain rejection precedes API calls; provider failures never authorize',async()=>{
 const auth=provider();assert.ok(await passwordLogin(auth,'x@example.invalid','password'));assert.deepEqual(auth.calls,[]);
 const invalid={...provider(),signInWithPassword:async()=>({data:{user:null},error:{code:'invalid_credentials'}})};assert.equal(await passwordLogin(invalid,user.email,'wrong'),authError('invalid_credentials'));
 const down={...provider(),getUser:async()=>{throw Error('private details');}};assert.equal(await passwordLogin(down,user.email,'password'),authError());
});
test('Chinese error messages suppress provider details',()=>{
 assert.match(authError('email_not_confirmed'),/验证/);assert.match(authError('over_request_rate_limit'),/频繁/);assert.equal(authError('secret provider details'),authError());
});

test('confirmation accepts only the configured email flow and bounded token input',()=>{
 assert.ok(validConfirmation('offline-token-hash','email'));
 for(const [token,type]of [[null,'email'],['','email'],['x'.repeat(2049),'email'],['hash','recovery'],['hash','invite'],['hash',null]])assert.equal(validConfirmation(token,type),false);
});
