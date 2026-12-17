import { binsDb } from '@/lib/bins/db';
import { LOGIN_TOKEN_MINUTES } from './config';
import { hashToken, newToken } from './session';

export interface BinUser {
  id: string;
  email: string;
  calendar_token: string;
}

export interface SavedAddress {
  gss_code: string;
  uprn: string;
  postcode: string;
  address: string;
}

const USER_COLS = 'id, email, calendar_token';
const ADDRESS_COLS = 'gss_code, uprn, postcode, address';

function check(error: { message: string } | null, what: string) {
  if (error) throw new Error(`[bins/accounts] ${what}: ${error.message}`);
}

/** Creates a single-use sign-in token and returns the raw value for the email link. */
export async function createLoginToken(email: string, now = new Date()): Promise<string> {
  // Housekeeping: drop links that expired more than a day ago.
  await binsDb
    .from('bin_login_tokens')
    .delete()
    .lt('expires_at', new Date(now.getTime() - 86_400_000).toISOString());

  const token = newToken();
  const { error } = await binsDb.from('bin_login_tokens').insert({
    token_hash: hashToken(token),
    email,
    expires_at: new Date(now.getTime() + LOGIN_TOKEN_MINUTES * 60_000).toISOString(),
  });
  check(error, 'create login token');
  return token;
}

/** Marks a token used and returns its email, or null if unknown, used or expired. */
export async function consumeLoginToken(token: string, now = new Date()): Promise<string | null> {
  const { data, error } = await binsDb
    .from('bin_login_tokens')
    .update({ used_at: now.toISOString() })
    .eq('token_hash', hashToken(token))
    .is('used_at', null)
    .gt('expires_at', now.toISOString())
    .select('email')
    .maybeSingle();
  check(error, 'consume login token');
  return (data as { email: string } | null)?.email ?? null;
}

export async function findOrCreateUser(email: string, now = new Date()): Promise<BinUser> {
  const existing = await binsDb.from('bin_users').select(USER_COLS).eq('email', email).maybeSingle();
  check(existing.error, 'find user');
  if (existing.data) {
    await binsDb.from('bin_users').update({ last_login_at: now.toISOString() }).eq('id', (existing.data as BinUser).id);
    return existing.data as BinUser;
  }
  const created = await binsDb
    .from('bin_users')
    .insert({ email, calendar_token: newToken(24), last_login_at: now.toISOString() })
    .select(USER_COLS)
    .single();
  if (created.error) {
    // Two links clicked at once: the other request created the row.
    const again = await binsDb.from('bin_users').select(USER_COLS).eq('email', email).maybeSingle();
    check(again.error, 'find user after insert');
    if (again.data) return again.data as BinUser;
    check(created.error, 'create user');
  }
  return created.data as BinUser;
}

export async function getUser(id: string): Promise<BinUser | null> {
  const { data, error } = await binsDb.from('bin_users').select(USER_COLS).eq('id', id).maybeSingle();
  check(error, 'get user');
  return (data as BinUser | null) ?? null;
}

export async function getUserByCalendarToken(token: string): Promise<BinUser | null> {
  const { data, error } = await binsDb.from('bin_users').select(USER_COLS).eq('calendar_token', token).maybeSingle();
  check(error, 'get user by calendar token');
  return (data as BinUser | null) ?? null;
}

export async function getSavedAddress(userId: string): Promise<SavedAddress | null> {
  const { data, error } = await binsDb.from('bin_saved_addresses').select(ADDRESS_COLS).eq('user_id', userId).maybeSingle();
  check(error, 'get saved address');
  return (data as SavedAddress | null) ?? null;
}

export async function saveAddress(userId: string, address: SavedAddress, now = new Date()): Promise<void> {
  const { error } = await binsDb
    .from('bin_saved_addresses')
    .upsert({ user_id: userId, ...address, updated_at: now.toISOString() }, { onConflict: 'user_id' });
  check(error, 'save address');
}

export async function removeAddress(userId: string): Promise<void> {
  const { error } = await binsDb.from('bin_saved_addresses').delete().eq('user_id', userId);
  check(error, 'remove address');
}

export async function resetCalendarToken(userId: string): Promise<string> {
  const token = newToken(24);
  const { error } = await binsDb.from('bin_users').update({ calendar_token: token }).eq('id', userId);
  check(error, 'reset calendar token');
  return token;
}

/** Deletes the account, its saved address (cascade) and any pending sign-in links. */
export async function deleteUser(user: BinUser): Promise<void> {
  const { error } = await binsDb.from('bin_users').delete().eq('id', user.id);
  check(error, 'delete user');
  await binsDb.from('bin_login_tokens').delete().eq('email', user.email);
}
