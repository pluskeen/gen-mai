export function getTitle(resultMap, targetId) {
  return resultMap.get(targetId)?.finalResult ?? null;
}

export const m = (id, name, gender, birthDate = null) => ({
  id,
  name,
  gender,
  birthDate,
});

export const rel = (id, memberId, relatedId, relationType, attrs) => ({
  id,
  memberId,
  relatedId,
  relationType,
  ...(attrs ? { attrs } : {}),
});
