import { LayoutMode } from "../../../config/layoutModes";

function anchorX(unit) {
  return unit.coupleCX ?? unit.mainCX ?? unit.w / 2;
}

function anchorY(unit) {
  return unit.coupleCY ?? unit.mainCY ?? unit.h / 2;
}

const END_INSET = 5;

function routeVerticalPolyline(source, target) {
  const x1 = source.x + anchorX(source);
  const y1 = source.y + source.h;
  const x2 = target.x + anchorX(target);
  const y2 = target.y + END_INSET;
  const my = (y1 + y2) / 2;
  return `M${x1},${y1} L${x1},${my} L${x2},${my} L${x2},${y2}`;
}

function routeHorizontalPolyline(source, target) {
  const x1 = source.x + source.w;
  const y1 = source.y + anchorY(source);
  const x2 = target.x + END_INSET;
  const y2 = target.y + anchorY(target);
  const mx = (x1 + x2) / 2;
  return `M${x1},${y1} L${mx},${y1} L${mx},${y2} L${x2},${y2}`;
}

export function routePolyline(source, target, layoutMode) {
  if (layoutMode === LayoutMode.HORIZONTAL) {
    return routeHorizontalPolyline(source, target);
  }
  return routeVerticalPolyline(source, target);
}
