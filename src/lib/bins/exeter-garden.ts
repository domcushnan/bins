// https://azure.exeter.gov.uk/bins-and-recycling/garden-waste-new-customers/garden-waste-services/
// https://binformation.app/bin-collection/exeter/
export function exeterGardenPause(date:string){
  return date>'2026-11-27' && date<'2027-01-25';
}
