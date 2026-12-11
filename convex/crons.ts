import { cronJobs } from 'convex/server'
import { internal } from './_generated/api'
import { VN_META_INTERVAL_HOURS } from './vnMetaRiot'

const crons = cronJobs()
crons.interval('collect VN TFT ranked meta', { hours: VN_META_INTERVAL_HOURS }, internal.vnMeta.collect, {})

export default crons
