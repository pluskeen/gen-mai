import { LayoutMode } from "../../../config/layoutModes";

/** 优先用夫妻组中心锚点，兼容旧数据仅有 mainCX */
export function anchorX(unit) {
  return unit.coupleCX ?? unit.mainCX ?? unit.w / 2;
}

export function anchorY(unit) {
  return unit.coupleCY ?? unit.mainCY ?? unit.h / 2;
}

/** 末端略伸入子单元，让终点圆点下移贴边更稳 */
const END_INSET = 5;
/** 肘线转角圆角半径 */
const CORNER_R = 8;

/**
 * 纵向族谱肘线：父底 → 总线 → 横移 → 落入子顶；转角二次圆角。
 * @param {number} [busY] 同父多子共用的总线 Y；缺省取父子中点
 */
export function routeVerticalElbow(source, target, busY) {
  const x1 = source.x + anchorX(source);
  const y1 = source.y + source.h;
  const x2 = target.x + anchorX(target);
  const y2 = target.y + END_INSET;
  const midY = busY ?? (y1 + y2) / 2;

  const dx = Math.abs(x2 - x1);
  if (dx < 1) {
    return `M${x1},${y1} L${x2},${y2}`;
  }

  const r = Math.min(CORNER_R, Math.abs(midY - y1) / 2, Math.abs(y2 - midY) / 2, dx / 2);
  const sx = x2 > x1 ? 1 : -1;

  // 下 → 圆角 → 横 → 圆角 → 下
  return [
    `M${x1},${y1}`,
    `L${x1},${midY - r}`,
    `Q${x1},${midY} ${x1 + sx * r},${midY}`,
    `L${x2 - sx * r},${midY}`,
    `Q${x2},${midY} ${x2},${midY + r}`,
    `L${x2},${y2}`,
  ].join(" ");
}

/**
 * 横向族谱肘线：父右 → 总线 → 纵移 → 落入子左。
 * @param {number} [busX] 同父多子共用的总线 X
 */
export function routeHorizontalElbow(source, target, busX) {
  const x1 = source.x + source.w;
  const y1 = source.y + anchorY(source);
  const x2 = target.x + END_INSET;
  const y2 = target.y + anchorY(target);
  const midX = busX ?? (x1 + x2) / 2;

  const dy = Math.abs(y2 - y1);
  if (dy < 1) {
    return `M${x1},${y1} L${x2},${y2}`;
  }

  const r = Math.min(CORNER_R, Math.abs(midX - x1) / 2, Math.abs(x2 - midX) / 2, dy / 2);
  const sy = y2 > y1 ? 1 : -1;

  return [
    `M${x1},${y1}`,
    `L${midX - r},${y1}`,
    `Q${midX},${y1} ${midX},${y1 + sy * r}`,
    `L${midX},${y2 - sy * r}`,
    `Q${midX},${y2} ${midX + r},${y2}`,
    `L${x2},${y2}`,
  ].join(" ");
}

export function routeElbow(source, target, layoutMode, busCoord) {
  if (layoutMode === LayoutMode.HORIZONTAL) {
    return routeHorizontalElbow(source, target, busCoord);
  }
  return routeVerticalElbow(source, target, busCoord);
}

/**
 * 按父单元计算同组子女共用的总线坐标（纵向为 Y，横向为 X）。
 * 取父出边与所有子入边之间的中点，保证兄弟姐妹横梁对齐。
 */
export function computeBusCoord(source, targets, layoutMode) {
  if (!targets?.length) return null;

  if (layoutMode === LayoutMode.HORIZONTAL) {
    const x1 = source.x + source.w;
    let minIn = Infinity;
    for (const t of targets) {
      minIn = Math.min(minIn, t.x + END_INSET);
    }
    return (x1 + minIn) / 2;
  }

  const y1 = source.y + source.h;
  let minIn = Infinity;
  for (const t of targets) {
    minIn = Math.min(minIn, t.y + END_INSET);
  }
  return (y1 + minIn) / 2;
}
