/** Build the Timeline Host and browser entry points. */
import { clientBundle } from '../../client/tsdown.client.ts'

export default clientBundle('@qilin-agent/experimental-timeline', ['lib/types/index.js'], { hostPhase: true })
