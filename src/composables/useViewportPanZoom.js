import { computed, onBeforeUnmount, reactive, ref } from "vue";

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 4;

/** 族谱画布的视口平移/缩放状态与操作，从 FamilyTree.vue 抽出以便独立理解与复用 */
export function useViewportPanZoom() {
  const containerRef = ref(null);
  const viewportRef = ref(null);
  const currentZoom = ref(1);
  const pan = reactive({ x: 0, y: 0 });
  const isPanning = ref(false);
  const panMoved = ref(false);
  let panStart = { mx: 0, my: 0, px: 0, py: 0 };
  let pinchStart = null; // { dist, zoom, cx, cy }

  function snapToDevicePixel(n) {
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    return Math.round(n * dpr) / dpr;
  }

  // pan 在屏幕坐标系中平移；zoom 由独立层处理，保证放大时按目标分辨率重新渲染
  // 平移对齐设备像素，避免亚像素位移把整棵树栅格成发糊的贴图
  const panStyle = computed(() => ({
    transform: `translate(${snapToDevicePixel(pan.x)}px, ${snapToDevicePixel(pan.y)}px)`,
  }));
  const zoomStyle = computed(() => ({ zoom: currentZoom.value }));

  function clampZoom(z) {
    return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
  }

  function zoomAt(clientX, clientY, nextZoom) {
    if (!containerRef.value) return;
    const next = clampZoom(nextZoom);
    const rect = containerRef.value.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    pan.x = mx - (mx - pan.x) * (next / currentZoom.value);
    pan.y = my - (my - pan.y) * (next / currentZoom.value);
    currentZoom.value = Math.round(next * 100) / 100;
  }

  function onWheel(e) {
    const delta = e.deltaY < 0 ? 1.1 : 1 / 1.1;
    zoomAt(e.clientX, e.clientY, currentZoom.value * delta);
  }

  // ── 平移合帧 ──
  // mousemove / touchmove 密度远高于刷新率，逐条写 pan 会让整棵树一帧内重绘多次。
  // 这里只记最新坐标，每个动画帧最多落一次 pan；结束前同步补齐，避免松手差最后几个像素。
  let panRaf = null;
  let pendingPan = null;

  function setPanning(on) {
    isPanning.value = on;
    // 拖动期间给 body 挂标记：面板毛玻璃降级、卡片让出命中盒，全在 CSS 里处理
    if (typeof document !== "undefined") {
      document.body.classList.toggle("gm-panning", on);
    }
  }

  function flushPan() {
    if (pendingPan == null) return;
    const { mx, my } = pendingPan;
    pendingPan = null;
    const dx = mx - panStart.mx;
    const dy = my - panStart.my;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) panMoved.value = true;
    pan.x = panStart.px + dx;
    pan.y = panStart.py + dy;
  }

  function schedulePan(mx, my) {
    pendingPan = { mx, my };
    if (panRaf != null) return;
    panRaf = requestAnimationFrame(() => {
      panRaf = null;
      flushPan();
    });
  }

  function cancelScheduledPan() {
    if (panRaf != null) {
      cancelAnimationFrame(panRaf);
      panRaf = null;
    }
    pendingPan = null;
  }

  function onPanStart(e) {
    if (e.button !== 0) return;
    setPanning(true);
    panMoved.value = false;
    cancelScheduledPan();
    panStart = { mx: e.clientX, my: e.clientY, px: pan.x, py: pan.y };
  }
  function onPanMove(e) {
    if (!isPanning.value) return;
    schedulePan(e.clientX, e.clientY);
  }
  function onPanEnd() {
    if (!isPanning.value && pendingPan == null) return;
    // 松手前把最后一帧落下，避免收尾拖拽的位移被吃掉
    if (panRaf != null) {
      cancelAnimationFrame(panRaf);
      panRaf = null;
    }
    flushPan();
    setPanning(false);
    pinchStart = null;
  }

  function touchDistance(touches) {
    const a = touches[0];
    const b = touches[1];
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  }

  function onTouchStart(e) {
    if (e.touches.length === 1) {
      const t = e.touches[0];
      setPanning(true);
      panMoved.value = false;
      pinchStart = null;
      cancelScheduledPan();
      panStart = { mx: t.clientX, my: t.clientY, px: pan.x, py: pan.y };
      return;
    }
    if (e.touches.length === 2) {
      setPanning(false);
      const dist = touchDistance(e.touches);
      const cx = (e.touches[0].clientX + e.touches[1].clientX) / 2;
      const cy = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      pinchStart = { dist, zoom: currentZoom.value, cx, cy };
    }
  }

  function onTouchMove(e) {
    if (pinchStart && e.touches.length === 2) {
      e.preventDefault();
      const dist = touchDistance(e.touches);
      if (dist < 1) return;
      const cx = (e.touches[0].clientX + e.touches[1].clientX) / 2;
      const cy = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      zoomAt(cx, cy, pinchStart.zoom * (dist / pinchStart.dist));
      panMoved.value = true;
      return;
    }
    if (!isPanning.value || e.touches.length !== 1) return;
    e.preventDefault();
    const t = e.touches[0];
    schedulePan(t.clientX, t.clientY);
  }

  function onTouchEnd(e) {
    if (e.touches.length === 0) {
      onPanEnd();
      return;
    }
    if (e.touches.length === 1) {
      // 双指变单指：继续平移
      const t = e.touches[0];
      setPanning(true);
      pinchStart = null;
      cancelScheduledPan();
      panStart = { mx: t.clientX, my: t.clientY, px: pan.x, py: pan.y };
    }
  }

  // 非 passive 才能在 touchmove 里 preventDefault，避免页面滚动抢事件
  function bindTouchListeners() {
    const el = containerRef.value;
    if (!el) return;
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd, { passive: true });
    el.addEventListener("touchcancel", onTouchEnd, { passive: true });
  }

  function unbindTouchListeners() {
    const el = containerRef.value;
    if (!el) return;
    el.removeEventListener("touchstart", onTouchStart);
    el.removeEventListener("touchmove", onTouchMove);
    el.removeEventListener("touchend", onTouchEnd);
    el.removeEventListener("touchcancel", onTouchEnd);
  }

  onBeforeUnmount(() => {
    unbindTouchListeners();
    cancelScheduledPan();
    // 组件被卸载时不能把拖动标记留在 body 上，否则面板会一直是降级样式
    if (typeof document !== "undefined") {
      document.body.classList.remove("gm-panning");
    }
  });

  function zoomIn() {
    currentZoom.value = Math.min(MAX_ZOOM, Math.round(currentZoom.value * 1.1 * 100) / 100);
  }
  function zoomOut() {
    currentZoom.value = Math.max(MIN_ZOOM, Math.round((currentZoom.value / 1.1) * 100) / 100);
  }
  function resetView() {
    currentZoom.value = 1;
    pan.x = 0;
    pan.y = 0;
  }
  function fitView(canvas) {
    if (!containerRef.value || !canvas?.w) return;
    const { clientWidth: cw, clientHeight: ch } = containerRef.value;
    const scaleX = cw / (canvas.w + 160);
    const scaleY = ch / (canvas.h + 160);
    const scale = Math.min(scaleX, scaleY, 1);
    currentZoom.value = Math.round(scale * 100) / 100;
    pan.x = (cw - canvas.w * scale) / 2;
    pan.y = (ch - canvas.h * scale) / 2;
  }

  function focusMember(memberId, layoutUnits, canvas, cardMetrics, preferredUnitId = null) {
    if (!containerRef.value || memberId == null) return;
    const { cardW, cardH, padX, padY, spouseGap, landscape } = cardMetrics;

    let targetCard = null;
    const units = preferredUnitId
      ? [
          ...layoutUnits.filter((u) => u.id === preferredUnitId),
          ...layoutUnits.filter((u) => u.id !== preferredUnitId),
        ]
      : layoutUnits;
    for (const unit of units) {
      const card = unit.cards.find((c) => c.id === memberId);
      if (card) {
        // 竖卡：配偶横向并排；横卡：配偶纵向叠放
        targetCard = landscape
          ? {
              x: unit.x + padX + cardW / 2,
              y: unit.y + padY + card.cardIndex * (cardH + spouseGap) + cardH / 2,
            }
          : {
              x: unit.x + padX + card.cardIndex * (cardW + spouseGap) + cardW / 2,
              y: unit.y + padY + cardH / 2,
            };
        break;
      }
    }
    if (!targetCard) return;

    const { clientWidth: cw, clientHeight: ch } = containerRef.value;
    const zoom = currentZoom.value;
    pan.x = cw / 2 - targetCard.x * zoom;
    pan.y = ch / 2 - targetCard.y * zoom;
  }

  return {
    containerRef,
    viewportRef,
    currentZoom,
    panStyle,
    zoomStyle,
    isPanning,
    panMoved,
    onWheel,
    onPanStart,
    onPanMove,
    onPanEnd,
    bindTouchListeners,
    zoomIn,
    zoomOut,
    resetView,
    fitView,
    focusMember,
  };
}
