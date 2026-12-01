import { BaseQueue } from './base.js'

/**
 * In-process queue used for tests and local development without Redis.
 * Not durable: jobs are lost when the process exits.
 */
export class MemoryQueue extends BaseQueue {
  constructor(options) {
    super(options)
    this.records = new Map()
  }

  async _add(record) {
    if (this.records.has(record.id)) return false
    this.records.set(record.id, structuredClone(record))
    return true
  }

  async _get(id) {
    const record = this.records.get(id)
    return record ? structuredClone(record) : null
  }

  async _delete(id) {
    this.records.delete(id)
  }

  async _claimDue(now, leaseMs, limit) {
    const due = [...this.records.values()]
      .filter((r) => r.runAt <= now)
      .sort((a, b) => a.runAt - b.runAt)
      .slice(0, limit)

    for (const record of due) {
      record.runAt = now + leaseMs
    }
    return due.map((r) => structuredClone(r))
  }

  async _complete(id, token) {
    const record = this.records.get(id)
    if (record && record.token === token) {
      this.records.delete(id)
      return true
    }
    return false
  }

  async _reschedule(next) {
    const record = this.records.get(next.id)
    if (record && record.token === next.token) {
      this.records.set(next.id, structuredClone(next))
      return true
    }
    return false
  }

  async close() {}
}
