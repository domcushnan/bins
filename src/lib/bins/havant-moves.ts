// https://www.havant.gov.uk/media/12164/download?inline
export const havantMoves:Record<string,string>={
  '2026-12-25':'2026-12-28',
  '2026-12-28':'2026-12-29','2026-12-29':'2026-12-30','2026-12-30':'2026-12-31',
  '2026-12-31':'2027-01-02','2027-01-01':'2027-01-04','2027-01-04':'2027-01-05',
  '2027-01-05':'2027-01-06','2027-01-06':'2027-01-07','2027-01-07':'2027-01-08',
  '2027-01-08':'2027-01-09',
};

export function remainingHavantChanges(today:string){
  return Object.entries(havantMoves).filter(([,date])=>date>=today);
}
