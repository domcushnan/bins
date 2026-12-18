// https://scilly.gov.uk/node/3766
// https://www.scilly.gov.uk/environment-transport/waste-recycling/island-waste-recycling-sites
// Only for validated Isles of Scilly postcodes. Site hours are not pickup times.
export function islandService(postcode:string){
  const pc=postcode.toUpperCase().replace(/\s/g,'');
  if(!/^TR2[2-5]0[A-Z]{2}$/.test(pc))return null;
  switch(pc.slice(0,4)){
    case 'TR22':return {title:'St Agnes · No kerbside collection',
      detail:'Take waste and recycling to the island site. Usual opening hours are Monday 8am to 9:30am and Friday 3pm to 4:30pm. Hours can change.'};
    case 'TR23':return {title:'Bryher · No kerbside collection',
      detail:'Take waste and recycling to the island site. Usual winter hours are Friday 4pm to 5pm. In summer it opens Monday, Wednesday and Friday from 5pm to 6pm. Hours can change.'};
    case 'TR24':return {title:'Tresco · Estate service',
      detail:'Tresco Estate manages waste on the island. We have no confirmed household collection dates for Tresco.'};
    case 'TR25':return {title:'St Martin’s · Weekly collections',
      detail:'Black bags and recycling go out by 8:30am on your collection day. We have no confirmed day for this island.'};
    default:return null;
  }
}
