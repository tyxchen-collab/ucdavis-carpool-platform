import 'server-only';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';
import { isEligibleUser, safeNext } from '@/lib/auth-policy';
export const currentUser = cache(async () => {
  const client = await createClient();
  if (!client) return null;
  try {
    const { data, error } = await client.auth.getUser();
    return error ? null : data.user;
  } catch { return null; }
});
export async function requireUser(next: string) {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(safeNext(next))}`);
  if (!isEligibleUser(user)) redirect('/verify-email?reason=required');
  return user;
}
