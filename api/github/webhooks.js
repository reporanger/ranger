import { waitUntil } from '@vercel/functions'

import { getRuntime } from '../../src/runtime.js'
import { afterResponse } from '../../src/after-response.js'

/**
 * GitHub App webhook endpoint. Point the app's "Webhook URL" here:
 *   https://<your-domain>/api/github/webhooks
 */
export async function POST(request) {
  let runtime
  try {
    runtime = await getRuntime()
  } catch (error) {
    console.error('[ranger]', error.message)
    return Response.json({ error: error.message }, { status: 503 })
  }

  const id = request.headers.get('x-github-delivery')
  const name = request.headers.get('x-github-event')
  const signature = request.headers.get('x-hub-signature-256')

  if (!id || !name || !signature) {
    return Response.json({ error: 'Missing GitHub webhook headers' }, { status: 400 })
  }

  const payload = await request.text()

  if (!(await runtime.probot.webhooks.verify(payload, signature))) {
    return Response.json({ error: 'Signature does not match payload and secret' }, { status: 401 })
  }

  let status = 200
  try {
    await runtime.probot.webhooks.receive({ id, name, payload: JSON.parse(payload) })
  } catch (error) {
    runtime.probot.log.error({ err: error, id, name }, 'Webhook handler failed')
    status = 500
  }

  waitUntil(afterResponse(runtime))

  return Response.json({ ok: status === 200 }, { status })
}

export function GET() {
  return Response.json({ ok: true, message: 'Ranger GitHub webhook endpoint. Send POST requests.' })
}
