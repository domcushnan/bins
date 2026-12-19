export const codes=['E07000225','E07000086','S12000036','E06000043','E06000018','E08000021','E08000039','E07000219','E07000148'] as const;
export type BinableArea=typeof codes[number];
export const cities:Record<BinableArea,string>={
  E07000225:'Chichester',
  E07000086:'Eastleigh',
  S12000036:'Edinburgh',
  E06000043:'Brighton',
  E06000018:'Nottingham', E08000021:'Newcastle upon Tyne',
  E08000039:'Sheffield', E07000219:'Nuneaton', E07000148:'Norwich',
};
export function binableArea(code:string,postcode:string):code is BinableArea{
  if(code==='S12000036')return /^EH\d{1,2}\d[A-Z]{2}$/.test(postcode.toUpperCase().replace(/\s/g,''));
  if(code==='E06000043')return /^BN[12]\d[A-Z]{2}$/.test(postcode.toUpperCase().replace(/\s/g,''));
  if(code==='E07000086')return /^SO5[03]\d[A-Z]{2}$/.test(postcode.toUpperCase().replace(/\s/g,''));
  if(code==='E07000225')return /^PO(?:19\d[A-Z]{2}|180(?:PR|GE))$/.test(postcode.toUpperCase().replace(/\s/g,''));
  // Bedworth also falls in the district but has a different postal town.
  return Object.hasOwn(cities,code) && (code!=='E07000219'||/^CV1[01]\d[A-Z]{2}$/.test(postcode.toUpperCase().replace(/\s/g,'')));
}
