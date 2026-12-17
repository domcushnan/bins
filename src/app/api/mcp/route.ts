import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { buildBinsMcpServer } from '@/lib/bins/mcp'
import { checkRateLimit, clientKey } from '@/lib/bins/rate-limit'

// Tools call the address and schedule endpoints, which can take up to 60s.
export const maxDuration = 60

// Per client: 30 MCP requests a minute. A normal conversation uses a handful.
const LIMIT = 30
const WINDOW_MS = 60_000

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID',
  'Access-Control-Expose-Headers': 'Mcp-Session-Id, Mcp-Protocol-Version',
}

function withCors(res: Response): Response {
  const headers = new Headers(res.headers)
  for (const [k, v] of Object.entries(CORS_HEADERS)) headers.set(k, v)
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
}

async function handle(req: Request): Promise<Response> {
  const limit = checkRateLimit(`mcp:${clientKey(req.headers)}`, LIMIT, WINDOW_MS)
  if (!limit.allowed) {
    return withCors(
      Response.json(
        { jsonrpc: '2.0', error: { code: -32000, message: 'Too many requests. Try again shortly.' }, id: null },
        { status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds) } },
      ),
    )
  }

  const origin = new URL(req.url).origin
  const server = buildBinsMcpServer((path, body) =>
    fetch(new URL(path, origin), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
    }),
  )
  // Stateless: every request gets its own server and transport, so nothing
  // is kept between calls and any instance can answer.
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })
  await server.connect(transport)
  try {
    return withCors(await transport.handleRequest(req))
  } finally {
    // Close after the response body has been produced (JSON mode resolves it in full).
    void transport.close()
    void server.close()
  }
}

export const POST = handle
export const GET = handle
export const DELETE = handle

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS })
}
