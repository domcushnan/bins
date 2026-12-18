// Castle Point suspends garden collections during Christmas week and the next two weeks.
// https://www.castlepoint.gov.uk/garden-waste-wheeled-bin-collection-terms-conditions
export function castleGardenOpen(date:string):boolean{
  return date<'2026-12-21'||date>='2027-01-11';
}
