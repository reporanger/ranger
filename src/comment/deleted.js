import { CLOSE, MERGE, OPEN, APP_USER_ID } from '../constants.js'
import { getId } from '../util.js'

export default (queue) => async (context) => {
  if (context.payload.comment.user.id === APP_USER_ID) {
    await Promise.all([
      queue.removeJob(getId(context, { action: CLOSE })),
      queue.removeJob(getId(context, { action: OPEN })),
      queue.removeJob(getId(context, { action: MERGE })),
    ])
  }
}
