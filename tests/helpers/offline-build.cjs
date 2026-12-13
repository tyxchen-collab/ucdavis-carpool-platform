// Build/test process only; never imported by application routes or deployments.
// Inherited via NODE_OPTIONS by Next build workers. No real .env file is changed.
process.env.DAVIS_AUTH_READY = 'false';
process.env.DAVIS_PARTICIPATION_READY = 'false';
process.env.NEXT_PUBLIC_SUPABASE_URL = '';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = '';
process.env.NEXT_TELEMETRY_DISABLED = '1';
const deny = () => { throw new Error('Offline build forbids network access'); };
globalThis.fetch = deny;
for (const name of ['node:http', 'node:https']) {
  const transport = require(name);
  transport.request = deny;
  transport.get = deny;
}
require('node:net').Socket.prototype.connect = deny;
require('node:tls').connect = deny;
