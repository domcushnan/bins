import { afterEach, describe, expect, it, vi } from 'vitest'

async function load() {
  vi.resetModules()
  return {
    config: await import('@/lib/site-config'),
    adsTxt: await import('@/app/ads.txt/route'),
  }
}

describe('site config and ads.txt', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('keeps ads off and uses the default tip page when nothing is set', async () => {
    vi.stubEnv('NEXT_PUBLIC_ADSENSE_CLIENT', '')
    vi.stubEnv('NEXT_PUBLIC_TIP_URL', '')
    const { config, adsTxt } = await load()
    expect(config.ADSENSE_CLIENT).toBe('')
    expect(config.TIP_URL).toBe('https://buymeacoffee.com/domcushnan')
    expect(adsTxt.GET().status).toBe(404)
  })

  it('serves ads.txt for a valid publisher ID', async () => {
    vi.stubEnv('NEXT_PUBLIC_ADSENSE_CLIENT', 'ca-pub-1234567890123456')
    const { adsTxt } = await load()
    const res = adsTxt.GET()
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0\n')
  })

  it('ignores malformed values', async () => {
    vi.stubEnv('NEXT_PUBLIC_ADSENSE_CLIENT', 'pub-123"><script>')
    vi.stubEnv('NEXT_PUBLIC_TIP_URL', 'javascript:alert(1)')
    const { config } = await load()
    expect(config.ADSENSE_CLIENT).toBe('')
    expect(config.TIP_URL).toBe('')
  })

  it('hides the tip link when set to off', async () => {
    vi.stubEnv('NEXT_PUBLIC_TIP_URL', 'off')
    const { config } = await load()
    expect(config.TIP_URL).toBe('')
  })

  it('accepts an https tip page', async () => {
    vi.stubEnv('NEXT_PUBLIC_TIP_URL', 'https://buymeacoffee.com/example')
    const { config } = await load()
    expect(config.TIP_URL).toBe('https://buymeacoffee.com/example')
  })
})
