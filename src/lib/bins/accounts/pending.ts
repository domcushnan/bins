// Browser-side: an address looked up before signing in, offered on /account.
export const PENDING_SAVE_KEY = 'bins.pendingSave';

export interface PendingAddress {
  source?: 'council' | 'typed';
  gss_code: string | null;
  uprn: string | null;
  postcode: string;
  address: string;
}
