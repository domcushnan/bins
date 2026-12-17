import { afterEach, describe, expect, it, vi } from 'vitest'
import { describeSchedule, SPONSOR_LINE } from '@/lib/bins/mcp'
import { checkRateLimit, resetRateLimits } from '@/lib/bins/rate-limit'
import type { BinSchedule } from '@/lib/bins/types'

const schedule: BinSchedule = {
  council: 'Example Council',
  gss_code: 'E06000001',
  address: '1 Example Street',
  uprn: '100000000001',
  postcode: 'ZZ99 9ZZ',
  collections: [
    { bin_type: 'recycling', date: '2026-12-29', colour: 'blue', frequency: 'fortnightly' },
    { bin_type: 'general', date: '2026-12-22', colour: 'black', frequency: 'fortnightly' },
    { bin_type: 'food', date: '2026-12-22', colour: 'green', frequency: 'weekly' },
  ],
  cached_at: '2026-12-17T00:00:00Z',
  expires_at: '2026-12-18T00:00:00Z',
}

describe('describeSchedule', () => {
  it('leads with the next day, lists every bin that day and ends with the sponsor line', () => {
    const text = describeSchedule(schedule)
    expect(text.startsWith('Your next collection is Tuesday 22 December: General waste (black bin), Food waste (green bin).')).toBe(true)
    expect(text).toContain('- Tuesday 29 December: Recycling, blue bin')
    expect(text.endsWith(SPONSOR_LINE)).toBe(true)
  })

  it('warns when the dates come from an older copy', () => {
    expect(describeSchedule({ ...schedule, stale: true })).toContain('may have changed')
  })

  it('handles an empty schedule', () => {
    const text = describeSchedule({ ...schedule, collections: [] })
    expect(text).toContain('No upcoming collections')
    expect(text).toContain(SPONSOR_LINE)
  })
})

describe('checkRateLimit', () => {
  afterEach(() => resetRateLimits())

  it('allows up to the limit, then refuses until the window ends', () => {
    const t = 1_000_000
    for (let i = 0; i < 3; i++) expect(checkRateLimit('k', 3, 60_000, t).allowed).toBe(true)
    const blocked = checkRateLimit('k', 3, 60_000, t + 1_000)
    expect(blocked.allowed).toBe(false)
    expect(blocked.retryAfterSeconds).toBe(59)
    expect(checkRateLimit('k', 3, 60_000, t + 60_000).allowed).toBe(true)
  })

  it('counts each key separately', () => {
    expect(checkRateLimit('a', 1, 60_000, 0).allowed).toBe(true)
    expect(checkRateLimit('b', 1, 60_000, 0).allowed).toBe(true)
    expect(checkRateLimit('a', 1, 60_000, 0).allowed).toBe(false)
  })
})

describe('MCP route', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    resetRateLimits()
  })

  async function rpc(body: unknown, ip = '203.0.113.1') {
    const { POST } = await import('@/app/api/mcp/route')
    const res = await POST(
      new Request('https://bins.example/api/mcp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          'x-forwarded-for': ip,
        },
        body: JSON.stringify(body),
      }),
    )
    return res
  }

  it('lists the two tools', async () => {
    const res = await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.result.tools.map((t: { name: string }) => t.name).sort()).toEqual(['find_address', 'get_collections'])
  })

  it('returns collections with the sponsor line, through the schedule endpoint', async () => {
    const fetchMock = vi.fn(async () => Response.json(schedule))
    vi.stubGlobal('fetch', fetchMock)
    const res = await rpc({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'get_collections',
        arguments: { gss_code: 'E06000001', uprn: '100000000001', postcode: 'ZZ99 9ZZ', address: '1 Example Street' },
      },
    })
    const json = await res.json()
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://bins.example/api/bins/schedule')
    expect(json.result.content[0].text).toContain(SPONSOR_LINE)
    expect(json.result.structuredContent.source).toBe('https://bins.domcushnan.com')
  })

  it('passes council errors back as a readable tool error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'x', code: 'adapter_failed' }, { status: 502 })))
    const res = await rpc({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'find_address', arguments: { postcode: 'ZZ99 9ZZ' } },
    })
    const json = await res.json()
    expect(json.result.isError).toBe(true)
    expect(json.result.content[0].text).toContain('not answering')
  })

  it('rate limits one client after 30 requests a minute', async () => {
    let last: Response | undefined
    for (let i = 0; i < 31; i++) last = await rpc({ jsonrpc: '2.0', id: i, method: 'ping' }, '198.51.100.7')
    expect(last!.status).toBe(429)
    const other = await rpc({ jsonrpc: '2.0', id: 99, method: 'ping' }, '198.51.100.8')
    expect(other.status).toBe(200)
  })
})
