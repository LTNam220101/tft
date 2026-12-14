import { cronJobs } from 'convex/server'
import { internal } from './_generated/api'
import { RANK_INTERVAL_HOURS } from './rankHistoryModel'
import { VN_META_INTERVAL_HOURS } from './vnMetaRiot'

const crons = cronJobs()
crons.interval('collect VN TFT ranked meta', { hours: VN_META_INTERVAL_HOURS }, internal.vnMeta.collect, {})
crons.interval('sample tracked TFT ranks', { hours: RANK_INTERVAL_HOURS }, internal.rankHistory.collect, {})

export default crons
