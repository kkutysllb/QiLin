/** Host reading records installed under the Session status table: the access-gated stream and acknowledgements. */
import type { Context } from '@qilin-agent/kylin'
import type { RemoteStream, RemoteStreamCarrierFailure } from '@qilin-agent/api-gateway/client'
// Type-only: declares the `remoteAccess` Client service.
import type {} from '@qilin-agent/api-remote-access/client'
// Type-only: declares the `sessions` Controller service.
import type {} from '@qilin-agent/api-session-controller/client'
import type { SessionReadFrame } from '../types.ts'
import { installReadingAcknowledgements } from './acknowledge.ts'
import type { UiSessionStatus } from './status.ts'

type SessionReadChange = Extract<SessionReadFrame, { type: 'changed' }>

const CARRIER_LOST: RemoteStreamCarrierFailure['code'] = 'gateway/carrier-lost'

/**
 * Follow Host reading records into the status table's reading model and acknowledge reading in the visible main view.
 * The stream runs only while the current Peer may follow it, so a LiveShare viewer opens no stream and keeps
 * `readingReady` false; carrier reconnection replaces the complete reading baseline.
 * @param ctx - Client root context with `remote`, `remoteAccess`, and `sessions`.
 * @param status - status table whose reading model receives the records.
 */
export function installReading(ctx: Context, status: UiSessionStatus): void {
  const reading = status.reading
  installReadingAcknowledgements(ctx, ctx.sessions, reading)
  // Each access grant runs one stream. Disposal stops failure reports and carrier retries at once, but a frame
  // already handed to the consumer can still arrive, so a revoked or superseded stream's frames are discarded.
  let active: object | undefined
  const granted = (): boolean => active !== undefined
  ctx.remoteAccess.whenAccess('sessionStatus/follow', function* () {
    const token = {}
    active = token
    const current = (): boolean => active === token
    const stream = ctx.remote.$stream<SessionReadFrame>({
      name: 'Session reading state',
      open: signal => ctx.remote.sessionStatus.follow(signal),
      carrierFailed: () => { reading.disconnected() },
      ended: (): RemoteStreamCarrierFailure => Object.assign(
        new Error('Session reading state stream ended'), { code: CARRIER_LOST },
      ),
    })
    const closing = consumeReadingFrames(stream, current, reading)
    yield async () => {
      active = undefined
      reading.disconnected()
      const stop = await closing
      await stop()
      // A later grant owns readiness once it starts; otherwise reading stays unavailable.
      if (!granted()) reading.disconnected()
    }
  })
}

/**
 * Consume generations that each contain exactly one opening baseline followed by whole-record changes, mirroring the
 * Host follower's generation contract: a carrier replacement keeps the published records until its baseline lands, and
 * a terminal failure reports the reload recovery once per disposed stream.
 * @param stream - reconnecting Remote stream of reading frames.
 * @param current - whether this access grant still owns the status table's reading model.
 * @param reading - reading model that receives baselines and record changes.
 * @returns disposer that stops the stream and waits for the consumer to become quiescent.
 */
async function consumeReadingFrames(
  stream: RemoteStream<SessionReadFrame>,
  current: () => boolean,
  reading: UiSessionStatus['reading'],
): Promise<() => Promise<void>> {
  let disposed = false
  const consume = async (): Promise<void> => {
    let generation = 0
    let baselineSeen = false
    try {
      for await (const item of stream) {
        if (item.generation !== generation) {
          generation = item.generation
          baselineSeen = false
        }
        if (item.value.type === 'baseline') {
          if (baselineSeen) {
            throw new Error('Session reading state emitted more than one opening baseline')
          }
          item.accept()
          baselineSeen = true
          if (current()) reading.replace(item.value.items)
          continue
        }
        if (!baselineSeen) {
          throw new Error('Session reading state emitted a record change before its opening baseline')
        }
        if (current()) reading.accept((item.value as SessionReadChange).state)
      }
    } catch (error) {
      if (!disposed) {
        reading.disconnected()
        console.error('[session-status] Reminders could not be synchronized. Reload the page to reconnect:', error)
      }
    }
  }
  const done = consume()
  return async () => {
    disposed = true
    await stream.dispose()
    await done
  }
}
