// Generic Reingold-Tilford style contour-compaction for a forest of trees.
// Nodes are opaque ids; the only geometry concept is "main size" along a
// single spread axis. No family-tree semantics live here.

function mergeContour(existing, incoming, shift) {
  if (!existing) return incoming.map(([l, r]) => [l + shift, r + shift]);
  const len = Math.max(existing.length, incoming.length);
  const merged = new Array(len);
  for (let d = 0; d < len; d++) {
    const a = existing[d];
    const b = incoming[d] ? [incoming[d][0] + shift, incoming[d][1] + shift] : null;
    if (a && b) merged[d] = [Math.min(a[0], b[0]), Math.max(a[1], b[1])];
    else merged[d] = a || b;
  }
  return merged;
}

export function computeCompactPositions({ roots, childrenOf, getMainSize, siblingGap }) {
  const localPos = new Map();
  const parentOffset = new Map();

  function layout(idx) {
    const children = childrenOf.get(idx) ?? [];
    if (!children.length) {
      localPos.set(idx, 0);
      return [[0, getMainSize(idx)]];
    }

    let merged = null;
    let firstOffset = 0;
    let lastOffset = 0;
    let lastMain = 0;

    children.forEach((c, i) => {
      const childContour = layout(c);
      let shift = 0;
      if (merged) {
        const limit = Math.min(childContour.length, merged.length);
        for (let d = 0; d < limit; d++) {
          shift = Math.max(shift, merged[d][1] + siblingGap - childContour[d][0]);
        }
      }
      parentOffset.set(c, shift);
      if (i === 0) firstOffset = shift;
      lastOffset = shift;
      lastMain = getMainSize(c);
      merged = mergeContour(merged, childContour, shift);
    });

    let selfLocal = (firstOffset + lastOffset + lastMain) / 2 - getMainSize(idx) / 2;
    if (selfLocal < 0) {
      const delta = -selfLocal;
      children.forEach((c) => parentOffset.set(c, parentOffset.get(c) + delta));
      merged = merged.map(([l, r]) => [l + delta, r + delta]);
      selfLocal = 0;
    }

    localPos.set(idx, selfLocal);
    return [[selfLocal, selfLocal + getMainSize(idx)], ...merged];
  }

  function finalize(idx, originAbs, positions) {
    positions.set(idx, originAbs + localPos.get(idx));
    for (const c of childrenOf.get(idx) ?? []) {
      finalize(c, originAbs + parentOffset.get(c), positions);
    }
  }

  const positions = new Map();
  let cursor = 0;
  for (const r of roots) {
    const contour = layout(r);
    finalize(r, cursor, positions);
    const spanRight = Math.max(...contour.map(([, right]) => right));
    cursor += spanRight + siblingGap;
  }

  return positions;
}
