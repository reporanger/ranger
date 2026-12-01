const isProduction = process.env.NODE_ENV === 'production'

// The GitHub user id of the Ranger bot account (production vs. development app).
export const APP_USER_ID = Number(process.env.APP_USER_ID) || (isProduction ? 39074581 : 38635471)

export const PULL_REQUEST_MERGE_DELAY = isProduction ? 7 * 1000 : 0

export const CLOSE = 'close'
export const MERGE = 'merge'
export const COMMENT = 'comment'
export const LABEL = 'label'
export const DELETE_BRANCH = 'delete_branch'
export const TAG = 'tag'
export const DELETE_COMMENT = 'delete_comment'
export const LOCK = 'lock'
export const OPEN = 'open'

// https://docs.github.com/en/graphql/reference/enums#commentauthorassociation
export const MAINTAINERS = ['COLLABORATOR', 'MEMBER', 'OWNER']

// https://docs.github.com/en/graphql/reference/enums#mergestatestatus
export const STATUS = {
  BEHIND: 'behind', // sometimes good to merge, depending on repo config
  BLOCKED: 'blocked', // cannot merge
  CLEAN: 'clean', // good to go 👍
  DIRTY: 'dirty', // merge conflicts
  HAS_HOOKS: 'has_hooks', // good-to-go, even with extra checks
  UNKNOWN: 'unknown', // in between states
  UNSTABLE: 'unstable', // can merge, but build is failing 🚫
  DRAFT: 'draft',
}

// https://docs.github.com/en/graphql/reference/enums#statusstate
export const STATE = {
  SUCCESS: 'success',
  PENDING: 'pending',
  FAILURE: 'failure',
  ERROR: 'error',
  EXPECTED: 'expected',
}

// https://docs.github.com/en/graphql/reference/enums#checkconclusionstate
export const CONCLUSION = {
  ACTION_REQUIRED: 'action_required',
  CANCELLED: 'cancelled',
  FAILURE: 'failure',
  NEUTRAL: 'neutral',
  SKIPPED: 'skipped',
  STALE: 'stale',
  SUCCESS: 'success',
  TIMED_OUT: 'timed_out',
}

// Payment Plans
export const OPEN_SOURCE = 1
