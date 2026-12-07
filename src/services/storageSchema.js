/**
 * 本地存储 schema 版本。
 * 升级时在此追加迁移；启动时由 main.js 调用 ensureStorageSchema()（须在 Pinia 水合前）。
 */

export const STORAGE_SCHEMA_KEY = "gm_storage_schema_version";
/** 当前 schema 版本号 */
export const STORAGE_SCHEMA_VERSION = 3;

/** 族谱数据相关的 key 前缀：族谱内容 / 历史快照 / 云端同步基准时间戳 */
const TREE_DATA_PREFIXES = ["zu_pu_tree_", "zu_pu_history_", "zu_pu_cloud_ts_"];
/** 族谱列表（treeListStore 持久化）及更早版本遗留的 key */
const OBSOLETE_KEYS = [
  "tree-list",
  "family",
  "layout",
  "edge",
  "viewScheme_migrated_from_layout_edge",
  "gm_pending_view_scheme",
];

/** v3：关系改为与性别无关的单一存法（child / adopted_child / sibling），旧族谱数据不再兼容，直接清空 */
function migrateToV3() {
  const keys = [];
  for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
  for (const key of keys) {
    if (TREE_DATA_PREFIXES.some((p) => key?.startsWith(p))) localStorage.removeItem(key);
  }
  OBSOLETE_KEYS.forEach((key) => localStorage.removeItem(key));
}

/**
 * 将本地存储迁移到最新 schema。可重复调用，已是最新则立即返回。
 */
export function ensureStorageSchema() {
  if (typeof localStorage === "undefined") return;
  const current = Number(localStorage.getItem(STORAGE_SCHEMA_KEY) || "0");
  if (current >= STORAGE_SCHEMA_VERSION) return;

  if (current < 3) migrateToV3();

  localStorage.setItem(STORAGE_SCHEMA_KEY, String(STORAGE_SCHEMA_VERSION));
}
