import { defineStore } from "pinia";
import { computed, ref, watch } from "vue";
import {
  DEFAULT_VIEW_SCHEME_ID,
  findSchemeByLayoutEdge,
  getViewScheme,
  isValidViewSchemeId,
} from "../config/viewSchemes";
import { useEdgeStore } from "./edgeStore";
import { useLayoutStore } from "./layoutStore";

export const useViewSchemeStore = defineStore(
  "viewScheme",
  () => {
    const schemeId = ref(DEFAULT_VIEW_SCHEME_ID);
    const layoutStore = useLayoutStore();
    const edgeStore = useEdgeStore();
    let didMigrate = false;

    const currentScheme = computed(() => getViewScheme(schemeId.value));

    function syncLayoutEdge(scheme) {
      layoutStore.setLayoutMode(scheme.layoutMode);
      edgeStore.setEdgeStyle(scheme.edgeStyle);
    }

    function setSchemeId(id) {
      const scheme = getViewScheme(isValidViewSchemeId(id) ? id : DEFAULT_VIEW_SCHEME_ID);
      schemeId.value = scheme.id;
      syncLayoutEdge(scheme);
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

    // 升级兼容：尚无具名方案记录时，用已持久化的 layout+edge 粗匹配一次
    watch(
      schemeId,
      (id) => {
        if (didMigrate) return;
        didMigrate = true;
        if (id !== DEFAULT_VIEW_SCHEME_ID) {
          syncLayoutEdge(getViewScheme(id));
          return;
        }
        const matched = findSchemeByLayoutEdge(layoutStore.layoutMode, edgeStore.edgeStyle);
        if (matched) {
          schemeId.value = matched.id;
          syncLayoutEdge(matched);
        } else {
          syncLayoutEdge(getViewScheme(DEFAULT_VIEW_SCHEME_ID));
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
