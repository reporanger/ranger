import Redis from 'ioredis'

import { BaseQueue } from './base.js'

/*
 * Layout:
 *   <prefix>:schedule          ZSET  member = job id, score = runAt (ms)
 *   <prefix>:job:<id>          HASH  { token, record (JSON) }
 *
 * Every write of a job gets a fresh random token. Workers only complete or reschedule a
 * job if the token they claimed is still current, so a job that is replaced (e.g. a label
 * re-applied) while it is running is never clobbered.
 */

// KEYS[1] = schedule, KEYS[2] = job key, ARGV = id, token, runAt, record
// Insert only if the id is free (bee-queue semantics: saving an existing id is a no-op).
const ADD_SCRIPT = `
if redis.call('EXISTS', KEYS[2]) == 1 then
  return 0
end
redis.call('HSET', KEYS[2], 'token', ARGV[2], 'record', ARGV[4])
redis.call('ZADD', KEYS[1], ARGV[3], ARGV[1])
return 1
`

// KEYS[1] = schedule, ARGV = now, leaseUntil, limit, jobKeyPrefix
const CLAIM_SCRIPT = `
local ids = redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', ARGV[1], 'LIMIT', 0, tonumber(ARGV[3]))
local out = {}
for _, id in ipairs(ids) do
  local record = redis.call('HGET', ARGV[4] .. id, 'record')
  if record then
    redis.call('ZADD', KEYS[1], ARGV[2], id)
    table.insert(out, record)
  else
    redis.call('ZREM', KEYS[1], id)
  end
end
return out
`

// KEYS[1] = schedule, KEYS[2] = job key, ARGV = id, token
const COMPLETE_SCRIPT = `
if redis.call('HGET', KEYS[2], 'token') == ARGV[2] then
  redis.call('DEL', KEYS[2])
  redis.call('ZREM', KEYS[1], ARGV[1])
  return 1
end
return 0
`

// KEYS[1] = schedule, KEYS[2] = job key, ARGV = id, token, runAt, record
const RESCHEDULE_SCRIPT = `
if redis.call('HGET', KEYS[2], 'token') == ARGV[2] then
  redis.call('HSET', KEYS[2], 'record', ARGV[4])
  redis.call('ZADD', KEYS[1], ARGV[3], ARGV[1])
  return 1
end
return 0
`

export class RedisQueue extends BaseQueue {
  constructor({ url, prefix = 'ranger', client, ...options } = {}) {
    super(options)
    this.prefix = prefix
    this.scheduleKey = `${prefix}:schedule`
    this.jobKeyPrefix = `${prefix}:job:`
    this.redis =
      client ||
      new Redis(url, {
        maxRetriesPerRequest: 3,
        enableAutoPipelining: true,
        // Serverless functions are frozen between invocations; reconnect lazily.
        lazyConnect: false,
      })

    this.redis.defineCommand('rangerAdd', { numberOfKeys: 2, lua: ADD_SCRIPT })
    this.redis.defineCommand('rangerClaim', { numberOfKeys: 1, lua: CLAIM_SCRIPT })
    this.redis.defineCommand('rangerComplete', { numberOfKeys: 2, lua: COMPLETE_SCRIPT })
    this.redis.defineCommand('rangerReschedule', { numberOfKeys: 2, lua: RESCHEDULE_SCRIPT })
  }

  jobKey(id) {
    return this.jobKeyPrefix + id
  }

  async _add(record) {
    return (
      (await this.redis.rangerAdd(
        this.scheduleKey,
        this.jobKey(record.id),
        record.id,
        record.token,
        record.runAt,
        JSON.stringify(record)
      )) === 1
    )
  }

  async _get(id) {
    const raw = await this.redis.hget(this.jobKey(id), 'record')
    return raw ? JSON.parse(raw) : null
  }

  async _delete(id) {
    await this.redis.multi().del(this.jobKey(id)).zrem(this.scheduleKey, id).exec()
  }

  async _claimDue(now, leaseMs, limit) {
    const raw = await this.redis.rangerClaim(
      this.scheduleKey,
      now,
      now + leaseMs,
      limit,
      this.jobKeyPrefix
    )
    return raw.map((r) => JSON.parse(r))
  }

  async _complete(id, token) {
    return (await this.redis.rangerComplete(this.scheduleKey, this.jobKey(id), id, token)) === 1
  }

  async _reschedule(next) {
    return (
      (await this.redis.rangerReschedule(
        this.scheduleKey,
        this.jobKey(next.id),
        next.id,
        next.token,
        next.runAt,
        JSON.stringify(next)
      )) === 1
    )
  }

  async stats() {
    const [pending, due] = await Promise.all([
      this.redis.zcard(this.scheduleKey),
      this.redis.zcount(this.scheduleKey, '-inf', Date.now()),
    ])
    return { pending, due }
  }

  async close() {
    await this.redis.quit()
  }
}
