// Any API route that can reach the adapter registry can launch the serverless
// browser, so its function must ship @sparticuz/chromium's bin/ folder. Next's
// tracer does not follow that folder for an external package; next.config.ts
// lists it per route. A route missing from that list fails in production with
// "input directory .../@sparticuz/chromium/bin does not exist".
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import nextConfig from '../../../../next.config';

const ROOT = resolve(__dirname, '../../../..');
const SRC = join(ROOT, 'src');
const REGISTRY = join(SRC, 'lib/bins/registry.ts');

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return routeFiles(p);
    return name === 'route.ts' ? [p] : [];
  });
}

function resolveImport(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith('@/')) base = join(SRC, spec.slice(2));
  else if (spec.startsWith('.')) base = resolve(dirname(from), spec);
  else return null;
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts')]) {
    if (existsSync(c) && statSync(c).isFile()) return c;
  }
  return null;
}

const IMPORT_RE = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

function reachesRegistry(entry: string): boolean {
  const seen = new Set<string>();
  const stack = [entry];
  while (stack.length) {
    const file = stack.pop()!;
    if (file === REGISTRY) return true;
    if (seen.has(file)) continue;
    seen.add(file);
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(IMPORT_RE)) {
      const next = resolveImport(file, m[1] ?? m[2]);
      if (next) stack.push(next);
    }
  }
  return false;
}

function routePath(file: string): string {
  return '/' + relative(join(SRC, 'app'), dirname(file)).split('\\').join('/');
}

describe('chromium file tracing', () => {
  const includes = (nextConfig.outputFileTracingIncludes ?? {}) as Record<string, string[]>;
  const adapterRoutes = routeFiles(join(SRC, 'app/api')).filter(reachesRegistry).map(routePath);

  it('finds the routes that reach the adapter registry', () => {
    expect(adapterRoutes).toContain('/api/bins/addresses');
    expect(adapterRoutes).toContain('/api/cron/bins-postcode-sweep');
  });

  it.each(adapterRoutes)('%s ships the serverless chromium build', (route) => {
    expect(includes[route] ?? []).toContain('./node_modules/@sparticuz/chromium/**/*');
  });
});
