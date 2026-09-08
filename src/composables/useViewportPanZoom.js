import { computed, reactive, ref } from "vue";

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

  // pan 在屏幕坐标系中平移；zoom 由独立层处理，保证放大时按目标分辨率重新渲染
  const panStyle = computed(() => ({
    transform: `translate(${pan.x}px, ${pan.y}px)`,
  }));
  const zoomStyle = computed(() => ({ zoom: currentZoom.value }));

  function onWheel(e) {
    const delta = e.deltaY < 0 ? 1.1 : 1 / 1.1;
    const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, currentZoom.value * delta));
    const rect = containerRef.value.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    pan.x = mx - (mx - pan.x) * (next / currentZoom.value);
    pan.y = my - (my - pan.y) * (next / currentZoom.value);
    currentZoom.value = Math.round(next * 100) / 100;
  }
  function onPanStart(e) {
    if (e.button !== 0) return;
    isPanning.value = true;
    panMoved.value = false;
    panStart = { mx: e.clientX, my: e.clientY, px: pan.x, py: pan.y };
  }
  function onPanMove(e) {
    if (!isPanning.value) return;
    const dx = e.clientX - panStart.mx;
    const dy = e.clientY - panStart.my;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) panMoved.value = true;
    pan.x = panStart.px + dx;
    pan.y = panStart.py + dy;
  }
  function onPanEnd() {
    isPanning.value = false;
  }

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

  function focusMember(memberId, layoutUnits, canvas, cardMetrics) {
    if (!containerRef.value || memberId == null) return;
    const { cardW, cardH, padX, padY, spouseGap } = cardMetrics;

    let targetCard = null;
    for (const unit of layoutUnits) {
      const card = unit.cards.find((c) => c.id === memberId);
      if (card) {
        targetCard = {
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
    pan,
    panStyle,
    zoomStyle,
    isPanning,
    panMoved,
    onWheel,
    onPanStart,
    onPanMove,
    onPanEnd,
    zoomIn,
    zoomOut,
    resetView,
    fitView,
    focusMember,
  };
}
