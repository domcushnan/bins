// Browser-side: an address looked up before signing in, offered on /account.
export const PENDING_SAVE_KEY = 'bins.pendingSave';

export interface PendingAddress {
  gss_code: string;
  uprn: string;
  postcode: string;
  address: string;
}
