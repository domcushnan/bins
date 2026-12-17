import type { PdfSource } from './pdf-ingestor';
import type { WebSchedulePage } from './web-schedule-ingestor';

// ---------------------------------------------------------------------------
// Causeway Coast and Glens Borough Council — N09000004
// 4 area PDF calendars (black + blue bins). Brown bins are not downloadable.
// PDFs verified available May 2026 (~1.2 MB each).
// ---------------------------------------------------------------------------
export const PDF_SOURCES: PdfSource[] = [
  {
    gssCode: 'N09000004',
    area: 'Ballymoney',
    url: 'https://causewaycoastandglens.gov.uk/assets/files/52710-Ballymoney-2026.pdf',
  },
  {
    gssCode: 'N09000004',
    area: 'Coleraine',
    url: 'https://causewaycoastandglens.gov.uk/assets/files/52710-Coleraine-2026.pdf',
  },
  {
    gssCode: 'N09000004',
    area: 'Limavady',
    url: 'https://causewaycoastandglens.gov.uk/assets/files/52710-Limavady-2026.pdf',
  },
  {
    gssCode: 'N09000004',
    area: 'Moyle',
    url: 'https://causewaycoastandglens.gov.uk/assets/files/52710-Moyle-2026.pdf',
  },
];

// ---------------------------------------------------------------------------
// Na h-Eileanan Siar (Western Isles) — S12000013
// No PDFs: schedules are published as structured HTML pages per bin type and
// day of week. We scrape these pages using the web-schedule-ingestor.
//
// Lewis and Harris collection types:
//   - Non-recyclable (general) — grey bin with purple sticker — fortnightly
//   - Organic food & garden + mixed recycling (recycling) — blue bin — fortnightly
//   - Glass — green bin — every 9 weeks
//
// Uist and Barra collection types:
//   - Residual (general) — black bin
//   - Recycling (recycling) — blue and green bins
//   - Glass recycling banks (glass)
//
// NOTE: These are area-level schedules, not per-address. The adapter maps
// HS postcode prefix to the island group (Lewis/Harris vs Uist/Barra).
// ---------------------------------------------------------------------------

const CNE_BASE = 'https://www.cne-siar.gov.uk';
const LH_BASE = `${CNE_BASE}/bins-and-recycling/waste-recycling-collections-lewis-and-harris`;
const UB_BASE = `${CNE_BASE}/bins-and-recycling/waste-recycling-collections-uist-and-barra`;

export const WEB_SCHEDULE_SOURCES: WebSchedulePage[] = [
  // Lewis and Harris — general waste (grey/purple bin)
  {
    gssCode: 'S12000013',
    area: 'Lewis and Harris',
    binType: 'general',
    sourceUrl: `${LH_BASE}/non-recyclable-waste-grey-bin-purple-sticker`,
    pageUrls: [
      `${LH_BASE}/non-recyclable-waste-grey-bin-purple-sticker/monday-collections`,
      `${LH_BASE}/non-recyclable-waste-grey-bin-purple-sticker/tuesday-collections`,
      `${LH_BASE}/non-recyclable-waste-grey-bin-purple-sticker/wednesday-collections`,
      `${LH_BASE}/non-recyclable-waste-grey-bin-purple-sticker/thursday-collections`,
      `${LH_BASE}/non-recyclable-waste-grey-bin-purple-sticker/friday-collections`,
    ],
  },
  // Lewis and Harris — recycling (blue bin: food/garden + mixed recycling)
  {
    gssCode: 'S12000013',
    area: 'Lewis and Harris',
    binType: 'recycling',
    sourceUrl: `${LH_BASE}/organic-food-and-garden-waste-and-mixed-recycling-blue-bin`,
    pageUrls: [
      `${LH_BASE}/organic-food-and-garden-waste-and-mixed-recycling-blue-bin/monday-collections`,
      `${LH_BASE}/organic-food-and-garden-waste-and-mixed-recycling-blue-bin/tuesday-collections`,
      `${LH_BASE}/organic-food-and-garden-waste-and-mixed-recycling-blue-bin/wednesday-collections`,
      `${LH_BASE}/organic-food-and-garden-waste-and-mixed-recycling-blue-bin/thursday-collections`,
      `${LH_BASE}/organic-food-and-garden-waste-and-mixed-recycling-blue-bin/friday-collections`,
    ],
  },
  // Lewis and Harris — glass (green bin, every 9 weeks)
  {
    gssCode: 'S12000013',
    area: 'Lewis and Harris',
    binType: 'glass',
    sourceUrl: `${LH_BASE}/glass-green-bin-collections`,
    pageUrls: [
      `${LH_BASE}/glass-green-bin-collections/thursday-collections`,
      `${LH_BASE}/glass-green-bin-collections/friday-collections`,
    ],
  },
  // Uist and Barra — general waste (black bin)
  // NOTE: The residual bins page uses a different URL path than the main UB_BASE.
  // Day-sub-pages use Claude for parsing (dates grouped as "May: 12th, 26th").
  {
    gssCode: 'S12000013',
    area: 'Uist and Barra',
    binType: 'general',
    sourceUrl: `${CNE_BASE}/bins-and-recycling/uist-and-barra/waste-recycling-collections-uist-and-barra/residual-bins-black-bins`,
    pageUrls: [
      `${CNE_BASE}/bins-and-recycling/uist-and-barra/waste-recycling-collections-uist-and-barra/residual-bins-black-bins/tuesday-collections`,
      `${CNE_BASE}/bins-and-recycling/uist-and-barra/waste-recycling-collections-uist-and-barra/residual-bins-black-bins/thursday-collections`,
    ],
    useClaude: true,
  },
  // Uist and Barra — recycling (blue and green bins)
  // Day-sub-pages use Claude for parsing (dates grouped as "May: 12th, 26th").
  {
    gssCode: 'S12000013',
    area: 'Uist and Barra',
    binType: 'recycling',
    sourceUrl: `${UB_BASE}/recycling-bins-blue-and-green`,
    pageUrls: [
      `${UB_BASE}/recycling-bins-blue-and-green/monday-collections`,
      `${UB_BASE}/recycling-bins-blue-and-green/tuesday-collections`,
      `${UB_BASE}/recycling-bins-blue-and-green/wednesday-collections`,
    ],
    useClaude: true,
  },
  // Uist and Barra — glass recycling banks
  // Fixed-location banks (not kerbside kerbside collections); no collection
  // dates expected — ingestor will find 0 dates gracefully and skip.
  {
    gssCode: 'S12000013',
    area: 'Uist and Barra',
    binType: 'glass',
    sourceUrl: `${UB_BASE}/glass-recycling-banks`,
    pageUrls: [`${UB_BASE}/glass-recycling-banks`],
  },
];

// ---------------------------------------------------------------------------
// Newry, Mourne and Down — N09000010
// BLOCKED: No PDFs available. The council only offers an interactive 2-step
// postcode form (select BT prefix + enter 3 digits) to look up weekly
// schedules. The backend endpoint requires a browser session with CSRF tokens.
// There is no publicly-accessible static zone calendar or PDF.
// Status: planned (requires reverse-engineering form API or manual zone CSV)
// ---------------------------------------------------------------------------
// No sources defined for N09000010.
