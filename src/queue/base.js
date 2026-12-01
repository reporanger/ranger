import { Job, getRetryDelay } from './job.js'

export const RETRY_ERROR_MESSAGE = 'Retry job'

/**
 * Durable delayed-job queue designed for serverless runtimes.
 *
 * There is no long-running worker: jobs are persisted with a `runAt` timestamp and
 * `processDue()` is invoked periodically (by Vercel Cron, and opportunistically after
 * each webhook) to execute whatever is due.
 *
 * Storage backends implement:
 *   _add(record) -> boolean (false if the id already exists), _get(id), _delete(id),
 *   _claimDue(now, leaseMs, limit) -> records,
 *   _complete(id, token) -> boolean,
 *   _reschedule(record) -> boolean   (only if the stored token still matches)
 */
export class BaseQueue {
  constructor({ leaseMs = 5 * 60 * 1000 } = {}) {
    this.leaseMs = leaseMs
    this.handler = null
    this.listeners = { succeeded: [], failed: [], retrying: [] }
  }

  createJob(data) {
    return new Job(this, data)
  }

  /**
   * Persist a job. Like bee-queue, saving a job whose id is already queued is a no-op,
   * so repeated webhook deliveries don't reset a pending job's timer. Remove the
   * existing job first to replace it.
   */
  async saveJob(job) {
    return this._add(job.toRecord())
  }

  async getJob(id) {
    return (await this._get(String(id))) || null
  }

  async removeJob(id) {
    await this._delete(String(id))
    return id
  }

  process(handler) {
    this.handler = handler
  }

  on(event, listener) {
    this.listeners[event]?.push(listener)
    return this
  }

  emit(event, ...args) {
    for (const listener of this.listeners[event] || []) {
      try {
        listener(...args)
      } catch (error) {
        console.error(error)
      }
    }
  }

  /**
   * Run every job whose `runAt` has passed.
   *
   * @param {object} [options]
   * @param {number} [options.batchSize] jobs claimed per round trip
   * @param {number} [options.timeBudgetMs] stop claiming new batches after this long
   */
  async processDue({ batchSize = 25, timeBudgetMs = 45_000, now = () => Date.now() } = {}) {
    if (!this.handler) throw new Error('No job handler registered. Call queue.process(fn) first.')

    const startedAt = Date.now()
    const summary = { processed: 0, succeeded: 0, failed: 0, retried: 0 }

    while (Date.now() - startedAt < timeBudgetMs) {
      const records = await this._claimDue(now(), this.leaseMs, batchSize)
      if (!records.length) break

      await Promise.all(records.map((record) => this.#run(record, summary)))

      if (records.length < batchSize) break
    }

    return summary
  }

  async #run(record, summary) {
    summary.processed++
    const job = { id: record.id, data: record.data }
    try {
      const result = await this.handler(job)
      await this._complete(record.id, record.token)
      summary.succeeded++
      this.emit('succeeded', job, result)
    } catch (error) {
      if (record.retriesLeft > 0) {
        const attempts = (record.attempts || 0) + 1
        const next = {
          ...record,
          attempts,
          retriesLeft: record.retriesLeft - 1,
        }
        next.runAt = Date.now() + getRetryDelay(next)
        await this._reschedule(next)
        summary.retried++
        this.emit('retrying', job, error)
      } else {
        await this._complete(record.id, record.token)
        summary.failed++
        this.emit('failed', job, error)
      }
    }
  }
}
