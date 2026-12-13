'use server';
import { participationPrincipal } from '@/lib/participation-principal';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { createParticipationStore } from '@/lib/participation-store';
import {
  participationEnabled, participationDisabled, readParticipationForm, parseMutation, mutateParticipation,
  type ParticipationAction, type ParticipationActionState, type ParticipationResult, type RequestReceipt,
} from '@/lib/participation';

async function execute(action: ParticipationAction, form: FormData, expectedPrincipal: string): Promise<ParticipationResult<RequestReceipt>> {
  // Check before client creation/authentication; hidden action invocation is gated
  // independently of future UI. No environment file is changed by these actions.
  if (!participationEnabled(process.env)) return participationDisabled();
  const raw = readParticipationForm(action,form);
  if (!parseMutation(action,raw)) return {status:'invalid',message:'申请信息无效，请重新查看后再试。'};
  let client;
  try { client = await createClient(); }
  catch { return {status:'error',message:'本地服务暂时不可用，请稍后重试。'}; }
  if (!client) return {status:'permission',message:'请先登录并验证有效的 UC Davis 邮箱。'};
  const result = await mutateParticipation(action,raw,{
    enabled:participationEnabled(process.env),
    getUser:async () => {
      const {data,error} = await client.auth.getUser();
      return error || !data.user || participationPrincipal(data.user.id)!==expectedPrincipal ? null : data.user;
    },
    store:createParticipationStore(client),
  });
  if (result.status === 'ok') {
    // Invalidation failure must never turn a verified committed RPC into a
    // mutation failure/retry prompt. A future UI can refresh its read separately.
    try {
      const input = parseMutation(action,raw)!;
      revalidatePath('/dashboard');
      revalidatePath(`/dashboard/trips/${input.tripId}/requests`);
      revalidatePath(`/trips/${input.tripId}`);
    } catch { /* Receipt remains authoritative; no second mutation. */ }
  }
  return result;
}

// Previous action state is untrusted and unused. Decisions are fixed by exports,
// never by a submitted decision, owner/user ID, RPC name, or redirect URL.
export async function requestParticipation(_previous: ParticipationActionState, form: FormData, expectedPrincipal: string) { return execute('request',form,expectedPrincipal); }
export async function withdrawParticipation(_previous: ParticipationActionState, form: FormData, expectedPrincipal: string) { return execute('withdraw',form,expectedPrincipal); }
export async function approveParticipation(_previous: ParticipationActionState, form: FormData, expectedPrincipal: string) { return execute('approve',form,expectedPrincipal); }
export async function rejectParticipation(_previous: ParticipationActionState, form: FormData, expectedPrincipal: string) { return execute('reject',form,expectedPrincipal); }
