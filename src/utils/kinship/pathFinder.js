/**
 * 路径搜索：血亲 BFS + 配偶叶；产出原子链与 relationCode。
 */

import { ACTIVE_SPOUSE_TYPES } from '../../config/relationTypes.js'
import { marriageOrdinalText, unionOrderOf } from '../../domain/unionAttrs.js'
import { ANCESTOR_DEPTH } from './config.js'
import { CoreAtom, ExtAtom, childAtom, siblingAtom } from './atoms.js'
import { parseCode, serializeCode } from './code.js'
import { codeToPathText } from './pathText.js'
import { resolveUpFather, resolveUpMother } from './parentAtoms.js'
import {
  classifyStepGrandparent,
  classifyStepParent,
  pairKey,
  parentLinkOf,
  tag,
} from './stepFamily.js'

const UP_ATOMS = new Set(['f', 'm', 'adopt_f', 'adopt_m'])
const DOWN_ATOMS = new Set(['s', 'd', 'adopt_s', 'adopt_d'])

function generationCounts(atoms) {
  let up = 0
  let down = 0
  for (const raw of atoms) {
    const a = raw.replace(/&[ol]$/, '')
    if (UP_ATOMS.has(a)) up += 1
    if (DOWN_ATOMS.has(a)) down += 1
  }
  return { up, down }
}

function ancestorBirthAtOffset(baseId, offset, parentsByChildId, memberById) {
  let id = baseId
  for (let i = 0; i < offset; i += 1) {
    const f = resolveUpFather(id, parentsByChildId)
    const m = resolveUpMother(id, parentsByChildId)
    const next = f ?? m
    if (!next) return null
    id = next.id
  }
  return memberById.get(id)?.birthDate ?? null
}

function refBirthForCollateral(baseId, childAtoms, parentsByChildId, memberById) {
  const { up, down } = generationCounts(childAtoms)
  const diff = up - down
  if (diff <= 0) return memberById.get(baseId)?.birthDate ?? null
  return ancestorBirthAtOffset(baseId, diff, parentsByChildId, memberById)
}

function appendSpouseAtom(code, altCode, leafAtom) {
  if (!code) return { relationCode: null, altRelationCode: null }
  const { atoms, elderMark } = parseCode(code)
  const relationCode = serializeCode([...atoms, leafAtom], elderMark)
  let altRelationCode = null
  if (altCode) {
    const alt = parseCode(altCode)
    altRelationCode = serializeCode([...alt.atoms, leafAtom], alt.elderMark)
  }
  return { relationCode, altRelationCode }
}

function makePath(pathType, atoms, upCount, extra = {}) {
  const elderMark = extra.elderMark ?? null
  const relationCode = extra.relationCode != null
    ? extra.relationCode
    : (atoms?.length ? serializeCode(atoms, elderMark) : null)
  const altRelationCode = extra.altRelationCode ?? null
  return {
    pathType,
    atoms: atoms ?? [],
    relationCode,
    rank: extra.rank ?? null,
    altRelationCode,
    relationshipText:
      extra.relationshipText ??
      (relationCode ? codeToPathText(relationCode) : null),
    upCount,
    _subjectBirthDate: extra._subjectBirthDate ?? null,
    _refBirthDate: extra._refBirthDate ?? null,
    _tags: extra._tags ?? [],
    // 与 atoms 一一对应的成员 id（推算不出时为 null），供推导图显示真实姓名
    _memberIds: extra.memberIds ?? [],
  }
}

function spouseLeafAtom(memberGender, sp, stepInfo) {
  if (stepInfo) {
    if (stepInfo.partner) {
      return memberGender === 'male' ? ExtAtom.F_PARTNER : ExtAtom.M_PARTNER
    }
    if (sp.isDivorced) {
      return memberGender === 'male' ? 'ex_step_w' : 'ex_step_h'
    }
    return memberGender === 'male' ? ExtAtom.STEP_W : ExtAtom.STEP_H
  }
  if (sp.isPartner) return ExtAtom.PARTNER
  if (sp.isDivorced) {
    return memberGender === 'male' ? ExtAtom.EX_W : ExtAtom.EX_H
  }
  return memberGender === 'male' ? CoreAtom.W : CoreAtom.H
}

function classifyStep(indexes, baseId, parentMember, spMember, isDirectParent, isGrandparent, viaChildId, paternalGrand) {
  if (isDirectParent) {
    return classifyStepParent(indexes, baseId, parentMember, spMember)
  }
  if (isGrandparent && viaChildId != null) {
    return classifyStepGrandparent(indexes, viaChildId, parentMember, spMember, paternalGrand)
  }
  return null
}

function stepLeafMeta(step) {
  if (!step) return null
  if (step.title.endsWith('的伴侣')) {
    return { partner: true, tags: step.tags }
  }
  return { partner: false, tags: step.tags }
}

function bloodBFS(startId, baseId, prefixAtoms, indexes, skipStartSpouses = false, downOnly = false) {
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
  const prefixUpCount = 0

  const queue = [{
    id: startId,
    atoms: [...prefixAtoms],
    spouseAtoms: [...prefixAtoms],
    // 与 atoms 并行的成员链：prefixAtoms 里那一段没有真实成员（外来配偶代际前缀）
    memberIds: [...prefixAtoms.map(() => null)],
    upCount: 0,
    downCount: 0,
    hasMaternalHop: false,
    nodeType: 'root',
  }]

  while (queue.length > 0) {
    const {
      id, atoms, spouseAtoms, spouseMemberIds, memberIds,
      upCount, downCount, hasMaternalHop, nodeType, viaChildId,
    } = queue.shift()
    const member = memberById.get(id)
    if (!member) continue

    // 引出当前节点的那条原子链的每一步成员 id（不含当前节点自身）
    const chainMemberIds = memberIds ?? []
    // 配偶叶沿用的那条链（与 spouseAtoms 对齐）
    const spouseChainIds = spouseMemberIds ?? chainMemberIds

    const skipSpouseLeaves = id === startId && skipStartSpouses
    if (!skipSpouseLeaves) {
      const isDirectParent = prefixAtoms.length === 0 && nodeType === 'up' && upCount === 1 && downCount === 0
      const isGrandparent = prefixAtoms.length === 0 && nodeType === 'up' && upCount === 2 && downCount === 0 && viaChildId != null
      const paternalGrand = atoms[0] === CoreAtom.F

      for (const sp of (spousesByMemberId.get(id) ?? [])) {
        const spId = sp.spouseId
        if (visited.has(spId)) continue
        if (baseSpouseIds.has(spId)) continue

        const spMember = memberById.get(spId)
        const stepRaw = spMember
          ? classifyStep(indexes, baseId, member, spMember, isDirectParent, isGrandparent, viaChildId, paternalGrand)
          : null
        const stepMeta = stepLeafMeta(stepRaw)

        // 非婚伴侣：直系父母/祖辈已有 classifyStep 特判，其余（旁系亲属的伴侣）
        // 落到下面的通用分支，原子取 `partner`（词库有「伴侣」），
        // 不再整体跳过，否则「张三的伴侣刘倩」这类在 pathMap 里根本没有条目。
        const leafAtom = spouseLeafAtom(member.gender, sp, stepMeta)
        if (!leafAtom) continue

        visited.add(spId)
        let pathAtoms
        let pathMemberIds
        if (stepMeta?.partner && isDirectParent) {
          pathAtoms = [leafAtom]
          pathMemberIds = [spId]
        } else if (stepMeta?.partner && isGrandparent) {
          pathAtoms = [...spouseAtoms, leafAtom]
          pathMemberIds = [...spouseChainIds, spId]
        } else {
          pathAtoms = [...spouseAtoms, leafAtom]
          // spouseAtoms 可能是 siblingPathFromParent 重写过的短链，按长度对齐截取
          pathMemberIds = [...spouseChainIds.slice(0, pathAtoms.length - 1), spId]
        }
        const anchorPath = result.get(id)
        const spRefBD = anchorPath?._refBirthDate === baseBD ? baseBD : null

        const pathType = sp.isPartner
          ? 'partner'
          : sp.isDivorced
            ? 'ex-in-law'
            : 'in-law'

        const anchorCode = anchorPath?.relationCode
        const inheritedMark = anchorCode ? parseCode(anchorCode).elderMark : null
        let spouseRelationCode = inheritedMark
          ? serializeCode(pathAtoms, inheritedMark)
          : serializeCode(pathAtoms)
        let spouseAlt = null
        if (anchorCode && (anchorPath?.altRelationCode || inheritedMark)) {
          const merged = appendSpouseAtom(
            anchorCode,
            anchorPath?.altRelationCode ?? null,
            leafAtom,
          )
          spouseRelationCode = merged.relationCode
          spouseAlt = merged.altRelationCode
        }
        result.set(spId, makePath(pathType, pathAtoms, upCount, {
          relationCode: spouseRelationCode,
          altRelationCode: spouseAlt,
          elderMark: inheritedMark,
          // 排行挂在同辈锚点（舅/姨/伯等）上；配偶须继承，否则多人同为「大舅妈」
          rank: anchorPath?.rank ?? null,
          _subjectBirthDate: member.birthDate ?? null,
          _refBirthDate: spRefBD,
          _tags: stepMeta?.tags ?? [],
          memberIds: pathMemberIds,
        }))
      }
    }

    if (nodeType === 'root' && !downOnly) {
      for (const sib of (siblingEdgesByMemberId.get(id) ?? [])) {
        const { siblingId, isElder } = sib
        if (visited.has(siblingId)) continue
        const sibMember = memberById.get(siblingId)
        if (!sibMember) continue
        visited.add(siblingId)

        const elder = isElder ?? Boolean(baseBD && sibMember.birthDate && sibMember.birthDate < baseBD)
        const sibAtoms = [...prefixAtoms, siblingAtom(sibMember.gender, elder)]
        result.set(siblingId, makePath('sibling', sibAtoms, 1, {
          _refBirthDate: baseBD,
          memberIds: [...prefixAtoms.map(() => null), siblingId],
        }))
        queue.push({
          id: siblingId,
          atoms: sibAtoms,
          spouseAtoms: sibAtoms,
          memberIds: [...prefixAtoms.map(() => null), siblingId],
          spouseMemberIds: [...prefixAtoms.map(() => null), siblingId],
          upCount: 1,
          downCount: 1,
          hasMaternalHop: false,
          nodeType: 'down',
        })
      }
    }

    if (nodeType !== 'down' && !downOnly) {
      const father = resolveUpFather(id, parentsByChildId)
      if (father && !visited.has(father.id)) {
        const newUp = upCount + 1
        if (newUp <= (hasMaternalHop ? ANCESTOR_DEPTH.mixed : ANCESTOR_DEPTH.paternal)) {
          visited.add(father.id)
          const newAtoms = [...atoms, father.atom]
          const newMemberIds = [...chainMemberIds, father.id]
          const pt = downCount === 0 ? (newUp === 1 ? 'parent' : 'ancestor') : 'peer-of-anchor'
          result.set(father.id, makePath(pt, newAtoms, newUp, { memberIds: newMemberIds }))
          queue.push({
            id: father.id,
            atoms: newAtoms,
            spouseAtoms: newAtoms,
            memberIds: newMemberIds,
            spouseMemberIds: newMemberIds,
            upCount: newUp,
            downCount,
            hasMaternalHop,
            nodeType: 'up',
            viaChildId: id,
          })
        }
      }

      const mother = resolveUpMother(id, parentsByChildId)
      if (mother && !visited.has(mother.id)) {
        const newUp = upCount + 1
        if (newUp <= ANCESTOR_DEPTH.mixed) {
          visited.add(mother.id)
          const newAtoms = [...atoms, mother.atom]
          const newMemberIds = [...chainMemberIds, mother.id]
          const pt = downCount === 0 ? (newUp === 1 ? 'parent' : 'ancestor') : 'peer-of-anchor'
          result.set(mother.id, makePath(pt, newAtoms, newUp, { memberIds: newMemberIds }))
          queue.push({
            id: mother.id,
            atoms: newAtoms,
            spouseAtoms: newAtoms,
            memberIds: newMemberIds,
            spouseMemberIds: newMemberIds,
            upCount: newUp,
            downCount,
            hasMaternalHop: true,
            nodeType: 'up',
            viaChildId: id,
          })
        }
      }
    }

    if (nodeType !== 'up' || upCount > prefixUpCount) {
      for (const child of (childrenByParentId.get(id) ?? [])) {
        const childId = child.memberId
        if (visited.has(childId)) continue
        visited.add(childId)

        const newDown = downCount + 1
        let pt
        if (upCount === prefixUpCount) {
          pt = newDown === 1 ? 'child' : 'descendant'
        } else if (upCount === prefixUpCount + 1 && downCount === 0) {
          pt = 'sibling'
        } else {
          pt = downCount === 0 ? 'peer-of-anchor' : 'descendant-of-anchor'
        }

        let pathExtra = {}
        let childAtoms
        let childMemberIds
        let childSpouseAtoms
        let queueAtoms

        if (pt === 'child' || pt === 'descendant') {
          const ca = childAtom(child.gender, child.isAdopted ?? false)
          childAtoms = [...atoms, ca]
          childMemberIds = [...chainMemberIds, childId]
          childSpouseAtoms = childAtoms
          queueAtoms = childAtoms
        } else if (pt === 'sibling') {
          const sib = siblingPathFromParent(
            child,
            baseBD,
            id,
            atoms,
            prefixAtoms,
            birthSortableSiblings,
            memberById,
          )
          childAtoms = sib.atoms
          // 有配偶前缀时 siblingPathFromParent 会把前缀拼回原子链，成员链同样补空位
          childMemberIds = sib.atoms.length > atoms.length
            ? [...chainMemberIds, childId]
            : [...chainMemberIds.slice(0, sib.atoms.length - 1), childId]
          childSpouseAtoms = sib.spouseAtoms
          pathExtra = {
            rank: sib.rank,
            altRelationCode: sib.altRelationCode,
            _refBirthDate: sib.refBD,
          }
          queueAtoms = [...atoms, childAtom(child.gender, child.isAdopted ?? false)]
        } else if (pt === 'peer-of-anchor' && downCount === 0) {
          const refParentId = findSiblingRefId(baseId, id, parentsByChildId)
          const refParent = refParentId ? memberById.get(refParentId) : null
          const refBD = refParent?.birthDate ?? null
          const parentAtoms = atoms.length ? atoms.slice(0, -1) : atoms
          const peer = parentPeerPath(
            child,
            parentAtoms,
            refBD,
            id,
            childrenByParentId,
            memberById,
            prefixAtoms.length > 0,
          )
          childAtoms = peer.atoms
          // peer.atoms = 祖辈链 + 同辈原子，祖辈链对应 chainMemberIds 的前缀
          childMemberIds = [
            ...chainMemberIds.slice(0, peer.atoms.length - 1),
            childId,
          ]
          childSpouseAtoms = peer.atoms
          pathExtra = {
            rank: peer.rank,
            altRelationCode: peer.altRelationCode,
            _refBirthDate: refBD,
          }
          queueAtoms = [...atoms, childAtom(child.gender, child.isAdopted ?? false)]
        } else {
          const anchorPath = result.get(id)
          const anchorAtoms = anchorPath?.atoms ?? atoms
          const anchorMemberIds = anchorPath?._memberIds ?? chainMemberIds
          const ca = childAtom(child.gender, child.isAdopted ?? false)
          const fullAtoms = [...anchorAtoms, ca]
          const diff = generationCounts(fullAtoms).up - generationCounts(fullAtoms).down
          if (diff >= 0) {
            const refBD = refBirthForCollateral(
              baseId,
              fullAtoms,
              parentsByChildId,
              memberById,
            )
            const cousin = peerGenerationChildPath(anchorAtoms, ca, child, refBD)
            childAtoms = cousin.atoms
            pathExtra = {
              elderMark: cousin.elderMark,
              altRelationCode: cousin.altRelationCode,
              _refBirthDate: refBD,
            }
          } else {
            childAtoms = fullAtoms
            pathExtra._refBirthDate = null
          }
          childMemberIds = [...anchorMemberIds, childId]
          childSpouseAtoms = childAtoms
          queueAtoms = [...atoms, ca]
        }

        result.set(childId, makePath(pt, childAtoms, upCount, {
          ...pathExtra,
          memberIds: childMemberIds,
        }))

        queue.push({
          id: childId,
          atoms: queueAtoms,
          spouseAtoms: childSpouseAtoms ?? queueAtoms,
          memberIds: [...chainMemberIds, childId],
          spouseMemberIds: childMemberIds ?? [...chainMemberIds, childId],
          upCount,
          downCount: newDown,
          hasMaternalHop,
          nodeType: 'down',
        })
      }
    }
  }

  return result
}

function siblingPathFromParent(child, baseBD, parentId, parentAtoms, prefixAtoms, birthSortableSiblings, memberById) {
  const gender = child.gender
  const targetBD = child.birthDate ?? null
  const isElder = targetBD && baseBD ? targetBD < baseBD : null
  const hasSpousePrefix = prefixAtoms.length === 1 && (prefixAtoms[0] === CoreAtom.H || prefixAtoms[0] === CoreAtom.W)

  const sorted = birthSortableSiblings.get(parentId) ?? []
  const allHaveBirth = sorted.length > 1 && sorted.every(sid => memberById.get(sid)?.birthDate)

  const withPrefix = (tail) => [...prefixAtoms, ...tail]

  if (!hasSpousePrefix && allHaveBirth && targetBD && baseBD && targetBD !== baseBD) {
    const rank = sorted.indexOf(child.memberId) + 1
    const atom = siblingAtom(gender, isElder)
    const sibOnly = [atom]
    return {
      atoms: sibOnly,
      spouseAtoms: sibOnly,
      rank,
      altRelationCode: null,
      refBD: baseBD,
    }
  }

  if (isElder !== null) {
    const tail = [siblingAtom(gender, isElder)]
    return {
      atoms: hasSpousePrefix ? withPrefix(tail) : tail,
      spouseAtoms: hasSpousePrefix ? withPrefix(tail) : tail,
      rank: null,
      altRelationCode: null,
      refBD: baseBD,
    }
  }

  const elderAtom = siblingAtom(gender, true)
  const youngerAtom = siblingAtom(gender, false)
  const elderPath = hasSpousePrefix ? withPrefix([elderAtom]) : [elderAtom]
  const youngerPath = hasSpousePrefix ? withPrefix([youngerAtom]) : [youngerAtom]
  return {
    atoms: elderPath,
    spouseAtoms: elderPath,
    rank: null,
    altRelationCode: serializeCode(youngerPath),
    refBD: baseBD,
  }
}

function parentPeerPath(child, parentAtoms, refBirthDate, grandparentId, childrenByParentId, memberById, hasSpousePrefix) {
  const gender = child.gender
  const targetBD = child.birthDate ?? null
  const isFemale = gender === 'female'
  const siblings = childrenByParentId.get(grandparentId) ?? []
  const sameSex = siblings.filter(c => c.gender === gender)
  const allHaveBirth = sameSex.length > 0 && sameSex.every(c => c.birthDate)
  const canRank = !hasSpousePrefix && parentAtoms.length <= 1

  if (!targetBD || !refBirthDate) {
    if (isFemale && targetBD && allHaveBirth && canRank) {
      const sorted = [...sameSex].sort((a, b) => (a.birthDate < b.birthDate ? -1 : 1))
      const rank = sorted.findIndex(c => c.memberId === child.memberId) + 1
      if (rank > 0) {
        const atoms = [...parentAtoms, CoreAtom.OS]
        return { atoms, rank, altRelationCode: null }
      }
    }
    const elderAtom = siblingAtom(gender, true)
    const youngerAtom = siblingAtom(gender, false)
    return {
      atoms: [...parentAtoms, elderAtom],
      altRelationCode: serializeCode([...parentAtoms, youngerAtom]),
      rank: null,
    }
  }

  const isElder = targetBD < refBirthDate

  if (canRank && allHaveBirth && sameSex.length > 1) {
    const subgroup = isElder
      ? [...sameSex].filter(c => c.birthDate < refBirthDate).sort((a, b) => (a.birthDate < b.birthDate ? -1 : 1))
      : [...sameSex].filter(c => c.birthDate > refBirthDate).sort((a, b) => (a.birthDate < b.birthDate ? -1 : 1))
    const rank = subgroup.findIndex(c => c.memberId === child.memberId) + 1
    if (rank > 0) {
      const atom = siblingAtom(gender, isElder)
      return { atoms: [...parentAtoms, atom], rank, altRelationCode: null }
    }
  }

  const atom = siblingAtom(gender, isElder)
  return { atoms: [...parentAtoms, atom], rank: null, altRelationCode: null }
}

function peerGenerationChildPath(anchorAtoms, childAtomToken, child, refBD) {
  const baseAtoms = [...anchorAtoms, childAtomToken]
  if (!child.birthDate || !refBD) {
    return {
      atoms: baseAtoms,
      elderMark: '&o',
      altRelationCode: serializeCode(baseAtoms, '&l'),
    }
  }
  const elderMark = child.birthDate < refBD ? '&o' : '&l'
  return { atoms: baseAtoms, elderMark, altRelationCode: null }
}

function findSiblingRefId(baseId, grandparentId, parentsByChildId) {
  const MAX_DEPTH = 12
  let current = new Set([baseId])
  for (let depth = 0; depth < MAX_DEPTH; depth++) {
    const next = new Set()
    for (const pid of current) {
      const p = parentsByChildId.get(pid)
      if (!p) continue
      for (const parentId of [p.father, p.mother, p.adoptiveFather, p.adoptiveMother]) {
        if (!parentId) continue
        if (parentId === grandparentId) return pid
        next.add(parentId)
      }
    }
    if (next.size === 0) break
    current = next
  }
  return null
}

function walkOwnChildren(baseId, indexes, result) {
  const { childrenByParentId } = indexes
  for (const child of (childrenByParentId.get(baseId) ?? [])) {
    const childId = child.memberId
    if (result.has(childId)) continue
    const ca = childAtom(child.gender, child.isAdopted ?? false)
    result.set(childId, makePath('child', [ca], 0, { memberIds: [childId] }))

    const descPaths = bloodBFS(childId, baseId, [ca], indexes, false, true)
    for (const [id, path] of descPaths) {
      if (!result.has(id)) result.set(id, path)
    }
  }
}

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
      const spouseAtom = spMember?.gender === 'male' ? CoreAtom.H : CoreAtom.W
      const stepAtom = child.gender === 'male' ? ExtAtom.STEP_S : ExtAtom.STEP_D
      result.set(childId, makePath('child', [spouseAtom, stepAtom], 0, {
        memberIds: [sp.spouseId, childId],
      }))
      break
    }
  }
}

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
    const atom = order < myOrder ? CoreAtom.OS : CoreAtom.LS
    result.set(sp.spouseId, makePath('co-spouse', [atom], 0, {
      _tags: [tag('同夫')],
      memberIds: [primarySpouseId, sp.spouseId],
    }))
  }
}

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

  result.set(baseId, makePath('self', [], 0, { relationshipText: '本人' }))

  const baseUnions = spousesByMemberId.get(baseId) ?? []
  const baseMarriageCount = baseUnions.filter(sp => !sp.isPartner).length
  for (const sp of baseUnions) {
    const spMember = memberById.get(sp.spouseId)
    if (!spMember) continue
    if (sp.isPartner) {
      result.set(sp.spouseId, makePath('partner', [ExtAtom.PARTNER], 0, { memberIds: [sp.spouseId] }))
      continue
    }
    let atoms
    if (sp.isDivorced) {
      atoms = [spMember.gender === 'male' ? ExtAtom.EX_H : ExtAtom.EX_W]
    } else {
      atoms = [spMember.gender === 'male' ? CoreAtom.H : CoreAtom.W]
    }
    const unionRel = indexes.unionByPair.get(pairKey(baseId, sp.spouseId))
    const orderText = baseMarriageCount > 1 ? marriageOrdinalText(unionOrderOf(unionRel ?? {}, baseId)) : ''
    result.set(sp.spouseId, makePath('spouse', atoms, 0, {
      _tags: orderText ? [tag(orderText)] : [],
      memberIds: [sp.spouseId],
    }))
  }

  const baseMemberObj = memberById.get(baseId)
  const isMainLine = baseMemberObj?.isSpouseMember === true
    ? false
    : (childMemberIds.has(baseId) || childrenByParentId.has(baseId) || siblingEdgesByMemberId.has(baseId))

  if (isMainLine) {
    const paths = bloodBFS(baseId, baseId, [], indexes)
    for (const [id, path] of paths) {
      if (!result.has(id)) result.set(id, path)
    }
    addStepChildren(baseId, indexes, result)
  } else {
    const activeSpouseIds = activeSpousesByMemberId.get(baseId) ?? []

    if (activeSpouseIds.length > 0) {
      const ownByAttrs = [...indexes.parentLinksByChild].filter(([, links]) =>
        links.some(l => l.hasOther && l.otherParentId === baseId))
      if (ownByAttrs.length > 0) walkOwnChildren(baseId, indexes, result)
      for (const spouseId of activeSpouseIds) {
        const spouseMember = memberById.get(spouseId)
        const prefixAtom = spouseMember?.gender === 'male' ? CoreAtom.H : CoreAtom.W
        const prefixAtoms = [prefixAtom]
        const paths = bloodBFS(spouseId, baseId, prefixAtoms, indexes, true)
        for (const [id, path] of paths) {
          const a = path.atoms
          const isDirectChild =
            a.length === 2 &&
            a[0] === prefixAtom &&
            (a[1] === CoreAtom.S || a[1] === CoreAtom.D || a[1] === ExtAtom.ADOPT_S || a[1] === ExtAtom.ADOPT_D)
          if (isDirectChild) {
            const link = parentLinkOf(indexes, id, spouseId)
            if (link?.hasOther && link.otherParentId !== baseId) {
              const gender = memberById.get(id)?.gender
              const stepAtom = gender === 'male' ? ExtAtom.STEP_S : ExtAtom.STEP_D
              path.atoms = [prefixAtom, stepAtom]
              path.relationCode = serializeCode(path.atoms)
              path.relationshipText = codeToPathText(path.relationCode)
              path._memberIds = [spouseId, id]
            }
          }
        }
        for (const [id, path] of paths) {
          if (!result.has(id)) result.set(id, path)
        }
        addCoSpouses(baseId, spouseId, indexes, result)
      }
    } else {
      walkOwnChildren(baseId, indexes, result)
    }
  }

  return result
}