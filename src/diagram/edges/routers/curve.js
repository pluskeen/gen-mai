import { LayoutMode } from "../../../config/layoutModes";

/** 优先用夫妻组中心锚点，兼容旧数据仅有 mainCX */
function anchorX(unit) {
  return unit.coupleCX ?? unit.mainCX ?? unit.w / 2;
}

function anchorY(unit) {
  return unit.coupleCY ?? unit.mainCY ?? unit.h / 2;
}

/** 末端略伸入子单元，让终点圆点下移贴边更稳 */
const END_INSET = 5;

function routeVerticalBezier(source, target) {
  const x1 = source.x + anchorX(source);
  const y1 = source.y + source.h;
  const x2 = target.x + anchorX(target);
  const y2 = target.y + END_INSET;
  const my = (y1 + y2) / 2;
  return `M${x1},${y1} C${x1},${my} ${x2},${my} ${x2},${y2}`;
}

function routeHorizontalBezier(source, target) {
  const x1 = source.x + source.w;
  const y1 = source.y + anchorY(source);
  const x2 = target.x + END_INSET;
  const y2 = target.y + anchorY(target);
  const mx = (x1 + x2) / 2;
  return `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
}

export function routeCurve(source, target, layoutMode) {
  if (layoutMode === LayoutMode.HORIZONTAL) {
    return routeHorizontalBezier(source, target);
  }
  return routeVerticalBezier(source, target);
}
