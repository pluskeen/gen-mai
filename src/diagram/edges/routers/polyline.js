import { LayoutMode } from "../../../config/layoutModes";

function routeVerticalPolyline(source, target) {
  const x1 = source.x + source.mainCX;
  const y1 = source.y + source.h;
  const x2 = target.x + target.mainCX;
  const y2 = target.y;
  const my = (y1 + y2) / 2;
  return `M${x1},${y1} L${x1},${my} L${x2},${my} L${x2},${y2}`;
}

function routeHorizontalPolyline(source, target) {
  const x1 = source.x + source.w;
  const y1 = source.y + (source.mainCY ?? source.h / 2);
  const x2 = target.x;
  const y2 = target.y + (target.mainCY ?? target.h / 2);
  const mx = (x1 + x2) / 2;
  return `M${x1},${y1} L${mx},${y1} L${mx},${y2} L${x2},${y2}`;
}

export function routePolyline(source, target, layoutMode) {
  if (layoutMode === LayoutMode.HORIZONTAL) {
    return routeHorizontalPolyline(source, target);
  }
  return routeVerticalPolyline(source, target);
}
