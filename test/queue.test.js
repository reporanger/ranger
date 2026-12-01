import { describe, test, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import Redis from 'ioredis'

import { MemoryQueue, RedisQueue } from '../src/queue/index.js'

const REDIS_TEST_URL = process.env.REDIS_TEST_URL

const backends = [['memory', () => new MemoryQueue()]]
if (REDIS_TEST_URL) {
  backends.push([
    'redis',
    () => new RedisQueue({ url: REDIS_TEST_URL, prefix: `ranger-test-${process.pid}` }),
  ])
}

describe.each(backends)('%s queue', (_, createQueue) => {
  let queue

  beforeEach(async () => {
    queue?.close && (await queue.close())
    queue = createQueue()
    if (queue.redis) {
      const keys = await queue.redis.keys(`${queue.prefix}:*`)
      if (keys.length) await queue.redis.del(...keys)
    }
  })

  afterAll(async () => {
    if (queue?.redis) {
      const keys = await queue.redis.keys(`${queue.prefix}:*`)
      if (keys.length) await queue.redis.del(...keys)
    }
    await queue?.close()
  })

  test('runs jobs only once they are due', async () => {
    const handler = vi.fn()
    queue.process(handler)

    await queue.createJob({ a: 1 }).setId('now').save()
    await queue
      .createJob({ b: 2 })
      .setId('later')
      .delayUntil(Date.now() + 60_000)
      .save()

    expect(await queue.processDue()).toMatchObject({ processed: 1, succeeded: 1 })
    expect(handler).toHaveBeenCalledWith({ id: 'now', data: { a: 1 } })
    expect(await queue.getJob('now')).toBeNull()
    expect(await queue.getJob('later')).toMatchObject({ id: 'later', data: { b: 2 } })

    expect(await queue.processDue({ now: () => Date.now() + 61_000 })).toMatchObject({
      processed: 1,
    })
    expect(handler).toHaveBeenLastCalledWith({ id: 'later', data: { b: 2 } })
    expect(await queue.processDue()).toMatchObject({ processed: 0 })
  })

  test('saving an id that is already queued is a no-op', async () => {
    queue.process(vi.fn())
    const runAt = Date.now() + 60_000
    await queue.createJob({ v: 1 }).setId('x').delayUntil(runAt).save()
    await queue.createJob({ v: 2 }).setId('x').save()

    expect(await queue.getJob('x')).toMatchObject({ data: { v: 1 }, runAt })
  })

  test('removed jobs never run', async () => {
    const handler = vi.fn()
    queue.process(handler)
    await queue.createJob({}).setId('gone').save()
    await queue.removeJob('gone')

    await queue.processDue()
    expect(handler).not.toHaveBeenCalled()
  })

  test('retries with fixed backoff, then fails', async () => {
    const failed = vi.fn()
    queue.on('failed', failed)
    queue.process(vi.fn().mockRejectedValue(new Error('nope')))

    await queue.createJob({}).setId('r').retries(1).backoff('fixed', 30_000).save()

    expect(await queue.processDue()).toMatchObject({ retried: 1 })
    const retried = await queue.getJob('r')
    expect(retried.retriesLeft).toBe(0)
    expect(retried.runAt).toBeGreaterThan(Date.now() + 25_000)

    expect(await queue.processDue({ now: () => Date.now() + 31_000 })).toMatchObject({
      failed: 1,
    })
    expect(failed).toHaveBeenCalledTimes(1)
    expect(await queue.getJob('r')).toBeNull()
  })

  test('a job replaced while running is not deleted by the old run', async () => {
    let release
    queue.process(() => new Promise((resolve) => (release = resolve)))

    await queue.createJob({ v: 1 }).setId('swap').save()
    const running = queue.processDue()
    await vi.waitFor(() => expect(release).toBeTypeOf('function'))

    await queue.removeJob('swap')
    await queue
      .createJob({ v: 2 })
      .setId('swap')
      .delayUntil(Date.now() + 60_000)
      .save()
    release()
    await running

    expect(await queue.getJob('swap')).toMatchObject({ data: { v: 2 } })
  })

  test('a claimed job is not handed to a concurrent worker', async () => {
    const handler = vi.fn(() => new Promise((resolve) => setTimeout(resolve, 20)))
    queue.process(handler)
    await queue.createJob({}).setId('once').save()

    await Promise.all([queue.processDue(), queue.processDue(), queue.processDue()])
    expect(handler).toHaveBeenCalledTimes(1)
  })
})

describe.runIf(REDIS_TEST_URL)('redis connectivity', () => {
  let redis
  beforeAll(() => {
    redis = new Redis(REDIS_TEST_URL)
  })
  afterAll(() => redis.quit())

  test('server is reachable', async () => {
    expect(await redis.ping()).toBe('PONG')
  })
})
