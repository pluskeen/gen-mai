/**
 * 状态条轮询：页面可见时按固定间隔触发；隐藏时暂停，回到前台立刻补一次。
 */

export const STATUS_POLL_MS = 20_000

/**
 * @param {{
 *   intervalMs?: number,
 *   onTick: () => void,
 *   isHidden?: () => boolean,
 *   addListener?: typeof document.addEventListener,
 *   removeListener?: typeof document.removeEventListener,
 * }} options
 * @returns {() => void} 停止轮询并卸掉可见性监听
 */
export function startStatusPoll({
  intervalMs = STATUS_POLL_MS,
  onTick,
  isHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden',
  addListener = typeof document !== 'undefined' ? document.addEventListener.bind(document) : null,
  removeListener = typeof document !== 'undefined' ? document.removeEventListener.bind(document) : null,
} = {}) {
  let timer = null

  function stopTimer() {
    if (timer != null) {
      clearInterval(timer)
      timer = null
    }
  }

  function startTimer() {
    stopTimer()
    timer = setInterval(() => {
      if (!isHidden()) onTick()
    }, intervalMs)
  }

  function onVisibility() {
    if (isHidden()) {
      stopTimer()
      return
    }
    onTick()
    startTimer()
  }

  if (!isHidden()) startTimer()
  addListener?.('visibilitychange', onVisibility)

  return () => {
    stopTimer()
    removeListener?.('visibilitychange', onVisibility)
  }
}
