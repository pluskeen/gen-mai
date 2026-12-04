import { defineStore } from "pinia";
import { computed, ref, watch } from "vue";
import {
  DEFAULT_VIEW_SCHEME_ID,
  findSchemeByLayoutEdge,
  getViewScheme,
  isValidViewSchemeId,
} from "../config/viewSchemes";

const LEGACY_LAYOUT_KEY = "layout";
const LEGACY_EDGE_KEY = "edge";
const MIGRATED_FLAG = "viewScheme_migrated_from_layout_edge";

/** 从旧 layout/edge persist 粗匹配方案 id；失败则返回 null */
function migrateSchemeIdFromLegacyStores() {
  if (typeof localStorage === "undefined") return null;
  if (localStorage.getItem(MIGRATED_FLAG)) return null;

  try {
    const layoutRaw = localStorage.getItem(LEGACY_LAYOUT_KEY);
    const edgeRaw = localStorage.getItem(LEGACY_EDGE_KEY);
    const layoutMode = layoutRaw ? JSON.parse(layoutRaw)?.layoutMode : null;
    const edgeStyle = edgeRaw ? JSON.parse(edgeRaw)?.edgeStyle : null;
    const matched =
      layoutMode || edgeStyle
        ? findSchemeByLayoutEdge(layoutMode, edgeStyle)
        : null;

    localStorage.removeItem(LEGACY_LAYOUT_KEY);
    localStorage.removeItem(LEGACY_EDGE_KEY);
    localStorage.setItem(MIGRATED_FLAG, "1");
    return matched?.id ?? null;
  } catch {
    localStorage.setItem(MIGRATED_FLAG, "1");
    return null;
  }
}

export const useViewSchemeStore = defineStore(
  "viewScheme",
  () => {
    const migratedId = migrateSchemeIdFromLegacyStores();
    const schemeId = ref(migratedId || DEFAULT_VIEW_SCHEME_ID);

    const currentScheme = computed(() => getViewScheme(schemeId.value));

    function setSchemeId(id) {
      schemeId.value = getViewScheme(
        isValidViewSchemeId(id) ? id : DEFAULT_VIEW_SCHEME_ID,
      ).id;
    }

    function applyScheme(scheme) {
      if (!scheme?.id) return;
      setSchemeId(scheme.id);
    }

    watch(
      schemeId,
      (id) => {
        if (!isValidViewSchemeId(id)) {
          schemeId.value = DEFAULT_VIEW_SCHEME_ID;
        }
      },
      { immediate: true },
    );

    return {
      schemeId,
      currentScheme,
      setSchemeId,
      applyScheme,
    };
  },
  { persist: true },
);
