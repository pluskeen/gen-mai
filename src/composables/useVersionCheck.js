/**
 * useVersionCheck.js
 * 拉取 /version.json，检查 release 版本。
 *
 * 返回：
 *   hasUpdate   - Ref<boolean>  release 是否有新版本
 *   versionInfo - Ref<object>   release 块内容（version/date/changelog）
 *   dismiss()   - 标记 release 已读
 *   check()     - 主动触发检查
 */

import { ref } from 'vue'

const RELEASE_KEY = 'gm_seen_version'

let pendingVersionCheck = null
let cachedVersionData = null
let versionDataLoaded = false

export function useVersionCheck() {
  const hasUpdate   = ref(false)
  const versionInfo = ref(null)

  async function check() {
    const data = await fetchVersionData()
    if (!data) return

    checkRelease(data.release ?? {})
  }

  function checkRelease(release) {
    const latest = release.version
    if (!latest) return
    versionInfo.value = release
    const seen = localStorage.getItem(RELEASE_KEY)
    if (!seen) {
      localStorage.setItem(RELEASE_KEY, latest)
      return
    }
    if (seen !== latest && isNewer(latest, seen)) {
      hasUpdate.value = true
    }
  }

  function dismiss() {
    if (versionInfo.value?.version) {
      localStorage.setItem(RELEASE_KEY, versionInfo.value.version)
    }
    hasUpdate.value = false
  }

  return { hasUpdate, versionInfo, check, dismiss }
}

async function fetchVersionData() {
  if (versionDataLoaded) {
    return cachedVersionData
  }

  if (!pendingVersionCheck) {
    pendingVersionCheck = (async () => {
      try {
        const res = await fetch(`/version.json?t=${Date.now()}`)
        if (!res.ok) return null
        return await res.json()
      } catch {
        return null
      }
    })().then(data => {
      cachedVersionData = data
      versionDataLoaded = true
      return data
    }).finally(() => {
      pendingVersionCheck = null
    })
  }

  return pendingVersionCheck
}

// 简单语义化版本比较：latest > seen 返回 true
function isNewer(latest, seen) {
  const parse = v => v.split('.').map(Number)
  const [la, lb, lc] = parse(latest)
  const [sa, sb, sc] = parse(seen)
  if (la !== sa) return la > sa
  if (lb !== sb) return lb > sb
  return lc > sc
}
