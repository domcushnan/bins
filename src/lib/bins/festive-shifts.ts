// Identical published date pairs only. Services, deadlines and pauses differ.
// https://www.midsussex.gov.uk/bins-recycling-and-waste/about-your-waste-and-recycling-collections/collections-over-christmas-and-new-year
// https://www.somerset.gov.uk/news/christmas-2026-check-your-recycling-and-rubbish-collection-ahead-of-the-break/
// A reported Tuesday may already be Monday's revised date. Never shift it twice.
export const replacements: Readonly<Record<string,string>> = {
  '2026-12-25':'2026-12-28','2026-12-28':'2026-12-29',
  '2026-12-29':'2026-12-30','2026-12-30':'2026-12-31',
  '2026-12-31':'2027-01-02','2027-01-01':'2027-01-04',
  '2027-01-04':'2027-01-05','2027-01-05':'2027-01-06',
  '2027-01-06':'2027-01-07','2027-01-07':'2027-01-08',
  '2027-01-08':'2027-01-09',
};

// Keep this guidance out of the property feed. A normal collection day
// is needed before any replacement can be applied to a specific bin.
export function festiveChanges(today:string){
  return Object.entries(replacements).filter(([,revised])=>revised>=today);
}

export function midSussexGardenPause(date:string){
  return date>='2026-12-24' && date<'2027-01-08';
}
