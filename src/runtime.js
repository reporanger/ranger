import { Probot } from 'probot'
import { getPrivateKey } from '@probot/get-private-key'

import ranger from './app.js'
import { createQueue } from './queue/index.js'
import { initSentry } from './sentry.js'

/**
 * Lists required configuration that is missing from the environment.
 */
export function getMissingConfig(env = process.env) {
  const missing = []
  if (!env.APP_ID) missing.push('APP_ID')
  if (!env.WEBHOOK_SECRET) missing.push('WEBHOOK_SECRET')
  if (!readPrivateKey(env)) missing.push('PRIVATE_KEY')
  return missing
}

function readPrivateKey(env) {
  try {
    return getPrivateKey({ env }) || null
  } catch {
    return null
  }
}

let runtimePromise

/**
 * Lazily builds (once per function instance) the Probot instance with Ranger loaded
 * and the job queue attached. Reused across warm invocations.
 */
export function getRuntime(env = process.env) {
  if (!runtimePromise) {
    runtimePromise = createRuntime(env).catch((error) => {
      runtimePromise = undefined
      throw error
    })
  }
  return runtimePromise
}

async function createRuntime(env) {
  const missing = getMissingConfig(env)
  if (missing.length) {
    const error = new Error(`Missing required environment variables: ${missing.join(', ')}`)
    error.code = 'MISSING_CONFIG'
    throw error
  }

  initSentry()

  const probot = new Probot({
    appId: env.APP_ID,
    privateKey: readPrivateKey(env),
    secret: env.WEBHOOK_SECRET,
    logLevel: env.LOG_LEVEL || 'info',
    logFormat: env.LOG_FORMAT || (env.NODE_ENV === 'production' ? 'json' : 'pretty'),
    baseUrl: env.GHE_HOST ? `${env.GHE_PROTOCOL || 'https'}://${env.GHE_HOST}/api/v3` : undefined,
  })

  const queue = createQueue(env)
  await probot.load(ranger, { queue, addHandler: () => {} })

  return { probot, queue }
}
