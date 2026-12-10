/**
 * 族谱图布局入口：按 layoutMode 解析并生成节点坐标。
 * 线条路由见 ./edges；样式方案见 config/viewSchemes。
 */
import {
  DEFAULT_LAYOUT_MODE,
  LAYOUT_MODE_OPTIONS,
  LayoutMode,
} from "../config/layoutModes";
import { reconcileExpandedParentIds } from "./layouts/branchFold";
import {
  buildDefaultExpandedParentIds,
  buildFamilyTreeLayout,
} from "./layouts/familyTreeLayout";

export { buildDefaultExpandedParentIds, reconcileExpandedParentIds };

const LAYOUT_MODE_MAP = Object.freeze(
  Object.fromEntries(LAYOUT_MODE_OPTIONS.map((item) => [item.value, item])),
);

export function isValidLayoutMode(mode) {
  return Boolean(LAYOUT_MODE_MAP[mode]);
}

export function isLayoutModeAvailable(mode) {
  return isValidLayoutMode(mode);
}

export function resolveLayoutMode(mode) {
  if (isLayoutModeAvailable(mode)) return mode;
  return DEFAULT_LAYOUT_MODE;
}

/** edge 路由：横向走 horizontal，其余按纵向 */
export function layoutDirectionOf(mode) {
  return mode === LayoutMode.HORIZONTAL ? LayoutMode.HORIZONTAL : LayoutMode.VERTICAL;
}

export function buildFamilyLayout({
  mode = DEFAULT_LAYOUT_MODE,
  expandedParentIds = null,
  ...payload
}) {
  const resolved = resolveLayoutMode(mode);
  const direction = layoutDirectionOf(resolved);

  return buildFamilyTreeLayout({
    ...payload,
    direction,
    expandedParentIds,
  });
}
