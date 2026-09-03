/**
 * 锚点发现模块
 * 从基准人出发，构建直系祖先链（供年龄收窄使用）。
 */

/** 找指定成员的父亲 id（生父优先，无则取养父）。 */
function getFatherId(baseId, parentsByChildId) {
  const p = parentsByChildId.get(baseId);
  return p?.father ?? p?.adoptiveFather ?? null;
}

/** 找指定成员的母亲 id（生母优先，无则取养母）。 */
function getMotherId(baseId, parentsByChildId) {
  const p = parentsByChildId.get(baseId);
  return p?.mother ?? p?.adoptiveMother ?? null;
}

/** 父亲的父亲。 */
function getGrandfatherId(baseId, parentsByChildId) {
  const fatherId = getFatherId(baseId, parentsByChildId);
  if (!fatherId) return null;
  return getFatherId(fatherId, parentsByChildId);
}

/** 父亲的母亲。 */
function getGrandmotherId(baseId, parentsByChildId) {
  const fatherId = getFatherId(baseId, parentsByChildId);
  if (!fatherId) return null;
  return getMotherId(fatherId, parentsByChildId);
}

/** 母亲的父亲。 */
function getMaternalGrandfatherId(baseId, parentsByChildId) {
  const motherId = getMotherId(baseId, parentsByChildId);
  if (!motherId) return null;
  return getFatherId(motherId, parentsByChildId);
}

/** 母亲的母亲。 */
function getMaternalGrandmotherId(baseId, parentsByChildId) {
  const motherId = getMotherId(baseId, parentsByChildId);
  if (!motherId) return null;
  return getMotherId(motherId, parentsByChildId);
}

/**
 * 建立基准人的直系祖先链。
 * ancestorChain[0] = 基准人本人
 * ancestorChain[1] = 父亲
 * ancestorChain[2] = 爷爷
 * ancestorChain[3] = 曾祖父
 * ...
 * 遇到找不到父亲时停止。
 *
 * @param {string|number} baseId
 * @param {Map} parentsByChildId
 * @param {Map} memberById
 * @returns {Array<{id, birthDate}>}
 */
export function buildAncestorChain(baseId, parentsByChildId, memberById) {
  const chain = [];
  let currentId = baseId;

  while (currentId != null) {
    const member = memberById.get(currentId);
    if (!member) break;
    chain.push({
      id: currentId,
      name: member.name ?? null,
      birthDate: member.birthDate ?? null,
    });
    const nextId = getFatherId(currentId, parentsByChildId);
    if (!nextId || nextId === currentId) break;
    currentId = nextId;
  }

  return chain;
}

// 导出工具函数供 pathFinder 使用
export {
  getFatherId,
  getGrandfatherId,
  getGrandmotherId,
  getMaternalGrandfatherId,
  getMaternalGrandmotherId,
  getMotherId
};

