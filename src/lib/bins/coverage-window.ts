// Last published day across the checked samples in each time-limited area.
// Individual lookups can run out earlier and filter their dates separately.
export const checkedThrough:Record<string,string>={
    E07000202:'2027-01-14', E06000008:'2027-05-31', E06000051:'2027-03-17',
  };

export function withinCoverageWindow(code:string,today:string){
  return !Object.hasOwn(checkedThrough,code) || today<=checkedThrough[code];
}
