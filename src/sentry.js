import * as Sentry from '@sentry/node'

const dsn = process.env.SENTRY_DSN
let initialized = false

export function initSentry() {
  if (initialized || !dsn) return
  Sentry.init({
    dsn,
    environment: process.env.VERCEL_ENV || process.env.NODE_ENV,
    release: process.env.VERCEL_GIT_COMMIT_SHA,
  })
  initialized = true
}

export function captureException(error, user) {
  if (!initialized) return
  Sentry.withScope((scope) => {
    if (user) scope.setUser(user)
    Sentry.captureException(error)
  })
}

export async function flushSentry() {
  if (initialized) await Sentry.flush(2000)
}
