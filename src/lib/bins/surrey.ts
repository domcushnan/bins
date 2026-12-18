// https://www.surreylgrhub.gov.uk/frequently-asked-questions
// These are service area keys, not the new councils' GSS codes.
export const surreyStart='2027-04-01';
export const surreyAreas={
  E07000207:['East Surrey','Elmbridge'],
  E07000208:['East Surrey','Epsom and Ewell'],
  E07000209:['West Surrey','Guildford'],
  E07000210:['East Surrey','Mole Valley'],
  E07000211:['East Surrey','Reigate and Banstead'],
  E07000212:['West Surrey','Runnymede'],
  E07000213:['West Surrey','Spelthorne'],
  E07000214:['West Surrey','Surrey Heath'],
  E07000215:['East Surrey','Tandridge'],
  E07000216:['West Surrey','Waverley'],
  E07000217:['West Surrey','Woking'],
} as const;
export function surreyLabel(code:string,ordinary:string,today:string){
  if(today<surreyStart||!Object.hasOwn(surreyAreas,code)) return ordinary;
  const [council,area]=surreyAreas[code as keyof typeof surreyAreas];
  return council+' Council · '+area+' area';
}
