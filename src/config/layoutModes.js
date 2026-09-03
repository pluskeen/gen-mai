export const LayoutMode = Object.freeze({
  VERTICAL: "vertical",
  HORIZONTAL: "horizontal",
});

export const DEFAULT_LAYOUT_MODE = LayoutMode.VERTICAL;

export const LAYOUT_MODE_OPTIONS = Object.freeze([
  { value: LayoutMode.VERTICAL, label: "纵向", requiresCurrentMember: false },
  { value: LayoutMode.HORIZONTAL, label: "横向", requiresCurrentMember: false },
]);
