// Test-only principals and records. Never imported by application routes.
export const trip='11111111-1111-1111-1111-111111111111';
export const otherTrip='22222222-2222-2222-2222-222222222222';
export const request='33333333-3333-3333-3333-333333333333';
export const principal='a'.repeat(64),otherPrincipal='b'.repeat(64);
export const user={id:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',email:'synthetic@ucdavis.edu',email_confirmed_at:'2026-01-01T00:00:00Z'};
export const receipt=(status='pending',patch={})=>({application_id:request,party_size:2,status,created_at:'2026-01-01T10:00:00.123456Z',updated_at:'2026-01-01T11:00:00Z',...patch});
export const mine=(status='pending',patch={})=>({...receipt(status),trip_id:trip,...patch});
export const capacity={trip_id:trip,recruitment_limit:6,approved_people:2,remaining_capacity:4};
export const futureTrip={id:trip,status:'active',origin:'Davis',destination:'SFO',departure_date:'2099-01-01',departure_time:'10:00:00'};
export function deferred(){let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};}
