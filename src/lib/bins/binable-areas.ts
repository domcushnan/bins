import northUnits from './bucks-binable.json';
import southUnits from './bucks-south-units.json';
const southBucks=new Set(southUnits);
export function southBucksTown(pc:string){
  const zip=pc.toUpperCase().replace(/\s/g,'');
  if(!southBucks.has(zip))return undefined;
  return /^HP1[12]/.test(zip)?'High Wycombe':zip.startsWith('SL7')?'Marlow':'Amersham';
}
// Only open North labels in the Aylesbury and Buckingham postal districts.
const northBucks=new Set(northUnits);
export const codes=['E07000119','E06000060','E09000010','E07000225','E07000086','S12000036','E06000043','E06000018','E08000021','E08000039','E07000219','E07000148'] as const;
export type BinableArea=typeof codes[number];
export const cities:Record<BinableArea,string>={
  E07000119:'Fylde', E06000060:'Buckinghamshire', E09000010:'Enfield',
  E07000225:'Chichester',
  E07000086:'Eastleigh',
  S12000036:'Edinburgh',
  E06000043:'Brighton',
  E06000018:'Nottingham', E08000021:'Newcastle upon Tyne',
  E08000039:'Sheffield', E07000219:'Nuneaton', E07000148:'Norwich',
};
// Chichester District spans several postal towns. Limit extra postcode
// units to sampled areas with open address labels. No inferred dates.
// See public/numbered-buildings.py for the ONS geography selection.
const petworth=new Set(['GU280EH','GU280AZ','GU280AS','GU280BD','GU280FB',
    'GU280AW','GU280BX','GU280EG','GU280EQ','GU280FH','GU280SG','GU289LR','GU289LS']);
const eastWittering=new Set([
    'PO208EF','PO208EU','PO208BZ',
    'PO208BQ','PO208BY','PO208DP','PO208DR','PO208EE','PO208EG',
    'PO208EH','PO208EL','PO208EN','PO208EP','PO208EQ','PO208ER','PO208ES',
    'PO208ET','PO208EW','PO208EX','PO208EY','PO208EZ','PO208FJ','PO208HA',
    'PO208HB','PO208HD','PO208HE','PO208HG','PO208HH','PO208HJ','PO208HN','PO208HQ',
    'PO208HW','PO208NE','PO208NF','PO208NR','PO208PE','PO208PS','PO208SR']);
// RH14 also crosses the district boundary. Only enable the checked unit.
export function billingshurstPostcode(compact:string){return compact==='RH140LZ';}
export function petworthPostcode(compact:string){return petworth.has(compact);}

// Council form coverage is independent of the optional third-party lookup.
export function brightonArea(code:string,postcode:string):code is 'E06000043'{
  return code==='E06000043' && /^BN(?:[123]|41)\d[A-Z]{2}$/.test(postcode.toUpperCase().replace(/\s/g,''));
}

export function binableArea(code:string,postcode:string):code is BinableArea{
  if(code==='S12000036')return /^EH\d{1,2}\d[A-Z]{2}$/.test(postcode.toUpperCase().replace(/\s/g,''));
  if(code==='E06000043')return /^BN[12]\d[A-Z]{2}$/.test(postcode.toUpperCase().replace(/\s/g,''));
  if(code==='E07000086')return /^SO5[03]\d[A-Z]{2}$/.test(postcode.toUpperCase().replace(/\s/g,''));
  const compact=postcode.toUpperCase().replace(/\s/g,'');
  if(code==='E09000010')return /^EN[12]\d[A-Z]{2}$/.test(compact);
  if(code==='E06000060')return northBucks.has(compact)||!!southBucksTown(compact);
  if(code==='E07000119')return /^FY8\d[A-Z]{2}$/.test(compact);
  if(/^(EN|HP|MK|SL|FY)/.test(compact))return false;
  if(code==='E07000225'){
    // Witterings and Petworth are not covered by a district-wide check.
    return /^PO19\d[A-Z]{2}$/.test(compact) ||
      billingshurstPostcode(compact) || petworthPostcode(compact) || eastWittering.has(compact) || ['PO189BL','PO180PR','PO180GE','PO208FG','PO200RB','PO208EJ','PO208PR','PO202ER'].includes(compact);
  }
  if(compact.startsWith('RH') || compact.startsWith('GU') || compact.startsWith('PO'))return false;
  // Bedworth also falls in the district but has a different postal town.
  return Object.hasOwn(cities,code) && (code!=='E07000219'||/^CV1[01]\d[A-Z]{2}$/.test(postcode.toUpperCase().replace(/\s/g,'')));
}
