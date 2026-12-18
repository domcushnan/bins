// North Tyneside now uses the standard Drupal find and view pages.
// Holiday warning rows are not confirmed visits.
import { localGovStrictAdapter } from './_localgov-strict';

export const NORTH_TYNESIDE_GSS_CODE = 'E08000022';
export const northTynesideAdapter = localGovStrictAdapter({
  name: 'North Tyneside',
  scheduleUrl: 'https://www.northtyneside.gov.uk/waste-collection-schedule',
});
