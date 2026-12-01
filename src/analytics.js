/*
 * Minimal Segment client built on fetch. The official SDK batches in the background,
 * which doesn't fit serverless functions (they're frozen right after the response), so
 * every call is sent immediately and `flush()` awaits whatever is still in flight.
 */
const SEGMENT_ENDPOINT = 'https://api.segment.io/v1'

const writeKey = process.env.SEGMENT_WRITE_KEY
const enabled = process.env.NODE_ENV !== 'test' && Boolean(writeKey)

const inFlight = new Set()

function send(type, message) {
  if (!enabled) return
  const request = fetch(`${SEGMENT_ENDPOINT}/${type}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Basic ${Buffer.from(`${writeKey}:`).toString('base64')}`,
    },
    body: JSON.stringify({ ...message, timestamp: new Date().toISOString() }),
  })
    .catch((error) => console.error('[analytics]', error))
    .finally(() => inFlight.delete(request))
  inFlight.add(request)
}

const analytics = {
  dev: !enabled,
  track(x) {
    try {
      send('track', typeof x === 'function' ? x() : x)
    } catch (error) {
      console.error(error)
    }
  },
  identify(message) {
    send('identify', message)
  },
  async flush() {
    await Promise.allSettled([...inFlight])
  },
}

export default analytics
