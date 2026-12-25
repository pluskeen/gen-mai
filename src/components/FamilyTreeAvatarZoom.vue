<template>
  <!-- 头像放大预览：轻量自实现，不引入额外依赖。
       点击遮罩 / 关闭按钮 / Esc 关闭；滚轮可再缩放，双击复位。 -->
  <Teleport to="body">
    <Transition name="ft-zoom-fade">
      <div
        v-if="src"
        class="ft-zoom"
        role="dialog"
        aria-modal="true"
        :aria-label="name ? `${name} 的头像` : '头像预览'"
        @click.self="close"
        @wheel.prevent="onWheel"
        @dblclick="resetScale"
      >
        <button type="button" class="ft-zoom-close" aria-label="关闭预览" @click.stop="close">
          ×
        </button>
        <figure class="ft-zoom-frame">
          <img
            :src="src"
            :alt="name || '头像'"
            class="ft-zoom-img"
            :style="{ transform: `scale(${scale})` }"
            draggable="false"
            @dragstart.prevent
          />
          <figcaption v-if="name" class="ft-zoom-name">{{ name }}</figcaption>
        </figure>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup>
import { onBeforeUnmount, ref, watch } from "vue";

const props = defineProps({
  /** 要预览的头像地址；空字符串 / null 表示关闭 */
  src: { type: String, default: "" },
  name: { type: String, default: "" },
});

const emit = defineEmits(["close"]);

const MIN_SCALE = 1;
const MAX_SCALE = 4;

const scale = ref(1);

function close() {
  emit("close");
}

function resetScale() {
  scale.value = 1;
}

function onWheel(e) {
  const next = scale.value * (e.deltaY < 0 ? 1.12 : 1 / 1.12);
  scale.value = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(next * 100) / 100));
}

function onKeydown(e) {
  if (e.key === "Escape") close();
}

// 打开时挂 Esc；关闭时还原缩放，下次打开是初始倍率
watch(
  () => props.src,
  (src) => {
    scale.value = 1;
    if (src) document.addEventListener("keydown", onKeydown);
    else document.removeEventListener("keydown", onKeydown);
  },
);

onBeforeUnmount(() => document.removeEventListener("keydown", onKeydown));
</script>

<style scoped>
.ft-zoom {
  position: fixed;
  inset: 0;
  z-index: 3000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(28, 26, 22, 0.62);
  cursor: zoom-out;
  /* 遮罩只做纯色，不叠 backdrop-filter：模糊整棵画布在这种全屏层上很贵 */
}

.ft-zoom-frame {
  margin: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  cursor: default;
  max-width: 86vw;
  max-height: 86vh;
}

.ft-zoom-img {
  max-width: min(72vw, 520px);
  max-height: min(72vh, 520px);
  border-radius: 12px;
  background: var(--gm-paper, #f3eee4);
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.42);
  transition: transform 0.16s ease-out;
  /* 放大后允许等比缩，不裁切 */
  object-fit: contain;
  user-select: none;
  -webkit-user-drag: none;
}

.ft-zoom-name {
  color: rgba(255, 255, 255, 0.9);
  font-size: 13px;
  letter-spacing: 0.08em;
}

.ft-zoom-close {
  position: absolute;
  top: 18px;
  right: 20px;
  width: 34px;
  height: 34px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid rgba(255, 255, 255, 0.28);
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.28);
  color: #fff;
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
}

.ft-zoom-close:hover {
  background: rgba(0, 0, 0, 0.45);
}

.ft-zoom-fade-enter-active,
.ft-zoom-fade-leave-active {
  transition: opacity 0.14s ease-out;
}

.ft-zoom-fade-enter-from,
.ft-zoom-fade-leave-to {
  opacity: 0;
}
</style>
