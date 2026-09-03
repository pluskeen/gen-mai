import { defineStore } from "pinia";
import { ref, watch } from "vue";
import { DEFAULT_EDGE_STYLE, EdgeStyle } from "../config/edgeStyles";

/** 校验是否为合法的连线样式取值 */
function isValidEdgeStyle(style) {
  return Object.values(EdgeStyle).includes(style);
}

export const useEdgeStore = defineStore(
  "edge",
  () => {
    const edgeStyle = ref(DEFAULT_EDGE_STYLE);

    /** 切换连线样式；传入非法值时回退为默认样式 */
    function setEdgeStyle(style) {
      edgeStyle.value = isValidEdgeStyle(style) ? style : DEFAULT_EDGE_STYLE;
    }

    // 兜底：例如旧版本持久化了已废弃的样式值，启动时自动修正为默认样式
    watch(
      edgeStyle,
      (style) => {
        if (!isValidEdgeStyle(style)) {
          edgeStyle.value = DEFAULT_EDGE_STYLE;
        }
      },
      { immediate: true },
    );

    return {
      edgeStyle,
      setEdgeStyle,
    };
  },
  { persist: true },
);
