export interface BinCouncil {
  gss_code: string
  name: string
  country: 'wales' | 'england' | 'scotland' | 'northern_ireland'
  adapter_type: 'playwright' | 'bartec' | 'whitespace' | 'ical' | 'custom' | 'planned'
  base_url: string | null
  adapter_config: Record<string, unknown>
  active: boolean
  last_scraped: string | null
  last_success: string | null
  scrape_status: 'live' | 'stale' | 'error' | 'planned'
  notes: string | null
}

export type TraffordRound=`${'MON'|'TUE'|'WED'|'THUR'|'FRI'}-${'A'|'B'}`;

export interface BinAddress {
  usualWeekday?: string
  otherBinDate?: string
  derbyshireHint?: {town:string;area:'North'|'South'}
  suggestedDistrict?: true
  weekdayPreview?: Pick<BinCollection,'date'|'colour'|'bin_type'|'dateSource'|'usualDate'>[]
  traffordRound?: TraffordRound|null
  traffordRoundVersion?: 2
  bucksHomes?:string[][]
  bucksVisits?: {normal:string;date:string}[]
  traffordWeekday?: string | null
  rutlandRound?: {
    weekday:string
    previous?:{date:string;colour:string}
    next:{date:string;colour:string}
  }
  suggestedWeekday?: 'Thursday' | 'Monday'
  suggestedCalendar?: 'North' | 'South'
  postcodeConflict?: boolean
  point?: {postcodeMatch?:boolean;distant?:boolean;lat:number;lng:number;centreLat:number;centreLng:number}
  uprn: string
  display: string
  postcode: string
}

export type BucksArea='north'|'south'|'unknown';
export interface BinCollection {
  traffordRound?: TraffordRound
  bucksArea?: BucksArea
  citySetting?: 'estate'|'street'|'store'
  standardContainers?: import('./containers').Container[]
  bin_type: 'general' | 'recycling' | 'garden' | 'food' | 'glass' | 'clinical' | 'other'
  usualDate?: string // Original date before a published move
  date: string           // ISO date YYYY-MM-DD
  colour: string         // e.g. "black", "blue", "green"
  frequency: 'weekly' | 'fortnightly' | 'three-weekly' | 'four-weekly' | 'monthly' | 'unknown'
  collectionTimes?: string[] // Local collection windows, not set-out times
  windowEnd?: string // last possible pickup day when the first date is a set-out day
  dateSource?: 'council' | 'holiday' | 'estimate' | 'calendar'
  notes?: string
}

// Council-supplied alternatives or range endpoints, never two confirmed visits.
export interface CollectionWindow {
  first: string
  second: string
  services: string[]
}

export interface BinSchedule {
  containerPolicy?: string
  // When Bins retrieved a provider response. cached_at remains the source timestamp.
  retrieved_at?: string
  southHamsCheck?: {verified:string,hasRefuse:boolean}
  bolsoverCalendar?: 'A' | 'B' | 'shared'
  rotherCopy?: true
  // Hillingdon's optional planning view never contributes to the next collection.
  laterTimetable?: BinCollection[]
  traffordRoundConflict?: true
  traffordBlueConflict?: true
  newYearConflict?: import('./nottingham-dates').NewYearService[]
  provider?: 'uk-bin-day' | 'binable'
  northArea?: 'arran' | 'mainland-cumbrae'
  collectionWindows?: CollectionWindow[]
  council: string
  gss_code: string
  address: string
  uprn: string
  postcode: string
  collections: BinCollection[]
  cached_at: string
  expires_at: string
  /**
   * True when the council's service failed and this is an older cached copy.
   * The page must say so: dates may have changed since `cached_at`.
   */
  stored?: boolean
  stale?: boolean
}

export interface BinCacheRow {
  gss_code: string
  uprn: string
  postcode: string
  address: string | null
  schedule: BinCollection[]
  cached_at: string
  expires_at: string
}

export interface AddressLookupResult {
  gss_code: string
  council_name: string
  addresses: BinAddress[]
}

/**
 * Machine-readable reasons the bins API returns alongside `error`, so the page
 * can tell "no collections found" from "the council's service failed".
 */
export type BinsErrorCode =
  | 'invalid_request'
  | 'invalid_postcode'
  | 'postcode_not_found'
  | 'postcode_lookup_unavailable'
  | 'database_error'
  | 'address_lookup_failed'
  | 'council_unsupported'
  | 'no_adapter'
  | 'adapter_failed'
  | 'map_handoff'
  | 'map_no_dates'
  | 'map_unavailable'
  | 'empty_schedule'
  | 'not_synced'

export interface BinsErrorResponse {
  error: string
  code: BinsErrorCode
}
