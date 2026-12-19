// Only query one resident-selected open reference. No address, geometry,
// crew, subscription, neighbouring homes or calls to the sign-in service.
const endpoint='https://services7.arcgis.com/uZqSSlRPLgqdItQE/arcgis/rest/services/North_Waste_Collection_Rounds_September_2026_csv/FeatureServer/0/query';
const fields='Refuse_Week,Refuse_Day,Recycling_Week,Recycling_Day,Food_Week,Food_Day';
const days=['Monday','Tuesday','Wednesday','Thursday','Friday'];

export function northWeekday(result:unknown){
  const data=result as {features?:{attributes?:Record<string,unknown>}[],error?:unknown,exceededTransferLimit?:boolean}|null;
  if(data?.error || data?.exceededTransferLimit || !Array.isArray(data?.features) || data.features.length!==1)return null;
  const a=data.features[0]?.attributes;
  if(!a || a.Food_Week!=='WEEK 1&2' ||
    !['WEEK 1','WEEK 2'].every(w=>w===a.Refuse_Week || w===a.Recycling_Week))return null;
  return days.find(d=>a.Food_Day===d && a.Refuse_Day===d && a.Recycling_Day===d)??null;
}

// One in-memory answer per tab. Do not persist a service assignment.
let last:{ref:string;day:string;expires:number}|undefined;
let expiry:ReturnType<typeof setTimeout>|undefined;
let after=0;
let busy=false;
export async function checkNorth(ref:string){
  if(!/^\d{5,12}$/.test(ref))return null;
  if(last?.ref===ref && last.expires>Date.now())return last.day;
  if(busy || Date.now()<after)return null;
  busy=true;
  try{
    const res=await fetch(endpoint,{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',
      signal:AbortSignal.timeout(12000),cache:'no-store',
      body:new URLSearchParams({f:'json',where:'UPRN='+ref,outFields:fields,returnGeometry:'false',resultRecordCount:'2'})});
    const retry=res.headers.get('Retry-After');
    if(retry || res.status===429 || res.status===503){
      const until=retry && /^\d+$/.test(retry)?Date.now()+Number(retry)*1000:Date.parse(retry??'');
      after=Math.max(Date.now()+60000,until||0);
    }
    if(res.status===401 || res.status===403)after=Infinity;
    if(!res.ok)return null;
    const data=await res.json();
    const code=data?.error?.code;
    if(code===403 || code===401)after=Infinity;
    if(code===429 || code===503)after=Math.max(after,Date.now()+60000);
    const day=northWeekday(data);
    if(day){
      last={ref,day,expires:Date.now()+3600000};
      clearTimeout(expiry);
      expiry=setTimeout(()=>{last=undefined;},3600000);
    }
    return day;
  }catch{return null;}
  finally{after=Math.max(after,Date.now()+3000);busy=false;}
}
