/** 首次加载时的旧数据迁移：早期版本用 localStorage key 'family' 直接存单个族谱， */
/** 现在改为 treeListStore 管理多族谱；仅当本地还没有任何族谱记录时才触发。 */
export function migrateLegacyFamilyData(treeStore, treeListStore) {
  if (treeListStore.trees.length !== 0) return false;

  const id = treeListStore.createTree("默认家谱");
  const oldRaw = localStorage.getItem("family");
  let migrated = false;
  if (oldRaw) {
    try {
      const old = JSON.parse(oldRaw);
      treeStore.members.splice(0, treeStore.members.length, ...(old.members ?? []));
      treeStore.relationships.splice(0, treeStore.relationships.length, ...(old.relationships ?? []));
      treeStore.kinshipMode = old.kinshipMode ?? "default";
      treeStore.saveTree(id);
      localStorage.removeItem("family");
      migrated = true;
    } catch {
      /* 迁移失败忽略 */
    }
  }
  treeListStore.switchTree(id);
  return migrated;
}
