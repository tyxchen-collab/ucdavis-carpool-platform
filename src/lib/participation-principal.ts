import 'server-only';
import { createHash } from 'node:crypto';
// Opaque UI namespace, not a credential or an authorization claim. The server
// independently obtains auth.getUser() and applies eligibility/RPC checks.
export const participationPrincipal=(userId:string)=>createHash('sha256').update('davis-participation-v1:'+userId).digest('hex');
