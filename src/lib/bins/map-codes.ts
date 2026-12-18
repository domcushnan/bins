export const mapAreas=['E07000216','E07000121','W06000023','E08000023','E06000025','E06000024','E06000010','S12000006','S12000010','E06000007','E07000139','E07000064','E06000009','E07000041','E07000065','E06000059','E08000034','E07000047','E07000140','S12000028','S12000011','E08000025','W06000013','S12000047','E07000040','E07000134','E08000028'] as const;
export type MapArea=typeof mapAreas[number];
export function isMapArea(code:string):code is MapArea {
  return mapAreas.some(area=>area===code);
}

export type NumberedArea='E07000121'|'E07000216';
export function numberedArea(code:string):code is NumberedArea {
  return code==='E07000121'||code==='E07000216';
}
