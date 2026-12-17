// Small run-context and result types for the bins background jobs.

export interface RunLogger {
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

export interface RunContext {
  now: Date;
  /** Aborted when the job's time budget is spent. */
  signal: AbortSignal;
  logger: RunLogger;
  /** When true, read and scrape but write nothing. */
  dryRun: boolean;
}

export interface RunError {
  kind: 'internal' | 'upstream';
  message: string;
  retryable: boolean;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: RunError };

export const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export const err = <T = never>(error: RunError): Result<T> => ({ ok: false, error });

export function errorFromUnknown(caught: unknown): RunError {
  return {
    kind: 'internal',
    message: caught instanceof Error ? caught.message : String(caught),
    retryable: false,
  };
}

export interface FetchPayload<Raw> { raw: Raw[] }
export interface ParsePayload<Row> { rows: Row[]; rowsDeferred?: number }
export interface UpsertPayload {
  rowsSeen: number;
  rowsInserted: number;
  rowsUpdated: number;
  rowsFailed: number;
  evidence?: Record<string, unknown>;
}

/** Console logger with a fixed prefix, for Vercel function logs. */
export function consoleLogger(prefix: string): RunLogger {
  const fmt = (m: string, meta?: Record<string, unknown>) => (meta ? `${prefix} ${m} ${JSON.stringify(meta)}` : `${prefix} ${m}`);
  return {
    info: (m, meta) => console.log(fmt(m, meta)),
    warn: (m, meta) => console.warn(fmt(m, meta)),
    error: (m, meta) => console.error(fmt(m, meta)),
  };
}
