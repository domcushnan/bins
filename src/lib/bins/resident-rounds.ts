// For alternating kerbside services only. Never infer the round from postcode.
const greenBlue={general:'Green household bin',recycling:'Blue recycling bin',waste:'green',mixed:'blue'};
const blackGreen={general:'Black household bin',recycling:'Green recycling bin',waste:'black',mixed:'green'};
const rounds={
  E08000021:{...greenBlue,cutoff:390},
  E07000171:{...greenBlue,cutoff:360},
  E07000172:{...blackGreen,general:'Black lid (waste)',recycling:'Green lid (recycling)',cutoff:390},
  E07000173:{...blackGreen,cutoff:360},
};
export type ResidentCode=keyof typeof rounds;
export function residentCode(code:string):code is ResidentCode {return Object.hasOwn(rounds,code);}
export function residentInfo(code:string){return residentCode(code)?rounds[code]:null;}
export function residentDeadline(code:string){
  return residentInfo(code)?.cutoff===390?'Put bins out by 6:30am.':'Put bins out by 6am.';
}
