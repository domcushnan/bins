import type { NextConfig } from 'next';

const chromium = ['./node_modules/@sparticuz/chromium/**/*'];

const nextConfig: NextConfig = {
  // Puppeteer and the serverless Chromium build must stay external to the bundle.
  serverExternalPackages: ['@sparticuz/chromium', 'puppeteer-core'],
  // @sparticuz/chromium ships a compressed browser in bin/ that Next's tracer
  // does not follow for external packages, so include it for every route that
  // can reach a browser-based adapter.
  outputFileTracingIncludes: {
    '/api/bins/addresses': chromium,
    '/api/bins/schedule': chromium,
    '/api/bins/debug': chromium,
    '/api/cron/bins-refresh': chromium,
    '/api/cron/bins-health-probe': chromium,
    '/api/cron/bins-health-check': chromium,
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
