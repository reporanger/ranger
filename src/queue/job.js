import { randomUUID } from 'node:crypto'

/**
 * A chainable job builder that mirrors the subset of the bee-queue API Ranger
 * has always used, so handlers read the same as before:
 *
 *   queue.createJob(data).setId(id).delayUntil(ts).retries(n).backoff('fixed', ms).save()
 */
export class Job {
  constructor(queue, data) {
    this.queue = queue
    this.id = randomUUID()
    this.data = data
    this.options = {
      runAt: Date.now(),
      retries: 0,
      backoff: { strategy: 'immediate', delay: 0 },
    }
  }

  setId(id) {
    this.id = String(id)
    return this
  }

  delayUntil(timestamp) {
    const runAt = Number(new Date(timestamp))
    this.options.runAt = Number.isFinite(runAt) ? runAt : Date.now()
    return this
  }

  retries(count) {
    this.options.retries = Math.max(0, Math.floor(Number(count) || 0))
    return this
  }

  backoff(strategy, delay = 0) {
    this.options.backoff = { strategy, delay: Number(delay) || 0 }
    return this
  }

  async save() {
    await this.queue.saveJob(this)
    return this
  }

  toRecord() {
    return {
      id: this.id,
      data: this.data,
      runAt: this.options.runAt,
      retriesLeft: this.options.retries,
      backoff: this.options.backoff,
      token: randomUUID(),
      createdAt: Date.now(),
    }
  }
}

export function getRetryDelay(record) {
  const { strategy, delay } = record.backoff || {}
  switch (strategy) {
    case 'fixed':
      return delay
    case 'exponential': {
      // bee-queue semantics: delay doubles on each attempt
      const attempt = Math.max(0, (record.attempts || 1) - 1)
      return delay * 2 ** attempt
    }
    case 'immediate':
    default:
      return 0
  }
}
