import { defineStore } from "pinia";
import { computed, ref, watch } from "vue";
import {
  DEFAULT_VIEW_SCHEME_ID,
  getViewScheme,
  isValidViewSchemeId,
} from "../config/viewSchemes";
import { takePendingViewSchemeId } from "../services/storageSchema";

/**
 * 视图样式方案（布局 + 线条 + 疏密 + 着色 + chrome）。
 * 唯一真相源；不再双写 layout/edge store。
 */
export const useViewSchemeStore = defineStore(
  "viewScheme",
  () => {
    const pending = takePendingViewSchemeId();
    const schemeId = ref(
      pending && isValidViewSchemeId(pending) ? pending : DEFAULT_VIEW_SCHEME_ID,
    );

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
