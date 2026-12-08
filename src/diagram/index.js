/**
 * 族谱图布局入口：按 layoutMode 解析并生成节点坐标。
 * 线条路由见 ./edges；样式方案见 config/viewSchemes。
 */
import {
  DEFAULT_LAYOUT_MODE,
  LAYOUT_MODE_OPTIONS,
  LayoutMode,
} from "../config/layoutModes";
import { buildFamilyTreeLayout } from "./layouts/familyTreeLayout";

const LAYOUT_MODE_MAP = Object.freeze(
  Object.fromEntries(LAYOUT_MODE_OPTIONS.map((item) => [item.value, item])),
);

export function isValidLayoutMode(mode) {
  return Boolean(LAYOUT_MODE_MAP[mode]);
}

export function isLayoutModeAvailable(mode, context = {}) {
  const cfg = LAYOUT_MODE_MAP[mode];
  if (!cfg) return false;
  if (cfg.requiresCurrentMember && !context.currentMemberId) return false;
  return true;
}

export function resolveLayoutMode(mode, context = {}) {
  if (isLayoutModeAvailable(mode, context)) return mode;
  return DEFAULT_LAYOUT_MODE;
}

/** ego 几何按纵向处理；edge 路由同样走 vertical */
export function layoutDirectionOf(mode) {
  return mode === LayoutMode.HORIZONTAL ? LayoutMode.HORIZONTAL : LayoutMode.VERTICAL;
}

export function buildFamilyLayout({
  mode = DEFAULT_LAYOUT_MODE,
  focusMode = null,
  branchMode = "full",
  expandedParentIds = null,
  ...payload
}) {
  const resolved = resolveLayoutMode(mode, {
    currentMemberId: payload.currentMemberId,
  });
  const direction = layoutDirectionOf(resolved);
  const effectiveFocus =
    resolved === LayoutMode.EGO || focusMode === "ego" ? "ego" : null;

  return buildFamilyTreeLayout({
    ...payload,
    direction,
    focusMode: effectiveFocus,
    branchMode,
    expandedParentIds,
  });
}
