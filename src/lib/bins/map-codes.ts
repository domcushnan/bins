// Sharing a street with the schedule provider requires explicit opt-in here.
const streetCodes=[
  'E09000030',
  'E07000122',
  'E07000193','E06000004',
  'E07000171',
  'E06000057',
  'E07000143',
  'E07000135',
  'E07000131',
  'E07000088','E07000089',
  'E07000136','E09000033','S12000008','S12000030','E07000069','E08000037','W06000018',
  'E07000107','E08000024','E07000113','E07000106','E07000115','E08000010','E07000125',
] as const;
const numberedCodes=[...streetCodes,'E07000228','E07000214','E07000217','E07000216','E07000121'] as const;
const addressMaps=['E07000221','E06000037','W06000024','E09000013','W06000004'] as const;
export type AddressMap=typeof addressMaps[number];
export function isAddressMap(code:string):code is AddressMap {
  return addressMaps.some(area=>area===code);
}
export const mapAreas=[...numberedCodes,...addressMaps,'E07000033','W06000023','E08000023','E06000025','E06000024','E06000010','S12000006','S12000010','E06000007','E07000139','E07000064','E06000009','E07000041','E07000065','E06000059','E08000034','E07000047','E07000140','S12000028','S12000011','E08000025','W06000013','S12000047','E07000040','E07000134','E08000028'] as const;
export type MapArea=typeof mapAreas[number];
export function isMapArea(code:string):code is MapArea {
  return mapAreas.some(area=>area===code);
}

export type NumberedArea=typeof numberedCodes[number];
export function numberedArea(code:string):code is NumberedArea {
  return numberedCodes.some(area=>area===code);
}

export function requiresStreet(code:string){
  return streetCodes.some(area=>area===code);
}

export type LabelledMap=Exclude<MapArea,NumberedArea>;
export function hasMapLabels(code:string):code is LabelledMap {
  return isMapArea(code) && !numberedArea(code);
}

// The app owns these open pickers. UK Bin Day is a separate service
// from the legacy council adapters. Never fall through to a council
// scraper for a selected map point, even if the provider has no dates.
const independentPickers=[
  'W06000023','E07000136','E07000033','W06000013',
  'E08000037','S12000011','E06000004','E06000009',
  // Open points and labelled addresses, including local Rother dates
  'W06000004','E06000059','S12000006','E07000040','S12000010','E07000041',
  'S12000047','E07000139','E06000024','E07000134','E07000064','S12000028',
  'E07000140','E07000221','E06000007','E07000065','E06000037','E07000047',
  // Number and street, only after opt-in
  'E07000171','E07000143','E07000106','E07000069','E07000107','E07000193',
  'E07000088','E07000131','E07000089','E06000057','E07000135','E07000122',
  'E07000125','E07000113','E08000010',
  // Number only
  'E07000121','E07000228','E07000214','E07000216','E07000217',
] as const satisfies readonly MapArea[];

export function independentPicker(code:string):code is typeof independentPickers[number]{
  return independentPickers.some(area=>area===code);
}
