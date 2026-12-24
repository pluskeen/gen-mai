/**
 * 海报导出的隐私处理：剔除克隆画布里的敏感标签（非婚生等）。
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
 * 海报导出改为「中性视角」：不导本人的特殊标记，也不导称谓。
 *
 * 海报是给整族人看的通用图，不该把「本人」的朱砂描边、流光环、本印
 * 固化进去；称谓行同样是「以当前基准人视角」算出来的，换个人看就不对，
 * 也会让卡片出现两张不同的排版。去掉后所有卡片统一为「头像 + 姓名」。
 *
 * 只操作 html2canvas onclone 传入的克隆节点；同时顺带解决了两处导出
 * 观感问题：本人卡的 mask-composite 流光环（导出库不支持，会把整卡染红）、
 * 头像柔光在本人卡上换成朱砂（与网页不统一的来源）。
 * @param {{ querySelectorAll: (sel: string) => Iterable<any> }} root
 */
export function stripPersonalView(root) {
  // 称谓行：含「本人」三字、称谓、标签、加载点、「—」占位，整块去掉
  root.querySelectorAll('.ft-card-kinship').forEach(node => node.remove())
  // 本人印「本」
  root.querySelectorAll('.ft-seal').forEach(node => node.remove())

  // 本人卡的朱砂状态要先读掉，再改 class（改完就无从判断了）
  root.querySelectorAll('.ft-card.is-current').forEach(card => {
    const isFemale = card.classList.contains('female')
    const neutralStroke = card.getAttribute('data-stroke-neutral')
    if (neutralStroke) card.style.setProperty('--card-stroke', neutralStroke)

    // html2canvas 在克隆阶段就把 ::before / ::after 固化成
    // <html2canvaspseudoelement> 替身，只改 class 撤不掉它，必须直接处理：
    // 1. 卡面里的 conic 流光环铺满整卡（mask-composite 不被支持）→ 移除
    card.querySelectorAll('html2canvaspseudoelement').forEach(node => {
      if (node.parentElement?.classList.contains('ft-card-face')) node.remove()
    })
    // 2. 头像柔光在本人卡上被换成了朱砂 → 换回性别色，与其它卡统一
    const tint = isFemale ? '154, 90, 98' : '74, 106, 124'
    const glow =
      `radial-gradient(circle closest-side, ` +
      `rgba(${tint}, 0.36) 0%, rgba(${tint}, 0) 100%)`
    card.querySelectorAll('html2canvaspseudoelement').forEach(node => {
      if (!node.parentElement?.classList.contains('ft-avatar')) return
      node.style.backgroundImage = glow
    })
  })

  // 去掉本人态与「有称谓」态，让卡片回到统一的居中排版与性别配色
  root.querySelectorAll('.ft-card').forEach(card => {
    card.classList.remove('is-current', 'has-kinship')
  })
}

/**
 * 分享页是否展示「非婚生」等敏感标签：
 * 分享者在分享设置里勾选隐藏「出身」(birthStatus) 时不展示；其余情况展示。
 * 注意这只是界面层隐藏，亲子与婚姻结构本身仍随分享数据下发。
 */
export function shouldShowSensitiveTags(hiddenFields) {
  return !(Array.isArray(hiddenFields) && hiddenFields.includes('birthStatus'))
}
