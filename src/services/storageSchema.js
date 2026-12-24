/**
 * 本地存储 schema 版本。
 * 升级时在此追加迁移；启动时由 main.js 调用 ensureStorageSchema()（须在 Pinia 水合前）。
 * 不保留旧数据兼容：语义不兼容时直接清空或改写。
 */

export const STORAGE_SCHEMA_KEY = "gm_storage_schema_version";
/** 当前 schema 版本号 */
export const STORAGE_SCHEMA_VERSION = 7;

/**
 * 每棵树各自的 localStorage 键前缀（键 = 前缀 + treeId）。
 * 删除族谱 / 清理孤儿数据都以这份清单为唯一来源，避免两处漏项。
 */
export const TREE_DATA_PREFIXES = [
  "zu_pu_tree_",
  "zu_pu_history_",
  "zu_pu_cloud_ts_",
  "zu_pu_cloud_hash_",
  "zu_pu_cloud_dirty_",
  "zu_pu_submitted_base_",
  "zu_pu_rejected_seen_",
  "zu_pu_accepted_subs_",
  "zu_pu_rejected_subs_",
];
/** 族谱列表（treeListStore 持久化）及更早版本遗留的 key */
const OBSOLETE_KEYS = [
  "tree-list",
  "family",
  "layout",
  "edge",
  "viewScheme_migrated_from_layout_edge",
  "gm_pending_view_scheme",
];

function listLocalStorageKeys() {
  const keys = [];
  for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
  return keys.filter(Boolean);
}

/** v3：关系改为与性别无关的单一存法，旧族谱数据直接清空 */
function migrateToV3() {
  for (const key of listLocalStorageKeys()) {
    if (TREE_DATA_PREFIXES.some((p) => key.startsWith(p))) localStorage.removeItem(key);
  }
  OBSOLETE_KEYS.forEach((key) => localStorage.removeItem(key));
}

/**
 * v4：操作历史改为「操作前」快照；去掉成员回收站。
 * 旧历史语义错误，直接清空；树数据里的 recycleBin 字段剔除。
 */
function migrateToV4() {
  for (const key of listLocalStorageKeys()) {
    if (key.startsWith("zu_pu_history_")) {
      localStorage.removeItem(key);
      continue;
    }
    if (!key.startsWith("zu_pu_tree_")) continue;
    try {
      const data = JSON.parse(localStorage.getItem(key) ?? "null");
      if (!data || typeof data !== "object" || !("recycleBin" in data)) continue;
      delete data.recycleBin;
      localStorage.setItem(key, JSON.stringify(data));
    } catch {
      localStorage.removeItem(key);
    }
  }
}

/**
 * v5：称谓改自研别名；去掉 kinshipMode，写入 titleAliases。
 * 旧 mode 不迁移；历史快照含旧字段，直接清空。
 */
function migrateToV5() {
  for (const key of listLocalStorageKeys()) {
    if (key.startsWith("zu_pu_history_")) {
      localStorage.removeItem(key);
      continue;
    }
    if (!key.startsWith("zu_pu_tree_")) continue;
    try {
      const data = JSON.parse(localStorage.getItem(key) ?? "null");
      if (!data || typeof data !== "object") continue;
      delete data.kinshipMode;
      if (!data.titleAliases || typeof data.titleAliases !== "object" || Array.isArray(data.titleAliases)) {
        data.titleAliases = {};
      }
      localStorage.setItem(key, JSON.stringify(data));
    } catch {
      localStorage.removeItem(key);
    }
  }
}

/**
 * v6：族谱增加 ownerUserId（归属账号）。
 *
 * 老数据没有归属信息，无法判断某棵树究竟属于哪个账号：
 * 直接判成「草稿」最安全——登录时会集中询问一次「加入当前账号还是从本机删除」，
 * 而不是静默当成当前账号的去推送（那会把别的账号的树推成自己的，或撞 42501）。
 * Pinia 的 persist 以 'tree-list' 为 key，改写其中的 trees。
 */
function migrateToV6() {
  const raw = localStorage.getItem("tree-list");
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed?.trees)) return;
    for (const t of parsed.trees) {
      if (!("ownerUserId" in t)) t.ownerUserId = null;
    }
    localStorage.setItem("tree-list", JSON.stringify(parsed));
  } catch {
    localStorage.removeItem("tree-list");
  }
}

/**
 * v7：变更包状态收成两态（pending / accepted）。
 *
 * 旧模型里 accepted 只表示「内容写进了某台设备」，还要靠时间推导判断
 * 是否已上云；现在「接受」只写本机、同步才结案，不存在这种中间态。
 *
 * 正常升级路径下这里是空操作：`zu_pu_accepted_subs_*` 这个键与 v7 一起引入，
 * schema 还标 6 的设备不会有它。保留这段清扫是为了兜住
 * 「跑过 v7 开发版、schema 戳没更新」的设备——那种残留会被读成
 * 「已合并待同步」，逼着用户去同步一批本来不存在的决定。
 */
function migrateToV7() {
  for (const key of listLocalStorageKeys()) {
    if (key.startsWith("zu_pu_accepted_subs_")) localStorage.removeItem(key);
  }
}
/**
 * 清掉已经不在族谱列表里的本机数据键。
 *
 * 退出登录会按列表删树，但进行中的云端查询回来后仍可能把
 * `zu_pu_cloud_hash_*` 等键写回去。按「还留在列表里的树」扫一遍，
 * 草稿留下，其余孤儿键去掉。
 *
 * @param {Iterable<string>} keepTreeIds 仍应保留本机数据的族谱 id
 */
export function clearOrphanTreeLocalData(keepTreeIds = []) {
  if (typeof localStorage === "undefined") return;
  const keep = new Set(keepTreeIds);
  for (const key of listLocalStorageKeys()) {
    const prefix = TREE_DATA_PREFIXES.find((p) => key.startsWith(p));
    if (!prefix) continue;
    if (!keep.has(key.slice(prefix.length))) localStorage.removeItem(key);
  }
}

/**
 * 清除某棵族谱的本机数据（族谱内容 / 历史 / 云端基准 / 已提交基线 / 审合痕迹）。
 * 键清单取自 TREE_DATA_PREFIXES，保证与「清理孤儿数据」口径一致。
 * @param {string} treeId
 */
export function clearTreeStorage(treeId) {
  if (typeof localStorage === "undefined" || !treeId) return;
  for (const prefix of TREE_DATA_PREFIXES) localStorage.removeItem(prefix + treeId);
}

/**
 * 将本地存储迁移到最新 schema。可重复调用，已是最新则立即返回。
 */
export function ensureStorageSchema() {
  if (typeof localStorage === "undefined") return;
  const current = Number(localStorage.getItem(STORAGE_SCHEMA_KEY) || "0");
  if (current >= STORAGE_SCHEMA_VERSION) return;

  if (current < 3) migrateToV3();
  if (current < 4) migrateToV4();
  if (current < 5) migrateToV5();
  if (current < 6) migrateToV6();
  if (current < 7) migrateToV7();

  localStorage.setItem(STORAGE_SCHEMA_KEY, String(STORAGE_SCHEMA_VERSION));
}
