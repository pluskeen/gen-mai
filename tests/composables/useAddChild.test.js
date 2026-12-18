import { ElMessageBox } from "element-plus";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, ref } from "vue";
import { Gender, RelationType } from "../../src/config/relationTypes.js";
import {
  Affil,
  affilAdoptedWith,
  affilBornWith,
  NEW_PARENT,
  UNKNOWN_PARENT,
  useAddChild,
} from "../../src/composables/useAddChild.js";
import { useTreeListStore } from "../../src/stores/treeListStore.js";
import { useTreeStore } from "../../src/stores/treeStore.js";
import { installLocalStorageMock } from "../helpers/localStorageMock.js";

const msg = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
vi.mock("element-plus", () => ({
  ElMessage: msg,
  ElMessageBox: { confirm: vi.fn().mockResolvedValue("confirm") },
}));

installLocalStorageMock();

const M = (id, name, gender, extra = {}) => ({
  id,
  name,
  gender,
  birthDate: "1980-01-01",
  ...extra,
});
const ext = (id, name, gender) => M(id, name, gender, { isSpouseMember: true });
const R = (id, memberId, relatedId, relationType, attrs = {}) => ({ id, memberId, relatedId, relationType, attrs });
const union = (id, a, b, type, oa, ob = 1) =>
  R(id, a, b, type, { orderBy: { [a]: oa, [b]: ob } });

function setup({
  policy = "plural",
  members = [],
  relationships = [],
  anchorId,
  getPreset = () => null,
  locked = false,
}) {
  setActivePinia(createPinia());
  const list = useTreeListStore();
  const id = list.createTree("测试", { marriagePolicy: policy });
  list.switchTree(id);
  const store = useTreeStore();
  store.members = members;
  store.relationships = relationships;
  const visible = ref(false);
  const dialog = useAddChild({
    getAnchorMember: () => store.memberMap.get(anchorId),
    getVisible: () => visible.value,
    close: () => {
      visible.value = false;
    },
    getPresetOtherParent: getPreset,
    getLockedOtherParent: () => locked,
  });
  // 打开弹框以触发 resetForm（与真实 UI 一致）
  visible.value = true;
  const fill = (patch) => Object.assign(dialog.form, { name: "新人", birthDate: "2000-01-01" }, patch);
  const edgesOf = (pred) => store.relationships.filter(pred);
  return { store, dialog, fill, edgesOf, visible };
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

describe("useAddChild：家庭面板预选另一方", () => {
  const twoWives = () => ({
    members: [M("f", "张父", "male"), ext("w1", "王氏", "female"), ext("w2", "李氏", "female")],
    relationships: [union("u1", "f", "w1", "divorced", 1), union("u2", "f", "w2", "spouse", 2)],
    anchorId: "f",
  });

  it("预选的另一方覆盖默认值，多段婚姻下也不再需要手动选", async () => {
    const { store, dialog, fill, edgesOf } = setup({ ...twoWives(), getPreset: () => "w2", locked: true });
    await nextTick();
    expect(dialog.form.affiliation).toBe(affilBornWith("w2"));
    expect(dialog.isLocked.value).toBe(true);
    expect(dialog.affiliationOptions.value.some((o) => o.label.includes("李氏"))).toBe(true);
    fill({ gender: Gender.MALE });
    await dialog.handleSubmit();
    const child = store.members.find((m) => m.name === "新人");
    expect(edgesOf((r) => r.relatedId === child.id)[0].attrs.otherParentId).toBe("w2");
  });

  it("预选「不详」时写入 otherParentId: null", async () => {
    const { store, dialog, fill, edgesOf } = setup({
      ...twoWives(),
      getPreset: () => UNKNOWN_PARENT,
      locked: true,
    });
    await nextTick();
    fill({});
    await dialog.handleSubmit();
    const child = store.members.find((m) => m.name === "新人");
    expect(edgesOf((r) => r.relatedId === child.id)[0].attrs).toEqual({ otherParentId: null });
  });

  it("锁定时可改为与预选方领养", async () => {
    const { store, dialog, fill, edgesOf } = setup({ ...twoWives(), getPreset: () => "w1", locked: true });
    await nextTick();
    fill({ affiliation: affilAdoptedWith("w1") });
    await dialog.handleSubmit();
    const child = store.members.find((m) => m.name === "新人");
    const edge = edgesOf((r) => r.relatedId === child.id)[0];
    expect(edge.relationType).toBe(RelationType.ADOPTED_CHILD);
    expect(edge.attrs.otherParentId).toBe("w1");
  });

  it("没有预选时：多段婚姻下必须手动选", async () => {
    const { dialog } = setup({ ...twoWives() });
    await nextTick();
    expect(dialog.form.affiliation).toBeNull();
    expect(dialog.needSelectOtherParent.value).toBe(true);
  });

  it("锁定模式下即使未选手动另一方也能提交（使用预选值）", async () => {
    const { store, dialog, fill } = setup({ ...twoWives(), getPreset: () => "w1", locked: true });
    await nextTick();
    fill({ name: "一婚子" });
    await dialog.handleSubmit();
    expect(store.members.some((m) => m.name === "一婚子")).toBe(true);
    expect(ElMessageBox.confirm).toHaveBeenCalled();
  });
});

describe("useAddChild：基础写入", () => {
  it("只有一位配偶：另一方自动选中为所生", async () => {
    const { store, dialog, fill, edgesOf } = setup({
      members: [M("f", "张父", "male"), ext("w1", "王氏", "female")],
      relationships: [union("u1", "f", "w1", "spouse", 1)],
      anchorId: "f",
    });
    await nextTick();
    expect(dialog.form.affiliation).toBe(affilBornWith("w1"));
    fill({ gender: Gender.MALE });
    await dialog.handleSubmit();
    const child = store.members.find((m) => m.name === "新人");
    expect(edgesOf((r) => r.relatedId === child.id)[0].attrs.otherParentId).toBe("w1");
  });

  it("新建另一方并所生：先建外来配偶与婚姻", async () => {
    const { store, dialog, fill, edgesOf } = setup({
      members: [M("f", "张父", "male")],
      relationships: [],
      anchorId: "f",
    });
    await nextTick();
    fill({ affiliation: Affil.BORN_NEW, newParentName: " 田氏 " });
    await dialog.handleSubmit();
    const child = store.members.find((m) => m.name === "新人");
    const other = store.members.find((m) => m.name === "田氏");
    expect(other.isSpouseMember).toBe(true);
    expect(edgesOf((r) => r.relatedId === child.id)[0].attrs.otherParentId).toBe(other.id);
  });
});
