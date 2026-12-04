/**
 * 族谱图布局入口：按 layoutMode 解析并生成节点坐标。
 * 线条路由见 ./edges；样式方案见 config/viewSchemes。
 */
import {
  DEFAULT_LAYOUT_MODE,
  LAYOUT_MODE_OPTIONS,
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

export function buildFamilyLayout({ mode = DEFAULT_LAYOUT_MODE, ...payload }) {
  const direction = resolveLayoutMode(mode, {
    currentMemberId: payload.currentMemberId,
  });
  return buildFamilyTreeLayout({ ...payload, direction });
}
