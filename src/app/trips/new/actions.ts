'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { readTripFormData } from '@/lib/trip-input';
import { createTripStore } from '@/lib/trip-store';
import { publishTripIntent, type PublishResult } from '@/lib/trip-publishing';

export async function publishTrip(_state: PublishResult, form: FormData): Promise<PublishResult> {
  let client;
  try { client = await createClient(); }
  catch { return { status: 'error', message: '本地服务暂时不可用，请稍后重试。' }; }
  if (!client) return { status: 'permission', message: '请先登录并完成 UC Davis 邮箱验证。' };
  const result = await publishTripIntent(readTripFormData(form), {
    getUser: async () => { const { data, error } = await client.auth.getUser(); return error ? null : data.user; },
    store: createTripStore(client),
  });
  if (result.status !== 'published') return result;
  revalidatePath('/dashboard');
  // The client navigates only after this verified result. Returning success lets
  // it retain the same intent if the Server Action response is lost in transit.
  return result;
}
