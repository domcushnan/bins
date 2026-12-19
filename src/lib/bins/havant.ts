import additions from '../../../public/havant-areas.json';

const boundaryUnits:Record<string,(number|string)[]>=additions;
// Havant's 2026 and 2027 maps, page 1 of the Southern area calendar.
// Area suggestions only, gated by the authority returned for the
// full postcode. PO9 3 crosses the boundary. Keep both choices near it.
export function havantArea(postcode:string, latitude?:number, longitude?:number){
  const pc=postcode.toUpperCase().replace(/\s/g,'');
  if(/^PO(?:7[3567]|8[89])[A-Z]{2}$/.test(pc))return 'North';
  if(/^PO(?:9[25]|107|11[09])[A-Z]{2}$/.test(pc))return 'South';
  // Use only the outer parts of sectors near the A3(M). These conservative
  // bounds were checked against active small-user ONSPD centroids (Nov 2026).
  // The point represents the postcode, never a household or a bin weekday.
  if(/^PO(?:78|9[134])[A-Z]{2}$/.test(pc) &&
    typeof latitude==='number' && latitude>=50.846 && latitude<=50.89 &&
    typeof longitude==='number' && longitude>=-1.04 && longitude<=-0.97){
    // Require the live centre to stay within about 40 metres of the
    // directory snapshot. Never assign a weekday or food service here.
    const unit=boundaryUnits[pc.slice(0,-3)+' '+pc.slice(-3)];
    if(unit){
      const [area,y,x]=unit;
      return (area==='North'||area==='South') && typeof y==='number' && typeof x==='number' &&
        Math.hypot((latitude-y)*111200,(longitude-x)*70000)<=40 ? area : null;
    }
    if(longitude < -1.023)return 'North';
    if(longitude > (latitude<50.875?-1.005:-0.994))return 'South';
  }
  return null;
}

export function havantChoice(id:string,area:'North'|'South'){
  // The first week of the alternating schedule is a North rubbish week.
  return id.startsWith('E07000090-') && id.split('-').at(-2)===(area==='North'?'0':'1');
}
