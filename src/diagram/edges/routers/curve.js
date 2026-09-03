import { LayoutMode } from "../../../config/layoutModes";

function routeVerticalBezier(source, target) {
  const x1 = source.x + source.mainCX;
  const y1 = source.y + source.h;
  const x2 = target.x + target.mainCX;
  const y2 = target.y;
  const my = (y1 + y2) / 2;
  return `M${x1},${y1} C${x1},${my} ${x2},${my} ${x2},${y2}`;
}

function routeHorizontalBezier(source, target) {
  const x1 = source.x + source.w;
  const y1 = source.y + (source.mainCY ?? source.h / 2);
  const x2 = target.x;
  const y2 = target.y + (target.mainCY ?? target.h / 2);
  const mx = (x1 + x2) / 2;
  return `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
}

export function routeCurve(source, target, layoutMode) {
  if (layoutMode === LayoutMode.HORIZONTAL) {
    return routeHorizontalBezier(source, target);
  }
  return routeVerticalBezier(source, target);
}
