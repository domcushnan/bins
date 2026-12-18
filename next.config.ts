import type { NextConfig } from 'next';

const chromium = ['./node_modules/@sparticuz/chromium/**/*'];

// pdf.js loads its worker and native matrix implementation at runtime.
const calendarRuntime = [
  ...chromium,
  './node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs',
  './node_modules/pdfjs-dist/node_modules/@napi-rs/canvas*/**/*',
  './node_modules/@napi-rs/canvas*/**/*',
];

const nextConfig: NextConfig = {
  // Puppeteer and the serverless Chromium build must stay external to the bundle.
  serverExternalPackages: ['@sparticuz/chromium', 'puppeteer-core', 'pdfjs-dist'],
  // @sparticuz/chromium ships a compressed browser in bin/ that Next's tracer
  // does not follow for external packages, so include it for every route that
  // can reach a browser-based adapter.
  outputFileTracingIncludes: {
    '/api/bins/addresses': chromium,
    '/api/bins/brighton': chromium,
    '/api/bins/schedule': calendarRuntime,
    '/api/bins/debug': calendarRuntime,
    '/api/cron/bins-refresh': calendarRuntime,
    '/api/cron/bins-health-probe': calendarRuntime,
    '/api/cron/bins-health-check': calendarRuntime,
    '/api/cron/bins-postcode-sweep': calendarRuntime,
  },
  // The app used to live under /bins on the main site; keep old links working.
  async redirects() {
    return [
      { source: '/bins', destination: '/', permanent: true },
      { source: '/bins/:path*', destination: '/:path*', permanent: true },
    ];
  },
};

export default nextConfig;
