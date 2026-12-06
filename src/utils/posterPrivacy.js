/**
 * 海报导出的隐私处理：剔除克隆画布里的敏感标签（庶出 / 非婚生等）。
 * 只操作 html2canvas onclone 传入的克隆节点，不触碰真实页面 DOM。
 * @param {{ querySelectorAll: (sel: string) => Iterable<{ remove: () => void, querySelector?: Function }> }} root
 */
export function stripSensitiveTags(root) {
  root.querySelectorAll('.ft-tag-sensitive').forEach(node => node.remove())
  // 标签行里只剩敏感标签时，整行一并移除，避免留下空行
  root.querySelectorAll('.ft-kinship-tags').forEach(node => {
    if (!node.querySelector('.ft-tag')) node.remove()
  })
}

/**
 * 分享页是否展示「庶出 / 非婚生」等敏感标签：
 * 分享者在分享设置里勾选隐藏「出身」(birthStatus) 时不展示；其余情况展示。
 * 注意这只是界面层隐藏，亲子与婚姻结构本身仍随分享数据下发。
 */
export function shouldShowSensitiveTags(hiddenFields) {
  return !(Array.isArray(hiddenFields) && hiddenFields.includes('birthStatus'))
}
