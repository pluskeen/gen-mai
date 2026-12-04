export const EdgeStyle = Object.freeze({
  AUTO: "auto",
  CURVE: "curve",
  POLYLINE: "polyline",
  ELBOW: "elbow",
});

export const DEFAULT_EDGE_STYLE = EdgeStyle.AUTO;

export const EDGE_STYLE_OPTIONS = Object.freeze([
  { value: EdgeStyle.CURVE, label: "曲线" },
  { value: EdgeStyle.POLYLINE, label: "折线" },
  { value: EdgeStyle.ELBOW, label: "族谱" },
]);
