/** 亲子边上行：区分亲生 / 领养原子。 */

/**
 * @returns {{ id: string|number, atom: 'f'|'adopt_f' } | null}
 */
export function resolveUpFather(childId, parentsByChildId) {
  const p = parentsByChildId.get(childId)
  if (!p) return null
  if (p.father != null) return { id: p.father, atom: 'f' }
  if (p.adoptiveFather != null) return { id: p.adoptiveFather, atom: 'adopt_f' }
  return null
}

/**
 * @returns {{ id: string|number, atom: 'm'|'adopt_m' } | null}
 */
export function resolveUpMother(childId, parentsByChildId) {
  const p = parentsByChildId.get(childId)
  if (!p) return null
  if (p.mother != null) return { id: p.mother, atom: 'm' }
  if (p.adoptiveMother != null) return { id: p.adoptiveMother, atom: 'adopt_m' }
  return null
}
