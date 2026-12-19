import {residentCode} from './resident-rounds';
// Also applies to old cache rows which predate any event-level metadata.
const projected = new Set([
  'E07000117','E07000137','E06000006','E07000123','E07000038','E07000119','E06000046',
  'E09000001',
  'E09000033', 'W06000024', 'E08000009', 'E09000030',
]);

export function estimateRisk(code: string): 'estimated' | 'mixed' | null {
  if (residentCode(code)) return 'mixed';
  if (projected.has(code)) return 'estimated';
  return ['E09000010','E08000030','N09000005','S12000036','W06000014','E09000011','E09000013','E09000017','E09000019','E09000023','E06000053','E06000017','E06000060','E07000090','E08000023'].includes(code) ? 'mixed' : null;
}

// https://www.merthyr.gov.uk/resident/bins-and-recycling/check-your-collection-day/
export const merthyrChanges='If the council sent you a new collection day by letter, follow the letter. The postcode checker can lag behind round changes.';

export function dateNotice(code: string): string | null {
  if(code==='E07000145')return 'Great Yarmouth holiday dates reported by Bin Collection Days and Bin Day. Your address has not been checked. Black and green bins only, 21 December to 2 January. Put bins out by 6:30am.';
  if(code==='E07000044')return 'South Hams holiday changes from 25 December to 16 January only. Earlier regular dates are omitted. Your address has not been checked. Includes weekly food and recycling. Garden waste is paused.';
  if(code==='E09000010')return 'Enfield · 21–23 December dates are estimated from your usual rotation. Dates from 24 December to 9 January follow the council holiday timetable. Your address has not been checked. Includes weekly food on your selected day. Excludes garden and communal bins.';
  if(code==='E08000030')return 'Walsall publishes both Friday rounds. Other weekdays are fortnightly estimates. Your address has not been checked. Put both bins out by 6:30am.';
  if(code==='E07000080')return 'Forest of Dean Christmas timetable through 2 January only. Your address has not been checked. No garden dates. Friday food dates are unavailable. Both Friday recycling rounds share Saturday 2 January. Put bins out by 7am.';
  if(code==='E07000181')return 'West Oxfordshire calendar chosen by you. Your address has not been checked. Includes Christmas changes through 9 January and regular dates through March 2027. Garden waste is for subscribers only and resumes on Friday 8 January.';
  if(code==='E07000045')return 'Teignbridge calendar chosen by you. Your address has not been checked. Food goes out with recycling. Garden waste requires a subscription. Only dates printed through March 2027 are shown.';
  if(code==='W06000011')return 'Uplands Wednesday rounds only. Food is weekly. Wednesday 30 December moves to Thursday 31 December. Your bag colours need confirmation. Put bags out after 7pm the night before and by 6am.';
  if(code==='E07000079')return 'Northleach town Christmas timetable only. No individual round check. Garden waste requires a subscription. Other January dates are unavailable.';
  if(code==='E06000046')return 'Estimated from your usual weekday and previous bin. Your address has not been checked. Christmas Day moves to 27 December and New Year’s Day to 2 January. Put bins out before 7am. Excludes garden and communal bins.';
  if(code==='E09000020')return 'Kensington and Chelsea garden waste calendar through March 2027. Subscribers only. Subscription not checked. Rubbish and recycling are separate. Choose your two usual days on the postcode screen for estimates.';
  if(['E07000137','E06000006','E07000117'].includes(code))return 'Estimated from the recycling date you chose. Your address has not been checked. We have no holiday dates from 19 December through 10 January. Collections may still take place then. Garden waste is excluded.';
  if(code==='E07000123')return 'Estimated from the round you chose. Your address has not been checked. We leave out 25 and 28 December and 1 January. Check your bin or caddy sticker for changes. Garden waste is excluded. Put bins out by 7am.';
  if(code==='E07000119')return 'Estimated from your weekday and last collection. Your address has not been checked. Fylde’s Christmas changes are included. Garden waste is excluded. Food is shown only if selected. Put containers out by 7am.';
  if(code==='E07000038')return 'North estimates cover Christmas week only. South estimates run through 15 January. Your address has not been checked. Friday 25 December moves to Tuesday 29 December. Garden bins are excluded.';
  if(code==='E07000131')return 'Next collections from Harborough’s FCC calendar. Put bins out before 7am. Garden collections require a subscription.';
  if(code==='E07000035')return 'Put bins out by 7am. Keep paper and cardboard separate from other recycling.';
  if(code==='E08000009')return 'These dates are estimated from the council’s weekday. The bin type is unknown. Christmas Day and New Year’s Day are omitted because replacement dates depend on the bin.';
  if (code === 'E06000051') return 'Shropshire collection dates include rescheduled visits. Council diary reminders start the evening before. Put containers out by 7am.';
  if (code === 'E08000031') return 'Wolverhampton property calendar. Garden waste is for subscribers only. The council lists Friday Christmas changes separately from the calendar.';
  if (code === 'E09000033') return 'Estimated kerbside dates from the Westminster street timetable. Check your street section. Communal bins may differ. Put bags out up to 30 minutes before a collection period starts.';
  if (code === 'N09000005') return 'Based on your usual weekday. Your address has not been checked. The council calendar and holiday notice cover black and blue bins through 2 January 2027. Later dates are estimates. Optional brown bins and caddies use your chosen round. Only their holiday changes are published dates.';
  if (code === 'E09000001') return 'Estimated dates from the City of London timetable for your selected service. Your address has not been checked. No collections on Sundays or bank holidays. Check local notices for temporary changes.';
  if (code === 'S12000036') return 'Edinburgh dates are estimated from the selected street’s collection pattern. Holiday changes follow the council’s 2026–27 notice. Put bins and boxes out by 6am. Two-day windows are excluded from calendar exports.';
  if (residentCode(code)) return 'Your address has not been checked. These estimates use the alternating bins you selected and published Christmas changes for 2026–27. Only household waste and recycling are shown.';
  if (code === 'E08000023') return 'South Tyneside · Your address has not been checked. Dates are estimated from the bin you chose. Friday collections move to 28 December and 4 January over Christmas 2026. Garden and food services are not included.';
  if (code === 'E06000060') return 'Buckinghamshire festive dates use the chosen weekday. Bin rotations are estimated.';
  if (code === 'E06000017') return 'Rutland council calendar for your chosen round and weekday through March 2027. Your address has not been checked. Food caddies follow the main bins, including Christmas changes. Put bins out by 6:30am. Optional garden dates are estimated from 15 February only. Check your winter timetable for earlier green bins.';
  if (code === 'E07000090') return 'Havant publishes collection weeks. Ordinary dates are estimated from your chosen weekday. Holiday moves follow the council timetable. Put bins out by 7am. Your address has not been checked. Food is optional. Garden collections pause from 25 December 2026 through 7 January 2027.';
  if (code === 'E07000068') return 'Brentwood collection calendar through March 2027. Recycling sack colours, glass and garden rounds are not shown. Contains OS data © Crown copyright and database rights 2026.';
  if (code === 'E07000122') return 'Pendle zone calendar through November 2027. Your address has not been checked. Food follows the other bins. Green bins are for subscribers from March to November.';
  if (code === 'E07000125') return 'Your address has not been checked. Your selected calendar runs through March 2027. Holiday dates may change. Garden waste is separate. © Copyright 2017 Rossendale Borough Council';
  if (code === 'E07000219') return 'Nuneaton and Bedworth calendar through September 2027. Your address has not been checked. Put bins out by 7am. Green bins are for subscribers only and pause from 17 to 31 January.';
  if (code === 'E08000034') return 'Kirklees calendar matched to your chosen day and bin colour. Your address has not been checked. Put bins out before 7am. No collections from 28 to 31 December 2026. Brown bins have a separate schedule.';
  if (code === 'E06000053') return 'St Mary’s household street rounds only. Weekly dates are estimates. The council moved the Friday rounds on 25 December 2026 and 1 January 2027 to 29 December and 4 January respectively.';
  if (code === 'E09000030') return 'Estimated daily collections for signed time-banded streets only. Use black sacks for rubbish and clear sacks for recycling. Put them out only during the two times shown on your street signs. Check holiday arrangements locally.';
  if (code === 'E09000011') return 'Blue and green bins are weekly. For fortnightly black bins the published A and B calendars cover regular dates through 1 January 2027. Later black bin dates await a new calendar. Holiday changes are included.';
  if (code === 'E07000071') return "Dates from the council’s property calendar. Garden waste is a subscription service and pauses from 29 December 2026 to 8 January 2027.";
  if (code === 'E09000013') return 'Postcode timetable only. Your property has not been checked. Christmas changes apply from 24 December 2026 to 4 January 2027. Other weekly dates are estimates.';
  if (code === 'E09000019') return 'Estimated dates use the weekly rounds listed for your address. The holiday timetable covers 24 December 2026 to 17 January 2027. Cancelled rounds are omitted.';
  if (code === 'E09000017') return 'Holiday changes follow the standard household timetable. Flats and businesses have separate arrangements. Other weekly dates are estimated. Garden waste is shown only when the council gives a date.';
  if (code === 'E09000023') return 'The Christmas timetable covers 21 December 2026 to 1 January 2027. Dates marked estimated follow the usual collection pattern.';
  if (code === 'E06000033') return 'Southend lists the next collection for each bin. Garden waste is suspended from 22 December 2026 through 11 January 2027.';
  if (code === 'E09000006') return 'Bromley lists the next date for each service. Dates without a year are checked against the weekday within the next 60 days.';
  if (code === 'E09000004' || code === 'S12000041') return 'The council lists the next date per bin. Later dates may cover only some services.';
  if (code === 'E07000069') return 'Castle Point publishes dates by street. Blue sacks take paper and card, pink sacks take cans and plastics. Garden waste requires approved sacks or a subscribed bin. Textile pickup needs booking.';
  if (code === 'E07000098') return 'Hertsmere calendars run through June 2027. Only single dates appear in calendar exports. Green bins are for subscribers. Good Friday is unconfirmed.';
  if (code === 'E06000066') return 'The council lists the next date per bin. Holiday dates may already be adjusted. Only use a replacement if the listed date is your usual collection day.';
  if (code === 'E07000147') return 'The council checker can include revised dates, including Saturdays. Put bins out by 7am. We only show dates matching the weekday within 60 days.';
  if (code === 'E07000095') return 'The council gives the next day and month per bin. Only dates with a matching weekday in the next 60 days are shown.';
  if (code === 'E07000132') return 'Dates come from the property calendar. Brown bin collections are for garden waste subscribers.';
  if (code === 'E07000074' || code === 'E07000042') return 'The council lists the next collection for each service. Garden waste is for subscribers.';
  if (code === 'E06000007') return 'Warrington lists days and months. The year is inferred within the next 150 days. Green bins are for garden waste subscribers.';
  if (code === 'E06000026') return 'Plymouth lists upcoming collections by bin. Communal bins may be emptied on demand. Garden waste dates depend on registration.';
  if (code === 'N09000010') return 'Check the reference on your selected council calendar. Dates run through April 2027. Brown bins take food and garden waste.';
  if (code === 'S12000018') return 'My Inverclyde lists the next two visits. The 2026 Christmas and New Year changes are included.';
  if (code === 'S12000019') return 'The property calendar includes changes from the council’s 2026 Christmas and New Year notice.';
  if (code === 'S12000042') return 'Dundee calendar dates include the 2026 festive changes. Check later holidays for updates. Brown bins require a permit.';
  if (code === 'S12000005') return 'Dates come from the property calendar. Brown bins are seasonal and require a garden waste permit.';
  if (code === 'E07000216') return 'Waverley lists upcoming visits for this address. Garden waste collections apply to subscribers.';
  if (code === 'E07000102') return 'Three Rivers lists collections for the next two weeks.';
  if (code === 'S12000039') return 'The brown bin takes food waste. Garden waste requires a permit and is seasonal.';
  if (code === 'E06000025') return 'South Gloucestershire lists the next date for each service. Garden waste requires a subscription.';
  if (code === 'N09000009') return 'Dates come from the council’s calendar. Christmas and New Year changes are included. The brown bin takes garden and food waste.';
  if (code === 'N09000008') return 'Only collections listed by the council are shown. A separate recycling service may have its own timetable.';
  if (code === 'S12000027') return 'Road collections follow the colour calendar and the 2026 festive schedule. Dates are available through 17 December 2027.';
  if (code === 'E06000030') return 'Swindon lists the next and following collections separately for each service. Later dates may cover only some bins.';
  if (code === 'W06000024') return merthyrChanges+' These dates are estimated from your postcode’s collection week. The Christmas 2026 changes are included. Garden waste pauses from 28 November 2026 through 28 March 2027.';
  if (code === 'E09000012') return 'Hackney lists upcoming collections by property. Communal bin results may only include food and recycling.';
  if (code === 'E07000061' || code === 'E07000063') return 'Dates marked Calendar come from your council’s calendar, including its repeat rules. Other dates come directly from the property lookup.';
  if (code === 'E07000209') return 'Guildford publishes the next date per bin. We match the weekday, day and month within the next 60 days.';
  if (code === 'E07000077') return 'Uttlesford lists the weekday, day and month. We match these to dates within the next 60 days.';
  if (code === 'E07000062') return 'Hastings lists upcoming dates by address. Its longer calendar covers rubbish and recycling only. Garden waste is for subscribers.';
  if (code === 'E07000210') return 'Only upcoming dates listed by Mole Valley are shown. Some services may still show a past date at the council.';
  if (code === 'E08000032') return 'Only published dates are shown. Garden collections apply to subscribers. Follow the council’s food waste instructions if you have a caddy.';
  if (code === 'W06000006') return 'The council lists four weeks. Garden collections apply to subscribers only.';
  if (code === 'E07000046' || code === 'E08000027') return 'The council lists the next date for each service. Garden waste requires a subscription.';
  if (code === 'E07000179' || code === 'E07000180') return 'The council lists this week and next week. Garden waste requires a subscription.';
  if (code === 'N09000004') {
    return 'Black and blue bin calendar for your chosen area and weekday through December 2027. Your address has not been checked. Put bins out by 7am. Follow any alternative collection arranged with your depot. Brown bins are separate.';
  }
  if (code === 'E07000087') return 'Fareham lists a weekday for food waste. Only collections with published dates are shown.';
  if (code === 'N09000003') {
    return 'Belfast publishes one next date per bin. Published holiday changes are included.';
  }
  if (code === 'W06000014') {
    return 'Food and recycling dates are estimated from the weekly collection day. Black bag dates come from the council. Garden waste needs a subscription and may require booking in winter.';
  }
  if (code === 'E07000085') {
    return 'This calendar covers rubbish and recycling. Food and garden waste have separate calendars.';
  }
  return projected.has(code)
    ? 'These dates are estimated from regular collection patterns. Holiday changes may be missing.'
    : null;
}
