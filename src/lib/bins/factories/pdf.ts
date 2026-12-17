/**
 * PDF-area factory.
 *
 * For councils whose collection schedules are published as area calendar
 * PDFs (no per-property API). The address resolves a postcode to a
 * settlement-area name (via a static prefix → area map); the collection
 * lookup delegates to the shared `getPdfCollections(gss_code, area)`
 * pipeline that reads the pre-ingested bin_pdf_schedules table.
 *
 * Refresh: run scripts/ingest-bin-pdfs.mts (or cron in April each year).
 */

import type { BinAdapter } from '../adapters/base';
import type { BinAddress, BinCollection } from '../types';
import { getPdfCollections } from '../pdf-ingestor';

export interface PdfAdapterConfig {
  gss_code: string;

  /** Resolve a postcode to an area name (as stored in bin_pdf_schedules). */
  resolveArea: (postcode: string) => string | null;

  /**
   * Optional display formatter. Defaults to "{area} (area-level schedule)".
   */
  formatDisplay?: (area: string) => string;
}

export function pdfAdapter(config: PdfAdapterConfig): BinAdapter {
  const formatDisplay =
    config.formatDisplay ?? ((area: string) => `${area} (area-level schedule)`);

  return {
    async lookupAddresses(postcode: string): Promise<BinAddress[]> {
      const area = config.resolveArea(postcode);
      if (!area) return [];
      return [
        {
          uprn: area,
          display: formatDisplay(area),
          postcode: postcode.trim().toUpperCase(),
        },
      ];
    },
    async getCollections(address: BinAddress): Promise<BinCollection[]> {
      return getPdfCollections(config.gss_code, address.uprn);
    },
  };
}
