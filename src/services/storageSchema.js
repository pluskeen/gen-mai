/**
 * 本地存储 schema 版本。
 * 升级时在此追加迁移；启动时由 main.js 调用 ensureStorageSchema()。
 */
import { findSchemeByLayoutEdge } from "../config/viewSchemes";

export const STORAGE_SCHEMA_KEY = "gm_storage_schema_version";
/** 当前 schema 版本号 */
export const STORAGE_SCHEMA_VERSION = 2;

const PENDING_VIEW_SCHEME_KEY = "gm_pending_view_scheme";
const LEGACY_LAYOUT_KEY = "layout";
const LEGACY_EDGE_KEY = "edge";
const LEGACY_VIEW_SCHEME_FLAG = "viewScheme_migrated_from_layout_edge";

/**
 * 取出并清除「待应用的视图方案 id」（由 v2 迁移写入）。
 * @returns {string|null}
 */
export function takePendingViewSchemeId() {
  if (typeof localStorage === "undefined") return null;
  const id = localStorage.getItem(PENDING_VIEW_SCHEME_KEY);
  if (id) localStorage.removeItem(PENDING_VIEW_SCHEME_KEY);
  return id;
}

/** v1→v2：layout/edge persist 合并进 viewScheme，并清掉独立迁移旗标 */
function migrateToV2() {
  try {
    const layoutRaw = localStorage.getItem(LEGACY_LAYOUT_KEY);
    const edgeRaw = localStorage.getItem(LEGACY_EDGE_KEY);
    const layoutMode = layoutRaw ? JSON.parse(layoutRaw)?.layoutMode : null;
    const edgeStyle = edgeRaw ? JSON.parse(edgeRaw)?.edgeStyle : null;
    if (layoutMode || edgeStyle) {
      const matched = findSchemeByLayoutEdge(layoutMode, edgeStyle);
      if (matched?.id) {
        localStorage.setItem(PENDING_VIEW_SCHEME_KEY, matched.id);
      }
    }
  } catch {
    /* ignore */
  }
  localStorage.removeItem(LEGACY_LAYOUT_KEY);
  localStorage.removeItem(LEGACY_EDGE_KEY);
  localStorage.removeItem(LEGACY_VIEW_SCHEME_FLAG);
}

/**
 * 将本地存储迁移到最新 schema。可重复调用，已是最新则立即返回。
 */
export function ensureStorageSchema() {
  if (typeof localStorage === "undefined") return;
  const current = Number(localStorage.getItem(STORAGE_SCHEMA_KEY) || "0");
  if (current >= STORAGE_SCHEMA_VERSION) return;

  if (current < 2) migrateToV2();

  localStorage.setItem(STORAGE_SCHEMA_KEY, String(STORAGE_SCHEMA_VERSION));
}
