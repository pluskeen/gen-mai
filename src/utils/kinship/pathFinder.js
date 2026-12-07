/**
 * 路径搜索模块
 *
 * 核心设计：
 *   BFS 只走血亲边（父/母/子/女/养子/养女）。
 *   配偶是每个血亲节点的叶子，不是 BFS 继续走的中间节点。
 *   路径里只有一次配偶跳转，且永远在末尾。
 *
 * 对外导出：
 *   findPaths(baseId, indexes) → Map<targetId, PathObject>
 *
 * PathObject 格式（供 resultCorrector 消费）：
 * {
 *   _isStepChild:         boolean,       // 旧数据（无 otherParentId）下，外来配偶未认领的配偶直接子女
 *   _titleOverride:       string[]|null, // 直接给定的称谓（嫡母/庶母/继母/继父/继祖父/庶祖母/庶子/继子/伴侣等），跳过 relationship.js
 *   _tags:                {text, sensitive}[], // 附加标签（名分、同夫等），由 index.js 汇总到 UIResult.tags
 *   pathType:             string,        // 'self'|'spouse'|'child'|'descendant'|'parent'|'ancestor'|
 *                                        //   'sibling'|'peer-of-anchor'|'descendant-of-anchor'|
 *                                        //   'in-law'|'ex-in-law'
 *   relationshipText:     string|null,   // 投喂 relationship.js 的文本，如"爸爸的哥哥"
 *   upCount:              number,        // 到共同祖先前的 up 步数，供年龄收窄使用
 *   _isAdopted:           boolean,       // 子女是否为领养
 *   _subjectBirthDate:    string|null,   // 实际参与比较的中间人生日（如婶婶场景中叔叔的生日）；
 *                                        //   为 null 时直接用 targetBirthDate 参与比较
 *   _refBirthDate:        string|null,   // 比较基准（参照人）生日（如伯/叔场景中父亲的生日）；
 *                                        //   subject（_subjectBirthDate ?? targetBirthDate）与此比大小
 *   _altRelationshipText: string|null,   // 伯/叔无生日场景的备用路径文本
 * }
 *
 * baseId 类型判断（主线 vs 外来配偶）：
 *   childMemberIds.has(baseId) || childrenByParentId.has(baseId) → 主线成员，从 baseId 走血亲 BFS
 *   否则 + 有存续配偶           → 外来配偶，依次以每位存续配偶为 BFS 起点（一妻多夫时每位丈夫都走），
 *                                 路径加配偶前缀；亲子边写明为己出的子女先登记
 *   否则 + 无存续配偶           → 外来配偶（无存续），只走自己的子女及后代
 *
 * childMemberIds：在图谱中有"作为子女"记录的成员 id 集合。
 * childrenByParentId：在图谱中有"作为父母"记录的成员 id 集合（即 has(baseId) 表示 baseId 有子女）。
 * 两者结合保证家谱根节点（只有子女记录，无父母记录）也被判定为主线成员。
 */

import { ACTIVE_SPOUSE_TYPES } from '../../config/relationTypes.js'
import { attrsOf, unionOrderOf } from '../../domain/unionAttrs.js'
import { getFatherId, getMotherId } from './anchorFinder.js'
import {
  classifyStepGrandparent,
  classifyStepParent,
  pairKey,
  parentLinkOf,
  stepChildTitle,
  tag,
  unionKindTagText,
} from './stepFamily.js'

// ─────────────────────────────────────────────
// 深度限制
// ─────────────────────────────────────────────
/**
 * 向上 BFS 的最大 upCount 限制。
 *
 * relationship.js 词条边界：
 *   纯父系：m,f×12 均有词条，实用上限取 5
 *   含母系：m,f,f,f,f（depth 5）开始返回 []，取 4
 */
const ANCESTOR_DEPTH = {
  paternal: 5,  // 纯父系链（无母系跳转）最大向上步数
  mixed:    4,  // 含任意母系跳转的路径最大向上步数
}

// ─────────────────────────────────────────────
// 工具
// ─────────────────────────────────────────────

const ORDINAL = ['大', '二', '三', '四', '五', '六', '七', '八', '九', '十']
function ordinal(n) { return ORDINAL[n - 1] ?? `${n}` }

// ─────────────────────────────────────────────
// 路径对象构造
// ─────────────────────────────────────────────

function makePath(pathType, relationshipText, upCount, extra = {}) {
  return {
    pathType,
    relationshipText,
    upCount,
    _isAdopted:           extra._isAdopted           ?? false,
    _subjectBirthDate:    extra._subjectBirthDate     ?? null,
    _refBirthDate:        extra._refBirthDate         ?? null,
    _altRelationshipText: extra._altRelationshipText  ?? null,
    // 继亲/庶出等传统称谓：非空时直接取代 relationship.js 的结果
    _titleOverride:       extra._titleOverride        ?? null,
    _tags:                extra._tags                 ?? [],
  }
}

// ─────────────────────────────────────────────
// 血亲 BFS
// ─────────────────────────────────────────────

/**
 * 从 startId 开始走血亲 BFS，收集所有可达血亲节点及其配偶叶子。
 *
 * BFS 队列节点字段：
 *   id          — 当前节点 id
 *   relText     — 从 baseId 视角到当前节点的 relationship.js 投喂文本
 *                 （relationship.js 要求从基准人视角描述路径，不是从 startId 到 id 的路径）
 *   upCount     — 已走的向上步数（到共同祖先前）
 *   downCount   — 已走的向下步数（离开共同祖先后）
 *   nodeType    — 'root' | 'up' | 'down'
 *
 * relText 语义说明：
 *   主线模式下，relText 就是从 baseId 到 id 的链式文本，如 '爸爸的哥哥'。
 *   外来配偶模式下，relText 包含配偶前缀，如 '老公的爸爸的哥哥'。
 *   relationship.js 需要从基准人视角的完整路径文本，因此 relText 必须始终从
 *   baseId 视角描述，不能只是从 startId 到 id 的局部路径。
 *
 * @param {string|number} startId           - BFS 起点
 * @param {string|number} baseId            - 基准人 id
 * @param {string}        prefix            - 路径文本前缀（外来配偶时为"老公"或"老婆"，主线时为 ''）
 * @param {object}        indexes
 * @param {boolean}       [downOnly=false] - 只向下展开后代（不向上走父母、不展开直接同辈边），
 *   用于外来配偶以自己的子女为起点，避免绕回丈夫一侧。
 * @param {boolean}       [skipStartSpouses=false] - 是否跳过 startId 自身的配偶叶子。
 *   仅在 startId 是基准人的存续配偶时置为 true，避免把 baseId 本人写回 pathMap。
 * @returns {Map<id, PathObject>}
 */
function bloodBFS(startId, baseId, prefix, indexes, skipStartSpouses = false, downOnly = false) {
  const {
    memberById,
    parentsByChildId,
    childrenByParentId,
    spousesByMemberId,
    birthSortableSiblings,
    siblingEdgesByMemberId,
  } = indexes

  const result = new Map()
  const visited = new Set([baseId, startId])
  const baseSpouseIds = new Set((spousesByMemberId.get(baseId) ?? []).map(s => s.spouseId))
  const baseMember = memberById.get(baseId)
  const baseBD = baseMember?.birthDate ?? null

  // prefixUpCount：配偶前缀不贡献 upCount（配偶跳转不是血亲的向上步）
  const prefixUpCount = 0

  // 初始队列：startId 节点，relText=prefix（外来配偶时为"老公"，主线时为''）
  const queue = [{
    id:              startId,
    relText:         prefix,
    spouseRelText:   prefix,   // 用于挂配偶叶子的路径文本（与 relText 相同，除非兄弟姐妹有排行）
    upCount:         0,
    downCount:       0,
    hasMaternalHop:  false,    // 路径上是否曾经走过母亲边（决定深度限制）
    nodeType:        'root',
  }]

  while (queue.length > 0) {
    const { id, relText, spouseRelText, upCount, downCount, hasMaternalHop, nodeType, viaChildId } = queue.shift()
    const member = memberById.get(id)
    if (!member) continue

    // ── 挂配偶叶子 ──────────────────────────────────────────────────────
    // 仅当 skipStartSpouses=true 时，跳过 startId 自身的配偶列表。
    // 使用场景：startId 是基准人的存续配偶，其配偶列表中含 baseId 本人，
    // 挂入会产生自环。其他情况（主线 BFS / 无存续配偶子女 BFS）均不跳过。
    const skipSpouseLeaves = (id === startId && skipStartSpouses)
    if (!skipSpouseLeaves) {
      // spouseRelText：专门用于配偶路径，不带排行（如'哥哥'而非'大哥'）
      // 基准人的直接父母（主线）：其另一位配偶不是基准人的生身父/母时，按继亲称谓处理
      const isDirectParent = prefix === '' && nodeType === 'up' && upCount === 1 && downCount === 0
      // 基准人的祖辈（主线）：同理，非亲生祖父/祖母的另一位配偶按庶/继/嫡祖辈称谓处理
      const isGrandparent = prefix === '' && nodeType === 'up' && upCount === 2 && downCount === 0 && viaChildId != null
      const paternalGrand = (spouseRelText ?? '').startsWith('爸爸')
      for (const sp of (spousesByMemberId.get(id) ?? [])) {
        const spId = sp.spouseId
        if (visited.has(spId)) continue
        // 过滤：跳过与 baseId 共享同一配偶节点的人（避免"前夫的老婆"类路径）
        if (baseSpouseIds.has(spId)) continue

        const spMember = memberById.get(spId)
        let step = null
        if (spMember && isDirectParent) step = classifyStepParent(indexes, baseId, member, spMember)
        else if (spMember && isGrandparent) step = classifyStepGrandparent(indexes, viaChildId, member, spMember, paternalGrand)

        // 非婚伴侣不是姻亲：仅当其为基准人父母的伴侣时给出称谓，其余路径不展开
        if (sp.isPartner) {
          if (!step) continue
          visited.add(spId)
          result.set(spId, makePath('partner', null, upCount, { _titleOverride: [step.title], _tags: step.tags }))
          continue
        }
        visited.add(spId)

        const spLabel = member.gender === 'male' ? '老婆' : '老公'
        const spText = spouseRelText ? `${spouseRelText}的${spLabel}` : spLabel

        // 若当前节点是旁系同辈（_refBirthDate===baseBD），配偶叶子也沿用同一参照人
        const anchorPath = result.get(id)
        const spRefBD = anchorPath?._refBirthDate === baseBD ? baseBD : null

        result.set(spId, makePath(
          sp.isDivorced ? 'ex-in-law' : 'in-law',
          spText,
          upCount,
          {
            _subjectBirthDate: member.birthDate ?? null,
            _refBirthDate: spRefBD,
            _titleOverride: step ? [step.title] : null,
            _tags: step?.tags ?? [],
          },
        ))
      }
    }

    // ── 直接同辈边：兄弟姐妹关系类型（不经共同父母）─────────────────────
    // 只在 BFS 根节点（startId 本人）展开：这类边用于用户直接标注兄弟姐妹关系、
    // 但未记录共同父母的场景。更深层节点（如祖辈本身的直接兄弟姐妹）不在此展开。
    if (nodeType === 'root' && !downOnly) {
      for (const sib of (siblingEdgesByMemberId.get(id) ?? [])) {
        const { siblingId, isElder } = sib
        if (visited.has(siblingId)) continue
        const sibMember = memberById.get(siblingId)
        if (!sibMember) continue
        visited.add(siblingId)

        const sibText = _directSiblingText(isElder, sibMember.gender, prefix)
        result.set(siblingId, makePath('sibling', sibText, 1, { _refBirthDate: baseBD }))
        queue.push({
          id: siblingId, relText: sibText, spouseRelText: sibText,
          upCount: 1, downCount: 1, hasMaternalHop: false, nodeType: 'down',
        })
      }
    }

    // ── 向上走：父亲 ────────────────────────────────────────────────────
    if (nodeType !== 'down' && !downOnly) {
      const fatherId = getFatherId(id, parentsByChildId)
      if (fatherId && !visited.has(fatherId)) {
        const newUp = upCount + 1
        // 父亲边不改变母系标记；超出深度限制时不标记 visited，
        // 允许另一条合规的更短路径稍后将其加入 result。
        if (newUp <= (hasMaternalHop ? ANCESTOR_DEPTH.mixed : ANCESTOR_DEPTH.paternal)) {
          visited.add(fatherId)
          const newRelText = relText ? `${relText}的爸爸` : '爸爸'
          const pt = downCount === 0 ? (newUp === 1 ? 'parent' : 'ancestor') : 'peer-of-anchor'
          result.set(fatherId, makePath(pt, newRelText, newUp))
          queue.push({ id: fatherId, relText: newRelText, spouseRelText: newRelText, upCount: newUp, downCount, hasMaternalHop, nodeType: 'up', viaChildId: id })
        }
      }

      // 向上走：母亲
      const motherId = getMotherId(id, parentsByChildId)
      if (motherId && !visited.has(motherId)) {
        const newUp = upCount + 1
        // 母亲边永久标记 hasMaternalHop；超出混合路径深度时不标记 visited，
        // 允许另一条合规路径稍后将其加入 result。
        if (newUp <= ANCESTOR_DEPTH.mixed) {
          visited.add(motherId)
          const newRelText = relText ? `${relText}的妈妈` : '妈妈'
          const pt = downCount === 0 ? (newUp === 1 ? 'parent' : 'ancestor') : 'peer-of-anchor'
          result.set(motherId, makePath(pt, newRelText, newUp))
          queue.push({ id: motherId, relText: newRelText, spouseRelText: newRelText, upCount: newUp, downCount, hasMaternalHop: true, nodeType: 'up', viaChildId: id })
        }
      }
    }

    // ── 向下走：子女 ────────────────────────────────────────────────────
    // 只有向上走过（upCount > prefixUpCount）或在 root 节点时，才能继续向下。
    // 这防止从 baseId 出发直接向下再向上绕回，但允许到达祖先后展开旁系。
    if (nodeType !== 'up' || upCount > prefixUpCount) {
      for (const child of (childrenByParentId.get(id) ?? [])) {
        const childId = child.memberId
        if (visited.has(childId)) continue
        visited.add(childId)

        const newDown = downCount + 1

        // 确定 pathType
        let pt
        if (upCount === prefixUpCount) {
          pt = newDown === 1 ? 'child' : 'descendant'
        } else if (upCount === prefixUpCount + 1 && downCount === 0) {
          pt = 'sibling'
        } else {
          pt = downCount === 0 ? 'peer-of-anchor' : 'descendant-of-anchor'
        }

        // ── relationship.js 投喂文本生成 ──────────────────────────────────
        // relText 必须是从 baseId 视角的路径，用于直接投喂 relationship.js。
        // 例：伯父路径：baseId→父(up=1)→爷爷(up=2)→伯父(down)
        //   此时 id=爷爷, relText='爸爸的爸爸'
        //   但 relationship.js 需要的是 '爸爸的哥哥'（从 baseId 视角），
        //   不是 '爸爸的爸爸的哥哥'（从爷爷视角展开）。
        //
        // 解决方案：
        //   - 兄弟姐妹（up=1, down=0→1）：relText='爸爸'，生成 '哥哥'/'弟弟' 等
        //   - 父辈同辈（up=2, down=0→1）：relText='爸爸的爸爸'，需要截掉最后一段，
        //     用 '爸爸的哥哥'/'爸爸的弟弟' 等
        //   - 更高辈旁系（up≥3, down=0→1）：同理，截掉最后一段（最近祖先），
        //     用 '爸爸的爸爸的哥哥' 等
        //   - 旁系后代（down≥2）：在旁系成员的 relText 基础上追加子女标签
        //
        // 实现：用 parentRelText（截掉最后一段的祖先文本）+ 子女标签

        let relTextForChild
        let altText = null
        let refBD = null
        let subjectBD = null
        let childSpouseRelText = null  // 挂配偶叶子用的路径文本（兄弟姐妹时与 relTextForChild 不同）

        if (pt === 'child' || pt === 'descendant') {
          // 纯向下：直接追加子女标签
          const childLabel = child.gender === 'male' ? '儿子' : '女儿'
          relTextForChild = relText ? `${relText}的${childLabel}` : childLabel
          childSpouseRelText = relTextForChild

        } else if (pt === 'sibling') {
          // 兄弟姐妹：id 是父/母节点，relText 是父/母节点的路径文本
          let _spouseRelText
          ;({ relTextForChild, altText, refBD, spouseRelText: _spouseRelText } = _siblingText(
            child, baseBD, id, relText, birthSortableSiblings, memberById,
          ))
          childSpouseRelText = _spouseRelText ?? relTextForChild

        } else {
          // 旁系：从父节点的父节点（即 baseId 的祖先）视角展开
          // parentRelText = relText 截掉最后一段（最近祖先节点的标签）
          // 例：relText='爸爸的爸爸' → parentRelText='爸爸'
          //     relText='老公的爸爸的爸爸' → parentRelText='老公的爸爸'
          const lastSep = relText.lastIndexOf('的')
          const parentRelText = lastSep >= 0 ? relText.slice(0, lastSep) : ''

          if (pt === 'peer-of-anchor' && downCount === 0) {
            // 第一次向下走旁系（叔伯姑/舅姨等）
            const refParentId = _findSiblingRefId(baseId, id, parentsByChildId)
            const refParent = refParentId ? memberById.get(refParentId) : null
            refBD = refParent?.birthDate ?? null
            ;({ relTextForChild, altText } = _parentPeerText(
              child, parentRelText, refBD, id, childrenByParentId, memberById,
            ))
          } else {
            // 旁系后代：在已有旁系成员 relText 基础上追加子女标签
            const childLabel = child.gender === 'male' ? '儿子' : '女儿'
            // 旁系成员本身的 relText（已存在于 result）
            // 旁系后代的 relText = 旁系成员的 relText + '的' + childLabel
            // 但此时 result 里旁系成员的 relText 可能是 altText 的主路径，
            // 所以直接用 result.get(id)?.relationshipText 更准确
            const anchorPath = result.get(id)
            const anchorRelText = anchorPath?.relationshipText ?? relText
            relTextForChild = `${anchorRelText}的${childLabel}`
            // 旁系同辈（堂兄弟姐妹等）的收窄参照人是 baseId 本人生日（谁比我大/小）。
            // 旁系更深后代（堂侄等）暂不收窄（refBD=null）。
            refBD = newDown === upCount ? baseBD : null
          }
          childSpouseRelText = relTextForChild
        }

        // upCount 传递：relationship.js 的 upCount 含义是"到达共同祖先的向上步数"
        // 旁系节点的 upCount 保持不变（与祖先节点相同），后代节点也保持同一 upCount
        result.set(childId, makePath(pt, relTextForChild, upCount, {
          _isAdopted:           child.isAdopted ?? false,
          _refBirthDate:        refBD,
          _altRelationshipText: altText,
          _subjectBirthDate:    subjectBD,
        }))

        // 队列里的 relText 用于继续向下展开后代，保持链式文本追加
        const childLabel = child.gender === 'male' ? '儿子' : '女儿'
        const queueRelText = relText ? `${relText}的${childLabel}` : childLabel
        queue.push({ id: childId, relText: queueRelText, spouseRelText: childSpouseRelText ?? queueRelText, upCount, downCount: newDown, hasMaternalHop, nodeType: 'down' })
      }
    }
  }

  return result
}

// ─────────────────────────────────────────────
// 兄弟姐妹关系文本生成
// ─────────────────────────────────────────────

/**
 * 生成兄弟姐妹的 relationshipText。
 *
 * parentId:      父/母节点的成员 id（用于 birthSortableSiblings 排行查询）
 * parentRelText: 从 baseId 视角到父/母的路径文本
 *   主线模式：'爸爸'/'妈妈' → relationship.js 直接接受 '哥哥'/'大姐' 等
 *   外来配偶：'老公的爸爸' -> 需要拼前缀，让 relationship.js 识别为姻亲称呼
 *
 * 返回 { relTextForChild, altText, refBD, spouseRelText }
 * - relTextForChild: 兄弟姐妹本身使用的路径文本（可带排行，带前缀）
 * - spouseRelText:   挂配偶叶子时使用（不带排行，带前缀）
 * - altText:         无生日时的备用候选（younger 候选，带前缀）
 * - refBD:           年龄收窄参照人生日（baseId 生日）
 */
function _siblingText(child, baseBD, parentId, parentRelText, birthSortableSiblings, memberById) {
  const gender = child.gender
  const targetBD = child.birthDate ?? null
  const isElder = targetBD && baseBD ? targetBD < baseBD : null

  // 主线模式（parentRelText='' 或 '爸爸'/'妈妈'）：不加前缀，relationship.js 直接识别兄弟标签
  // 外来配偶模式（parentRelText='老公的爸爸' 等）：只取配偶前缀（'老公的'/'老婆的'），
  // 不包含父母段，让 relationship.js 识别"老公的姐姐"而非"老公的爸爸的姐姐"
  const spouseMatch = parentRelText.match(/^(老公|老婆)/)
  const needsPrefix = !!spouseMatch
  const prefix = needsPrefix ? `${spouseMatch[1]}的` : ''

  // 所有同辈（含基准人）都有生日时尝试排行
  const sorted = birthSortableSiblings.get(parentId) ?? []
  const allHaveBirth = sorted.length > 1 && sorted.every(id => memberById.get(id)?.birthDate)

  // targetBD !== baseBD：排除同生日情况。
  // 同生日时 isElder=false 但 rank 可能是 1（两人生日相同，sort 不保证相对顺序），
  // rank=1 在 isElder=false 分支语义上无意义，跌落到下方 bare 文本分支更合适。
  // !needsPrefix：排行称呼（大哥/二哥等）只对主线兄弟姐妹有效；外来配偶模式下
  // relationship.js 只认无排行的"老公的哥哥/弟弟"等文本，排行文本（"老公的大哥"）
  // 不在词库范围内，会返回空结果。
  if (!needsPrefix && allHaveBirth && targetBD && baseBD && targetBD !== baseBD) {
    const rank = sorted.indexOf(child.memberId) + 1
    const ol = ordinal(rank)
    let text
    if (isElder) {
      text = rank === 1 ? (gender === 'male' ? '大哥' : '大姐') : (gender === 'male' ? `${ol}哥` : `${ol}姐`)
    } else {
      text = rank === 1 ? (gender === 'male' ? '弟弟' : '妹妹') : (gender === 'male' ? `${ol}弟` : `${ol}妹`)
    }
    const unranked = isElder
      ? (gender === 'male' ? '哥哥' : '姐姐')
      : (gender === 'male' ? '弟弟' : '妹妹')
    return {
      relTextForChild: `${prefix}${text}`,
      altText: null,
      refBD: baseBD,
      spouseRelText: `${prefix}${unranked}`,
    }
  }

  if (isElder !== null) {
    const text = isElder
      ? (gender === 'male' ? '哥哥' : '姐姐')
      : (gender === 'male' ? '弟弟' : '妹妹')
    return {
      relTextForChild: `${prefix}${text}`,
      altText: null,
      refBD: baseBD,
      spouseRelText: `${prefix}${text}`,
    }
  }

  // 无生日：两候选
  const elder   = gender === 'male' ? '哥哥' : '姐姐'
  const younger = gender === 'male' ? '弟弟' : '妹妹'
  return {
    relTextForChild: `${prefix}${elder}`,
    altText: `${prefix}${younger}`,
    refBD: baseBD,
    spouseRelText: `${prefix}${elder}`,
  }
}

/**
 * 生成直接同辈边（无共同父母记录）的兄弟姐妹文本。
 * isElder 由 relationType 显式给出，无需按生日/排行推断，也无排行候选（不知道全部兄弟姐妹）。
 *
 * prefix：BFS 根节点的路径前缀（主线为 ''，外来配偶为 '老公'/'老婆'）。
 */
function _directSiblingText(isElder, gender, prefix) {
  const needsPrefix = prefix === '老公' || prefix === '老婆'
  const p = needsPrefix ? `${prefix}的` : ''
  const text = isElder
    ? (gender === 'male' ? '哥哥' : '姐姐')
    : (gender === 'male' ? '弟弟' : '妹妹')
  return `${p}${text}`
}

// ─────────────────────────────────────────────
// 父辈同辈关系文本生成
// ─────────────────────────────────────────────

/**
 * 在 baseId 的直系祖先链上，找到父节点是 grandparentId 的那个成员（即参照人）。
 * 用于确定伯/叔/伯公/叔公等的年龄收窄参照人（该参照人是 grandparentId 的子女之一）。
 *
 * 从 baseId 向上逐层迭代，直到找到某个祖先的父/母恰好是 grandparentId。
 *
 * 例：baseId=me, grandparentId=ggf（曾祖父）
 *   迭代路径：me → f → gf → gf 的父是 ggf → 返回 gf
 */
function _findSiblingRefId(baseId, grandparentId, parentsByChildId) {
  const MAX_DEPTH = 12
  // 当前候选集：baseId 的所有祖先（逐层向上扩展）
  let current = new Set([baseId])

  for (let depth = 0; depth < MAX_DEPTH; depth++) {
    const next = new Set()
    for (const pid of current) {
      const p = parentsByChildId.get(pid)
      if (!p) continue
      for (const parentId of [p.father, p.mother, p.adoptiveFather, p.adoptiveMother]) {
        if (!parentId) continue
        // 找到了：pid 的父/母是 grandparentId，pid 即为参照人
        if (parentId === grandparentId) return pid
        next.add(parentId)
      }
    }
    if (next.size === 0) break
    current = next
  }
  return null
}

/**
 * 生成父辈同辈（爸爸/妈妈的兄弟姐妹）的关系文本。
 * parentRelText：从 baseId 视角到父/母的路径文本（如 '爸爸' 或 '老公的爸爸'）。
 *
 * relationship.js 要求路径文本中使用亲属称谓（哥哥/姐姐/弟弟/妹妹），
 * 而不是已推导的结果称呼（姑/姨/叔/伯），即：
 *   '爸爸的大姐' → relationship.js → '大姑' ✓
 *   '爸爸的大姑' → relationship.js → '姑奶奶' ✗（被错误解析为向上的链式路径）
 *
 * 男女旁系统一规则：
 *   有生日 → 先与参照人（父/母）比长幼，再在同组内排行
 *   无生日 → 两候选（哥哥/弟弟 或 姐姐/妹妹）
 *
 * 排行只在"年长子集"或"年幼子集"内计算，通过生日严格大于/小于参照人，
 * 自然排除参照人本人（尤其母系：母亲本人是女性，不可算进姐妹排行）。
 * 仅在一级旁系（parentRelText 不含'的'）时排行；更远旁系不用排行。
 *
 * 返回 { relTextForChild, altText }
 */
function _parentPeerText(child, parentRelText, refBirthDate, grandparentId, childrenByParentId, memberById) {
  const gender = child.gender
  const targetBD = child.birthDate ?? null
  const parentPrefix = parentRelText ? `${parentRelText}的` : ''
  const isFemale = gender === 'female'
  const elderWord = isFemale ? '姐姐' : '哥哥'
  const youngerWord = isFemale ? '妹妹' : '弟弟'
  const siblings = childrenByParentId.get(grandparentId) ?? []
  const sameSex = siblings.filter(c => c.gender === gender)
  const allHaveBirth = sameSex.length > 0 && sameSex.every(c => c.birthDate)

  // 无参照人生日：无法相对长幼。女性若同辈均有生日，退回绝对出生序（深旁系常见：
  // 配偶侧祖先链上找不到参照父母），避免姐姐/妹妹双路得出同义重复称呼。
  if (!targetBD || !refBirthDate) {
    if (isFemale && targetBD && allHaveBirth) {
      const sorted = [...sameSex].sort((a, b) => a.birthDate < b.birthDate ? -1 : 1)
      const rank = sorted.findIndex(c => c.memberId === child.memberId) + 1
      if (rank > 0) {
        const label = rank === 1 ? '大姐' : `${ordinal(rank)}姐`
        return { relTextForChild: `${parentPrefix}${label}`, altText: null }
      }
    }
    return {
      relTextForChild: `${parentPrefix}${elderWord}`,
      altText:         `${parentPrefix}${youngerWord}`,
    }
  }

  const isElder = targetBD < refBirthDate
  const canRank = !parentRelText.includes('的')

  // 有排行时用 '大哥'/'二哥'/'大姐'/'大妹' 等，让 relationship.js 输出带排行的称呼
  if (canRank && allHaveBirth && sameSex.length > 1) {
    const subgroup = isElder
      ? [...sameSex].filter(c => c.birthDate < refBirthDate).sort((a, b) => a.birthDate < b.birthDate ? -1 : 1)
      : [...sameSex].filter(c => c.birthDate > refBirthDate).sort((a, b) => a.birthDate < b.birthDate ? -1 : 1)
    const rank = subgroup.findIndex(c => c.memberId === child.memberId) + 1
    if (rank > 0) {
      let label
      if (isFemale) {
        label = isElder
          ? (rank === 1 ? '大姐' : `${ordinal(rank)}姐`)
          : (rank === 1 ? '大妹' : `${ordinal(rank)}妹`)
      } else {
        label = isElder
          ? (rank === 1 ? '大哥' : `${ordinal(rank)}哥`)
          : (rank === 1 ? '大弟' : `${ordinal(rank)}弟`)
      }
      return { relTextForChild: `${parentPrefix}${label}`, altText: null }
    }
  }

  return { relTextForChild: `${parentPrefix}${isElder ? elderWord : youngerWord}`, altText: null }
}

// ─────────────────────────────────────────────
// 主入口
// ─────────────────────────────────────────────

// 执行流程
//
// findPaths(baseId, indexes)
//   1. 注册本人 (self) 和所有配偶 (spouse / ex-spouse)
//   2. 判断 baseId 是主线成员还是外来配偶
//
//   【主线成员】
//   └─ bloodBFS(baseId, '', indexes)
//
//   【外来配偶·有存续配偶】
//   └─ bloodBFS(primarySpouseId, '老公'|'老婆', indexes, skipStartSpouses=true)
//      跳过存续配偶自身的配偶叶子，防止 baseId 写回 pathMap
//
//   【外来配偶·无存续配偶】
//   └─ 遍历自己的子女，每个子女再调用
//      bloodBFS(childId, '儿子'|'女儿', indexes)
//
// bloodBFS(startId, baseId, prefix, indexes, skipStartSpouses)
//   初始队列 = { id=startId, relText=prefix, upCount=0, downCount=0, nodeType='root' }
//   BFS 循环：
//   ├─ 挂配偶叶子 (in-law / ex-in-law)
//   │    _subjectBirthDate = 血亲本人生日（如婶婶←叔叔生日），
//   │    _refBirthDate     = 旁系同辈节点时继承 baseBD，否则 null
//   │
//   ├─ 向上（nodeType ≠ 'down'）
//   │    父亲边：hasMaternalHop 不变，upCount+1，超 paternal(5) 上限跳过
//   │    母亲边：hasMaternalHop=true，upCount+1，超 mixed(4) 上限跳过
//   │
//   └─ 向下（nodeType ≠ 'up' || upCount > 0）
//        child/descendant (upCount=0)
//            直接追加 儿子/女儿 标签
//        sibling (upCount=1, 首次向下)
//            _siblingText → 哥/弟/姐/妹 ± 排行，refBD = baseBD
//        peer-of-anchor (upCount≥2, 首次向下)
//            _findSiblingRefId 找参照人 + _parentPeerText → 哥/弟/姐/妹 ± 排行
//        descendant-of-anchor (再次向下)
//            relText = 旁系成员 relText + 儿子/女儿
//            newDown = upCount 时 refBD = baseBD（同辈收窄），否则 null

/**
 * 外来配偶自己的子女及后代（不经配偶的兄弟/祖辈绕路），直接以「儿子/女儿」起算。
 * 一妻多夫时，不同丈夫兄弟之间的子女也不会被误称为侄子。
 */
function walkOwnChildren(baseId, indexes, result) {
  const { childrenByParentId } = indexes
  for (const child of (childrenByParentId.get(baseId) ?? [])) {
    const childId = child.memberId
    if (result.has(childId)) continue
    const childLabel = child.gender === 'male' ? '儿子' : '女儿'
    result.set(childId, makePath('child', childLabel, 0, { _isAdopted: child.isAdopted ?? false }))

    // 以子女为起点继续向下（走后代），同时以 baseId 为过滤基准
    const descPaths = bloodBFS(childId, baseId, childLabel, indexes, false, true)
    for (const [id, path] of descPaths) {
      if (!result.has(id)) result.set(id, path)
    }
  }
}

/**
 * 主线成员：配偶名下、另一方是配偶的子女（例如一妻多夫、再嫁带来的子女）称为继子女/庶子女。
 * 只处理存续婚姻；这些子女不在基准人的血亲 BFS 中，需要单独登记。
 */
function addStepChildren(baseId, indexes, result) {
  const { memberById, spousesByMemberId, parentLinksByChild } = indexes
  const spouses = (spousesByMemberId.get(baseId) ?? []).filter(sp => sp.isActive)
  if (spouses.length === 0) return
  for (const [childId, links] of parentLinksByChild) {
    if (result.has(childId)) continue
    const child = memberById.get(childId)
    if (!child) continue
    for (const link of links) {
      if (!link.hasOther || link.parentId === baseId) continue
      const sp = spouses.find(x => x.spouseId === link.otherParentId)
      if (!sp) continue
      const spMember = memberById.get(sp.spouseId)
      const spLabel = spMember?.gender === 'male' ? '老公' : '老婆'
      const childLabel = child.gender === 'male' ? '儿子' : '女儿'
      result.set(childId, makePath('child', `${spLabel}的${childLabel}`, 0, {
        _titleOverride: [stepChildTitle(indexes, link.parentId, sp.spouseId, child.gender)],
      }))
      break
    }
  }
}

/**
 * 外来配偶（妻）视角：同一丈夫的其他存续妻子互称姐妹，婚序在前者为姐姐。
 */
function addCoSpouses(baseId, primarySpouseId, indexes, result) {
  const { memberById, spousesByMemberId, unionByPair } = indexes
  const base = memberById.get(baseId)
  const husband = memberById.get(primarySpouseId)
  if (base?.gender !== 'female' || husband?.gender !== 'male') return
  const myRel = unionByPair.get(pairKey(primarySpouseId, baseId))
  const myOrder = unionOrderOf(myRel ?? {}, primarySpouseId)
  for (const sp of (spousesByMemberId.get(primarySpouseId) ?? [])) {
    if (sp.spouseId === baseId || !ACTIVE_SPOUSE_TYPES.has(sp.relationType) || result.has(sp.spouseId)) continue
    const other = memberById.get(sp.spouseId)
    if (other?.gender !== 'female') continue
    const order = unionOrderOf(unionByPair.get(pairKey(primarySpouseId, sp.spouseId)) ?? {}, primarySpouseId)
    result.set(sp.spouseId, makePath('co-spouse', null, 0, {
      _titleOverride: [order < myOrder ? '姐姐' : '妹妹'],
      _tags: [tag('同夫')],
    }))
  }
}

/**
 * 从 baseId 出发，找到所有可达成员的路径对象。
 *
 * @param {string|number} baseId
 * @param {object}        indexes - buildIndexes 返回值
 * @returns {Map<id, PathObject>}
 */
export function findPaths(baseId, indexes) {
  const {
    memberById,
    activeSpousesByMemberId,
    spousesByMemberId,
    childrenByParentId,
    childMemberIds,
    siblingEdgesByMemberId,
  } = indexes

  const result = new Map()

  // ── 本人 ────────────────────────────────────────────────────────────
  result.set(baseId, makePath('self', '本人', 0))

  // ── baseId 自己的配偶（存续 + 已离） ────────────────────────────────
  const baseUnions = spousesByMemberId.get(baseId) ?? []
  const baseMarriageCount = baseUnions.filter(sp => !sp.isPartner).length
  for (const sp of baseUnions) {
    const spMember = memberById.get(sp.spouseId)
    if (!spMember) continue
    if (sp.isPartner) {
      result.set(sp.spouseId, makePath('partner', null, 0, { _titleOverride: ['伴侣'] }))
      continue
    }
    const text = sp.isDivorced
      ? (spMember.gender === 'male' ? '前夫' : '前妻')
      : (spMember.gender === 'male' ? '老公' : '老婆')
    // 名分标签：多段婚姻或非原配时标出（正室/继室/侧室/平妻…）
    const unionRel = indexes.unionByPair.get(pairKey(baseId, sp.spouseId))
    const kind = attrsOf(unionRel).kind
    const showKind = !!kind && (baseMarriageCount > 1 || kind !== 'principal')
    const kindText = showKind ? unionKindTagText(unionRel, memberById.get(baseId), spMember) : ''
    result.set(sp.spouseId, makePath('spouse', text, 0, { _tags: kindText ? [tag(kindText)] : [] }))
  }

  // 主线判断：
  //   1. isSpouseMember 字段为 true -> 外来配偶（显式标记，优先级最高）
  //   2. 有父母记录（childMemberIds）、有子女记录（childrenByParentId）
  //      或有直接兄弟姐妹边（siblingEdgesByMemberId）→ 主线
  //   3. 均不满足 -> 外来配偶（历史数据 fallback）
  const baseMemberObj = memberById.get(baseId)
  const isMainLine = baseMemberObj?.isSpouseMember === true
    ? false
    : (childMemberIds.has(baseId) || childrenByParentId.has(baseId) || siblingEdgesByMemberId.has(baseId))

  if (isMainLine) {
    // ── 主线成员：从 baseId 走血亲 BFS ─────────────────────────────────
    const paths = bloodBFS(baseId, baseId, '', indexes)
    for (const [id, path] of paths) {
      if (!result.has(id)) result.set(id, path)
    }
    addStepChildren(baseId, indexes, result)
  } else {
    // ── 外来配偶 ────────────────────────────────────────────────────────
    const activeSpouseIds = activeSpousesByMemberId.get(baseId) ?? []

    if (activeSpouseIds.length > 0) {
      // 有存续配偶：依次以每位存续配偶为 BFS 起点（一妻多夫时各丈夫都要走），路径加配偶前缀。
      // skipStartSpouses=true：跳过配偶自身的配偶列表（其中含 baseId 本人）。
      // 多位丈夫共有的祖辈、兄弟等按婚序先到先得。
      const baseMemberById = memberById
      const claimed = baseMemberObj?.biologicalChildIds
      const claimedSet = Array.isArray(claimed) && claimed.length > 0 ? new Set(claimed) : null
      // 亲子边写明为己出的子女先登记，避免被丈夫兄弟一侧的路径抢先标成侄子等
      const ownByAttrs = [...indexes.parentLinksByChild].filter(([, links]) =>
        links.some(l => l.hasOther && l.otherParentId === baseId))
      if (ownByAttrs.length > 0) walkOwnChildren(baseId, indexes, result)
      for (const spouseId of activeSpouseIds) {
        const spouseMember = baseMemberById.get(spouseId)
        const prefix = spouseMember?.gender === 'male' ? '老公' : '老婆'
        const paths = bloodBFS(spouseId, baseId, prefix, indexes, true)
        // 配偶名下的直接子女：亲子边写明另一方时按 otherParentId 判定（妾所生为庶子女，
        // 其余非己出为继子女）；旧数据无该信息时，沿用 biologicalChildIds 显式认领名单
        for (const [id, path] of paths) {
          if (!/^(老公|老婆)的(儿子|女儿)$/.test(path.relationshipText ?? '')) continue
          const link = parentLinkOf(indexes, id, spouseId)
          if (link?.hasOther) {
            if (link.otherParentId === baseId) continue
            const gender = baseMemberById.get(id)?.gender
            path._titleOverride = [stepChildTitle(indexes, spouseId, link.otherParentId, gender)]
          } else if (claimedSet && !claimedSet.has(id)) {
            path._isStepChild = true
          }
        }
        for (const [id, path] of paths) {
          if (!result.has(id)) result.set(id, path)
        }
        addCoSpouses(baseId, spouseId, indexes, result)
      }
    } else {
      // 无存续配偶：只走自己的子女及后代
      walkOwnChildren(baseId, indexes, result)
    }
  }

  return result
}
