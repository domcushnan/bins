// Distinguish a matched, link-only reply from an outage without keeping
// the link or representing the home as having no collection service.
export class MapHandoff extends Error {
  constructor(){super('No dates in provider handoff');}
}

// A temporary pause is different from an empty or unverified calendar.
export class MapPause extends Error {
  constructor(readonly until:number){super('Calendar lookups paused');}
}
