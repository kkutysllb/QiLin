import { defineConfig } from 'tsdown'
import { clientBundle } from '../../client/tsdown.client.ts'

export default clientBundle('@qilin-agent/experimental-client-ui-office-frame-forwarding', ['lib/types/index.js'], { hostPhase: true })
