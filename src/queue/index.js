import { MemoryQueue } from './memory.js'
import { RedisQueue } from './redis.js'

export { BaseQueue, RETRY_ERROR_MESSAGE } from './base.js'
export { MemoryQueue, RedisQueue }

/**
 * Redis connection string. `REDIS_URL` is what Vercel Marketplace Redis providers
 * (Upstash, Redis Cloud) inject; `KV_URL` is the legacy Vercel KV name.
 */
export function getRedisUrl(env = process.env) {
  return env.REDIS_URL || env.KV_URL || ''
}

export function createQueue(env = process.env) {
  const url = getRedisUrl(env)
  if (url) {
    return new RedisQueue({ url, prefix: env.QUEUE_PREFIX || 'ranger' })
  }
  if (env.VERCEL_ENV === 'production') {
    console.warn('[ranger] REDIS_URL is not set: delayed jobs will not survive between requests.')
  }
  return new MemoryQueue()
}
