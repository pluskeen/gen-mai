import { defineStore } from "pinia";
import { ref, watch } from "vue";
import { DEFAULT_LAYOUT_MODE } from "../config/layoutModes";
import { isValidLayoutMode } from "../diagram";

export const useLayoutStore = defineStore(
  "layout",
  () => {
    const layoutMode = ref(DEFAULT_LAYOUT_MODE);

    /** 切换布局模式；传入非法或当前不可用的值时回退为默认布局 */
    function setLayoutMode(mode) {
      layoutMode.value = isValidLayoutMode(mode) ? mode : DEFAULT_LAYOUT_MODE;
    }

    // 兜底：例如旧版本持久化了已废弃的布局值，启动时自动修正为默认布局
    watch(
      layoutMode,
      (mode) => {
        if (!isValidLayoutMode(mode)) {
          layoutMode.value = DEFAULT_LAYOUT_MODE;
        }
      },
      { immediate: true },
    );

    return {
      layoutMode,
      setLayoutMode,
    };
  },
  { persist: true },
);
