/**
 * 云端 `trees.updated_at` 比较。
 *
 * Postgres `timestamptz` 是微秒精度，PostgREST 会原样返回
 * `2026-12-18T08:56:51.832945+00:00` 这种字符串。
 * JS `Date` 只能到毫秒，同一毫秒内的两次推进会被当成同一时刻，
 * owner 登录 / 切树 / 手动同步就会漏掉该弹的冲突。
 *
 * 解析失败时退回原字符串比较，避免静默当成「已对齐」。
 */

const CLOUD_TS_RE =
  /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}(?::?\d{2})?)?$/i

function normalizeOffset(tz) {
  if (!tz || tz === 'Z' || tz === 'z') return 'Z'
  if (/^[+-]\d{2}$/.test(tz)) return `${tz}:00`
  if (/^[+-]\d{4}$/.test(tz)) return `${tz.slice(0, 3)}:${tz.slice(3)}`
  return tz
}

/**
 * @param {unknown} ts
 * @returns {{ utcMicros: number } | null}
 */
export function parseCloudTimestamp(ts) {
  if (typeof ts !== 'string' || !ts) return null
  const m = ts.trim().match(CLOUD_TS_RE)
  if (!m) {
    const ms = Date.parse(ts)
    return Number.isNaN(ms) ? null : { utcMicros: ms * 1000 }
  }
  const frac = `${m[3] || '0'}000000`.slice(0, 6)
  const extra = Number(frac)
  const iso = `${m[1]}T${m[2]}${normalizeOffset(m[4])}`
  const ms = Date.parse(iso)
  if (Number.isNaN(ms) || !Number.isFinite(extra)) return null
  return { utcMicros: ms * 1000 + extra }
}

/**
 * @param {unknown} a
 * @param {unknown} b
 * @returns {number} 负 / 0 / 正，含义同 `localeCompare`
 */
export function compareCloudTimestamps(a, b) {
  if (a === b) return 0
  const pa = parseCloudTimestamp(a)
  const pb = parseCloudTimestamp(b)
  if (!pa || !pb) {
    if (a == null || b == null) return 0
    return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0
  }
  if (pa.utcMicros === pb.utcMicros) return 0
  return pa.utcMicros < pb.utcMicros ? -1 : 1
}

/**
 * 云端版本是否比本机记录的正式版更新。
 * 任一侧缺失时不当成「云端更新」，与旧的 `cloudTs && localTs && …` 口径一致。
 *
 * @param {unknown} cloudTs
 * @param {unknown} localTs
 */
export function isCloudUpdatedAtNewer(cloudTs, localTs) {
  if (!cloudTs || !localTs) return false
  return compareCloudTimestamps(cloudTs, localTs) > 0
}
