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
