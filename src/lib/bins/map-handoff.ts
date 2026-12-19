// Distinguish a matched, link-only reply from an outage without keeping
// the link or representing the home as having no collection service.
export class MapHandoff extends Error {
  constructor(){super('No dates in provider handoff');}
}
