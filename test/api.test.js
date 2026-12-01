import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest'
import { generateKeyPairSync, createHmac } from 'node:crypto'

const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
})

const SECRET = 'test-secret'

function sign(body, secret = SECRET) {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`
}

function webhookRequest(body, { event = 'issue_comment', signature = sign(body) } = {}) {
  return new Request('https://ranger.test/api/github/webhooks', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-github-delivery': '00000000-0000-0000-0000-000000000000',
      'x-github-event': event,
      'x-hub-signature-256': signature,
    },
    body,
  })
}

const commentDeleted = JSON.stringify({
  action: 'deleted',
  comment: { id: 1, user: { id: 123 }, body: 'hi' },
  issue: { number: 1 },
  repository: { name: 'repo', owner: { login: 'owner' }, private: false },
  installation: { id: 1 },
})

const configured = {
  APP_ID: '1',
  PRIVATE_KEY: privateKey,
  WEBHOOK_SECRET: SECRET,
  LOG_LEVEL: 'fatal',
}

describe('api', () => {
  beforeEach(() => {
    vi.resetModules()
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  describe('POST /api/github/webhooks', () => {
    test('503 when the app is not configured', async () => {
      vi.stubEnv('APP_ID', '')
      vi.stubEnv('WEBHOOK_SECRET', '')
      vi.stubEnv('PRIVATE_KEY', '')
      const { POST } = await import('../api/github/webhooks.js')
      const res = await POST(webhookRequest(commentDeleted))
      expect(res.status).toBe(503)
      expect((await res.json()).error).toMatch(/APP_ID/)
    })

    describe('configured', () => {
      beforeEach(() => {
        for (const [k, v] of Object.entries(configured)) vi.stubEnv(k, v)
      })

      test('accepts a correctly signed delivery', async () => {
        const { POST } = await import('../api/github/webhooks.js')
        const res = await POST(webhookRequest(commentDeleted))
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({ ok: true })
      })

      test('rejects a bad signature', async () => {
        const { POST } = await import('../api/github/webhooks.js')
        const res = await POST(
          webhookRequest(commentDeleted, { signature: sign(commentDeleted, 'wrong') })
        )
        expect(res.status).toBe(401)
      })

      test('rejects requests without GitHub headers', async () => {
        const { POST } = await import('../api/github/webhooks.js')
        const res = await POST(
          new Request('https://ranger.test/api/github/webhooks', { method: 'POST', body: '{}' })
        )
        expect(res.status).toBe(400)
      })
    })
  })

  describe('GET /api/cron/process-jobs', () => {
    beforeEach(() => {
      for (const [k, v] of Object.entries(configured)) vi.stubEnv(k, v)
      vi.stubEnv('CRON_SECRET', 'cron-secret')
    })

    test('requires the cron secret', async () => {
      const { GET } = await import('../api/cron/process-jobs.js')
      const res = await GET(new Request('https://ranger.test/api/cron/process-jobs'))
      expect(res.status).toBe(401)
    })

    test('processes due jobs', async () => {
      const { GET } = await import('../api/cron/process-jobs.js')
      const res = await GET(
        new Request('https://ranger.test/api/cron/process-jobs', {
          headers: { authorization: 'Bearer cron-secret' },
        })
      )
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({
        ok: true,
        processed: 0,
        succeeded: 0,
        failed: 0,
        retried: 0,
      })
    })
  })

  describe('GET /api/health', () => {
    test('reports missing configuration', async () => {
      vi.stubEnv('APP_ID', '')
      vi.stubEnv('REDIS_URL', '')
      vi.stubEnv('KV_URL', '')
      const { GET } = await import('../api/health.js')
      const res = await GET()
      expect(res.status).toBe(503)
      expect((await res.json()).missing).toEqual(expect.arrayContaining(['APP_ID', 'REDIS_URL']))
    })

    test('OK when fully configured', async () => {
      for (const [k, v] of Object.entries(configured)) vi.stubEnv(k, v)
      vi.stubEnv('REDIS_URL', 'redis://127.0.0.1:6390')
      const { GET } = await import('../api/health.js')
      const res = await GET()
      expect(res.status).toBe(200)
      expect(await res.json()).toMatchObject({ status: 'OK', missing: [], queue: 'redis' })
    })
  })
})
