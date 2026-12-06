import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Gender, RelationType } from "../../src/config/relationTypes.js";
import { NEW_PARENT, UNKNOWN_PARENT, useQuickAddDialog } from "../../src/composables/useQuickAddDialog.js";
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
const union = (id, a, b, type, kind, oa, ob = 1) =>
  R(id, a, b, type, { ...(kind ? { kind } : {}), orderBy: { [a]: oa, [b]: ob } });

/** 建好族谱与对话框 composable；返回常用句柄 */
function setup({ policy = "plural", members = [], relationships = [], anchorId, mode = "child" }) {
  setActivePinia(createPinia());
  const list = useTreeListStore();
  const id = list.createTree("测试", { marriagePolicy: policy });
  list.switchTree(id);
  const store = useTreeStore();
  store.members = members;
  store.relationships = relationships;
  const anchor = () => store.memberMap.get(anchorId);
  const dialog = useQuickAddDialog({
    getAnchorMember: anchor,
    getInitialMode: () => mode,
    getVisible: () => false,
    close: () => {},
  });
  dialog.switchMode(mode);
  const fill = (patch) => Object.assign(dialog.form, { name: "新人", birthDate: "2000-01-01" }, patch);
  const edgesOf = (pred) => store.relationships.filter(pred);
  return { store, dialog, fill, edgesOf };
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

describe("快速添加子女", () => {
  const base = [M("f", "张父", "male"), ext("w1", "王氏", "female"), ext("w2", "李氏", "female"), M("mo", "族内母", "female")];

  it("只有一位配偶：另一方自动选中，写入 otherParentId（不再写 biologicalChildIds）", async () => {
    const { store, dialog, fill, edgesOf } = setup({
      members: base.slice(0, 2),
      relationships: [union("u1", "f", "w1", "spouse", "principal", 1)],
      anchorId: "f",
    });
    expect(dialog.needSelectOtherParent.value).toBe(false);
    expect(dialog.form.otherParentId).toBe("w1");
    fill({ childType: RelationType.SON });
    await dialog.handleSubmit();

    const child = store.members.find((m) => m.name === "新人");
    const edge = edgesOf((r) => r.relatedId === child.id)[0];
    expect(edge.memberId).toBe("f");
    expect(edge.attrs.otherParentId).toBe("w1");
    expect(store.memberMap.get("w1").biologicalChildIds ?? []).not.toContain(child.id);
  });

  it("多位配偶：未选另一方时拒绝提交，不产生任何成员", async () => {
    const { store, dialog, fill } = setup({
      members: base,
      relationships: [
        union("u1", "f", "w1", "spouse", "principal", 1),
        union("u2", "f", "w2", "spouse", "concubine", 2),
      ],
      anchorId: "f",
    });
    expect(dialog.needSelectOtherParent.value).toBe(true);
    expect(dialog.form.otherParentId).toBeNull();
    fill({});
    const before = store.members.length;
    await dialog.handleSubmit();
    expect(store.members).toHaveLength(before);
    expect(msg.warning).toHaveBeenCalled();
  });

  it("选「不详」：otherParentId 记为 null，不登记任何外来配偶", async () => {
    const { store, dialog, fill, edgesOf } = setup({
      members: base,
      relationships: [
        union("u1", "f", "w1", "spouse", "principal", 1),
        union("u2", "f", "w2", "spouse", "concubine", 2),
      ],
      anchorId: "f",
    });
    fill({ otherParentId: UNKNOWN_PARENT });
    await dialog.handleSubmit();
    const child = store.members.find((m) => m.name === "新人");
    const edges = edgesOf((r) => r.relatedId === child.id);
    expect(edges).toHaveLength(1);
    expect(edges[0].attrs).toEqual({ otherParentId: null });
    expect(store.memberMap.get("w1").biologicalChildIds ?? []).toEqual([]);
    expect(store.memberMap.get("w2").biologicalChildIds ?? []).toEqual([]);
  });

  it("另一方为族内成员：双方各有一条亲子边且互相指向", async () => {
    const { store, dialog, fill, edgesOf } = setup({
      members: [M("f", "张父", "male"), M("mo", "族内母", "female")],
      relationships: [union("u1", "f", "mo", "spouse", "principal", 1)],
      anchorId: "f",
    });
    fill({ childType: RelationType.DAUGHTER });
    await dialog.handleSubmit();
    const child = store.members.find((m) => m.name === "新人");
    const edges = edgesOf((r) => r.relatedId === child.id);
    expect(edges.map((r) => [r.memberId, r.attrs.otherParentId]).sort()).toEqual([
      ["f", "mo"],
      ["mo", "f"],
    ]);
  });

  it("养子：另一方的镜像边也是养子类型", async () => {
    const { store, dialog, fill, edgesOf } = setup({
      members: [M("f", "张父", "male"), M("mo", "族内母", "female")],
      relationships: [union("u1", "f", "mo", "spouse", "principal", 1)],
      anchorId: "f",
    });
    fill({ childType: RelationType.ADOPTED_SON });
    await dialog.handleSubmit();
    const child = store.members.find((m) => m.name === "新人");
    expect(edgesOf((r) => r.relatedId === child.id).map((r) => r.relationType)).toEqual([
      RelationType.ADOPTED_SON,
      RelationType.ADOPTED_DAUGHTER,
    ]);
  });

  it("外来配偶作为锚点：边挂在其配偶名下并用 otherParentId 指回自己", async () => {
    const { store, dialog, fill, edgesOf } = setup({
      members: base.slice(0, 2),
      relationships: [union("u1", "f", "w1", "spouse", "principal", 1)],
      anchorId: "w1",
    });
    fill({ childType: RelationType.SON });
    await dialog.handleSubmit();
    const child = store.members.find((m) => m.name === "新人");
    const edge = edgesOf((r) => r.relatedId === child.id)[0];
    expect(edge.memberId).toBe("f");
    expect(edge.attrs.otherParentId).toBe("w1");
    expect(store.memberMap.get("w1").biologicalChildIds ?? []).not.toContain(child.id);
  });

  it("外来配偶尚无配偶关系：报错并回滚刚创建的成员", async () => {
    const { store, dialog, fill } = setup({
      members: [ext("w1", "孤立氏", "female")],
      relationships: [],
      anchorId: "w1",
    });
    fill({});
    await dialog.handleSubmit();
    expect(msg.error).toHaveBeenCalled();
    expect(store.members.find((m) => m.name === "新人")).toBeUndefined();
  });

  it("外来配偶只能添加子女/编辑配偶两种模式", () => {
    const { dialog } = setup({
      members: base.slice(0, 2),
      relationships: [union("u1", "f", "w1", "spouse", "principal", 1)],
      anchorId: "w1",
    });
    expect(dialog.visibleModes.value.map((m) => m.value)).toEqual(["child", "spouse"]);
  });

  describe("新建另一方", () => {
    it("无配偶时新建侧室：先建外来配偶与婚姻（按所选名分），子女指向她", async () => {
      const { store, dialog, fill, edgesOf } = setup({
        members: [M("f", "张父", "male")],
        relationships: [],
        anchorId: "f",
      });
      fill({ otherParentId: NEW_PARENT, newParentName: " 田氏 ", newParentKind: "concubine" });
      await dialog.handleSubmit();
      const other = store.members.find((m) => m.name === "田氏");
      const child = store.members.find((m) => m.name === "新人");
      expect(other).toMatchObject({ isSpouseMember: true, gender: Gender.FEMALE });
      const u = edgesOf((r) => r.relationType === "spouse")[0];
      expect([u.memberId, u.relatedId]).toEqual(["f", other.id]);
      expect(u.attrs.kind).toBe("concubine");
      const edges = edgesOf((r) => r.relatedId === child.id);
      expect(edges).toHaveLength(1);
      expect(edges[0]).toMatchObject({ memberId: "f", attrs: { otherParentId: other.id } });
    });

    it("新建非婚伴侣：结合为 partner，不带名分；锚点为女性时对方为男性", async () => {
      const { store, dialog, fill, edgesOf } = setup({
        members: [M("mo", "族内母", "female")],
        relationships: [],
        anchorId: "mo",
        mode: "child",
      });
      fill({ childType: RelationType.DAUGHTER, otherParentId: NEW_PARENT, newParentName: "某男", newParentUnion: "partner" });
      await dialog.handleSubmit();
      const other = store.members.find((m) => m.name === "某男");
      expect(other.gender).toBe(Gender.MALE);
      const u = edgesOf((r) => r.relationType === "partner")[0];
      expect(u.attrs.kind).toBeUndefined();
      const child = store.members.find((m) => m.name === "新人");
      expect(edgesOf((r) => r.relatedId === child.id)[0].attrs.otherParentId).toBe(other.id);
    });

    it("未填对方姓名：拒绝提交，不产生任何成员", async () => {
      const { store, dialog, fill } = setup({ members: [M("f", "张父", "male")], anchorId: "f" });
      fill({ otherParentId: NEW_PARENT, newParentName: "  " });
      await dialog.handleSubmit();
      expect(msg.warning).toHaveBeenCalled();
      expect(store.members).toHaveLength(1);
    });

    it("严格一夫一妻制且已有存续婚姻：新建婚姻被拒绝，改为伴侣则可以", async () => {
      const opts = {
        policy: "monogamy",
        members: [M("f", "张父", "male"), ext("w1", "王氏", "female")],
        relationships: [union("u1", "f", "w1", "spouse", "principal", 1)],
        anchorId: "f",
      };
      let { store, dialog, fill } = setup(opts);
      fill({ otherParentId: NEW_PARENT, newParentName: "李氏" });
      await dialog.handleSubmit();
      expect(msg.error).toHaveBeenCalled();
      expect(store.members).toHaveLength(2);

      ({ store, dialog, fill } = setup(opts));
      fill({ otherParentId: NEW_PARENT, newParentName: "李氏", newParentUnion: "partner" });
      await dialog.handleSubmit();
      expect(store.members.map((m) => m.name)).toEqual(expect.arrayContaining(["李氏", "新人"]));
    });

    it("切换模式会清空新建另一方的输入", () => {
      const { dialog, fill } = setup({ members: [M("f", "张父", "male")], anchorId: "f" });
      fill({ otherParentId: NEW_PARENT, newParentName: "田氏", newParentUnion: "partner" });
      dialog.switchMode("child");
      expect(dialog.form.newParentName).toBe("");
      expect(dialog.form.newParentUnion).toBe("marriage");
      expect(dialog.isNewOtherParent.value).toBe(false);
    });
  });
});

describe("快速添加父母", () => {
  it("已有父亲再添加母亲：母亲边指向父亲，父亲到本人的边补记另一方，并建立婚姻", async () => {
    const { store, dialog, fill, edgesOf } = setup({
      members: [M("me", "我", "male"), M("f", "父", "male")],
      relationships: [R("e1", "me", "f", RelationType.FATHER)],
      anchorId: "me",
      mode: "parent",
    });
    expect(dialog.form.parentType).toBe(RelationType.MOTHER);
    fill({ gender: Gender.FEMALE });
    await dialog.handleSubmit();

    const mother = store.members.find((m) => m.name === "新人");
    const motherEdge = edgesOf((r) => r.relatedId === mother.id && r.memberId === "me")[0];
    expect(motherEdge.relationType).toBe(RelationType.MOTHER);
    expect(motherEdge.attrs.otherParentId).toBe("f");
    expect(edgesOf((r) => r.id === "e1")[0].attrs.otherParentId).toBe(mother.id);
    const marriage = edgesOf((r) => r.relationType === RelationType.SPOUSE);
    expect(marriage).toHaveLength(1);
    expect([marriage[0].memberId, marriage[0].relatedId].sort()).toEqual(["f", mother.id].sort());
  });

  it("一夫一妻制下，父亲已有存续婚姻：新母亲与父亲记为离异并提示", async () => {
    const { store, dialog, fill, edgesOf } = setup({
      policy: "monogamy",
      members: [M("me", "我", "male"), M("f", "父", "male"), ext("old", "原配", "female")],
      relationships: [
        R("e1", "me", "f", RelationType.FATHER),
        union("u1", "f", "old", "spouse", "principal", 1),
      ],
      anchorId: "me",
      mode: "parent",
    });
    fill({ gender: Gender.FEMALE });
    await dialog.handleSubmit();
    const mother = store.members.find((m) => m.name === "新人");
    const marriage = edgesOf(
      (r) => r.relationType === RelationType.DIVORCED && [r.memberId, r.relatedId].includes(mother.id),
    );
    expect(marriage).toHaveLength(1);
    expect(msg.warning).toHaveBeenCalled();
  });

  it("多段婚姻并存制下，父亲已有配偶：新母亲与父亲为存续婚姻", async () => {
    const { store, dialog, fill, edgesOf } = setup({
      members: [M("me", "我", "male"), M("f", "父", "male"), ext("old", "原配", "female")],
      relationships: [
        R("e1", "me", "f", RelationType.FATHER),
        union("u1", "f", "old", "spouse", "principal", 1),
      ],
      anchorId: "me",
      mode: "parent",
    });
    fill({ gender: Gender.FEMALE });
    await dialog.handleSubmit();
    const mother = store.members.find((m) => m.name === "新人");
    expect(
      edgesOf((r) => r.relationType === RelationType.SPOUSE && [r.memberId, r.relatedId].includes(mother.id)),
    ).toHaveLength(1);
  });

  it("已有父亲时不能重复添加父亲", async () => {
    const { store, dialog, fill } = setup({
      members: [M("me", "我", "male"), M("f", "父", "male")],
      relationships: [R("e1", "me", "f", RelationType.FATHER)],
      anchorId: "me",
      mode: "parent",
    });
    fill({ parentType: RelationType.FATHER });
    const before = store.members.length;
    await dialog.handleSubmit();
    expect(store.members).toHaveLength(before);
    expect(msg.warning).toHaveBeenCalled();
  });
});

describe("快速添加兄弟姐妹", () => {
  it("没有父母时拒绝，且不可切到兄弟姐妹模式", async () => {
    const { store, dialog, fill } = setup({
      members: [M("me", "我", "male")],
      relationships: [],
      anchorId: "me",
      mode: "sibling",
    });
    expect(dialog.canAddSibling.value).toBe(false);
    fill({ siblingType: RelationType.YOUNGER_BROTHER });
    await dialog.handleSubmit();
    expect(store.members).toHaveLength(1);
    expect(msg.error).toHaveBeenCalled();
  });

  it("有父母时：新增成员并挂到父母下（父母边都带另一方）", async () => {
    const { store, dialog, fill, edgesOf } = setup({
      members: [M("me", "我", "male"), M("f", "父", "male"), M("mo", "母", "female")],
      relationships: [
        union("u1", "f", "mo", "spouse", "principal", 1),
        R("e1", "f", "me", RelationType.SON, { otherParentId: "mo" }),
        R("e2", "mo", "me", RelationType.SON, { otherParentId: "f" }),
      ],
      anchorId: "me",
      mode: "sibling",
    });
    fill({ siblingType: RelationType.YOUNGER_BROTHER });
    await dialog.handleSubmit();
    const sib = store.members.find((m) => m.name === "新人");
    const parentEdges = edgesOf((r) => r.relatedId === sib.id && [RelationType.SON, RelationType.DAUGHTER].includes(r.relationType));
    expect(parentEdges.map((r) => [r.memberId, r.attrs.otherParentId]).sort()).toEqual([
      ["f", "mo"],
      ["mo", "f"],
    ]);
  });
});

describe("快速添加配偶 / 伴侣", () => {
  const withWife = () => ({
    members: [M("h", "夫", "male"), ext("w1", "原配", "female")],
    relationships: [union("u1", "h", "w1", "spouse", "principal", 1)],
    anchorId: "h",
    mode: "spouse",
  });

  it("多段婚姻并存制：允许在已有存续婚姻时再娶，并按所选名分记录", async () => {
    const { store, dialog, fill, edgesOf } = setup(withWife());
    expect(dialog.activeMarriageBlocked.value).toBe(false);
    fill({ gender: Gender.FEMALE, marriageKind: "concubine" });
    await dialog.handleSubmit();
    const wife = store.members.find((m) => m.name === "新人");
    expect(wife.isSpouseMember).toBe(true);
    const edge = edgesOf((r) => r.relatedId === wife.id)[0];
    expect(edge.relationType).toBe(RelationType.SPOUSE);
    expect(edge.attrs.kind).toBe("concubine");
    expect(edge.attrs.orderBy.h).toBe(2);
  });

  it("名分选「自动」：按婚序补默认名分（第二段为继室）", async () => {
    const { store, dialog, fill, edgesOf } = setup(withWife());
    fill({ gender: Gender.FEMALE });
    await dialog.handleSubmit();
    const wife = store.members.find((m) => m.name === "新人");
    expect(edgesOf((r) => r.relatedId === wife.id)[0].attrs.kind).toBe("successor");
  });

  it("严格一夫一妻制：已有存续婚姻时拒绝新增存续婚姻", async () => {
    const { store, dialog, fill } = setup({ ...withWife(), policy: "monogamy" });
    expect(dialog.activeMarriageBlocked.value).toBe(true);
    fill({ gender: Gender.FEMALE });
    await dialog.handleSubmit();
    expect(store.members).toHaveLength(2);
    expect(msg.error).toHaveBeenCalled();
  });

  it("严格一夫一妻制：非婚伴侣与离异婚姻不受限制", async () => {
    const a = setup({ ...withWife(), policy: "monogamy" });
    a.fill({ gender: Gender.FEMALE, unionMode: "partner" });
    await a.dialog.handleSubmit();
    const partner = a.store.members.find((m) => m.name === "新人");
    expect(a.edgesOf((r) => r.relatedId === partner.id)[0].relationType).toBe(RelationType.PARTNER);
    expect(a.edgesOf((r) => r.relatedId === partner.id)[0].attrs.kind).toBeUndefined();

    const b = setup({ ...withWife(), policy: "monogamy" });
    b.fill({ gender: Gender.FEMALE, marriageStatus: "divorced" });
    await b.dialog.handleSubmit();
    const ex = b.store.members.find((m) => m.name === "新人");
    expect(b.edgesOf((r) => r.relatedId === ex.id)[0].relationType).toBe(RelationType.DIVORCED);
  });

  it("一夫一妻制下恢复已离异婚姻：对方已有存续婚姻时拒绝", () => {
    const { dialog, store } = setup({
      policy: "monogamy",
      members: [M("h", "夫", "male"), ext("w1", "前妻", "female"), ext("w2", "现妻", "female")],
      relationships: [
        union("u1", "h", "w1", "divorced", "principal", 1),
        union("u2", "h", "w2", "spouse", "successor", 2),
      ],
      anchorId: "h",
      mode: "spouse",
    });
    const divorced = dialog.existingMarriages.value.find((m) => m.spouseId === "w1");
    dialog.toggleMarriageStatus(divorced);
    expect(store.relationships.find((r) => r.id === "u1").relationType).toBe(RelationType.DIVORCED);
    expect(msg.error).toHaveBeenCalled();
  });

  it("多段婚姻并存制下恢复离异婚姻 / 将存续婚姻标为离异均可", () => {
    const { dialog, store } = setup({
      members: [M("h", "夫", "male"), ext("w1", "前妻", "female"), ext("w2", "现妻", "female")],
      relationships: [
        union("u1", "h", "w1", "divorced", "principal", 1),
        union("u2", "h", "w2", "spouse", "successor", 2),
      ],
      anchorId: "h",
      mode: "spouse",
    });
    dialog.toggleMarriageStatus(dialog.existingMarriages.value.find((m) => m.spouseId === "w1"));
    expect(store.relationships.find((r) => r.id === "u1").relationType).toBe(RelationType.SPOUSE);
    dialog.toggleMarriageStatus(dialog.existingMarriages.value.find((m) => m.spouseId === "w2"));
    expect(store.relationships.find((r) => r.id === "u2").relationType).toBe(RelationType.DIVORCED);
  });

  it("伴侣不能切换婚姻状态", () => {
    const { dialog, store } = setup({
      members: [M("h", "夫", "male"), ext("p", "伴侣", "female")],
      relationships: [union("u1", "h", "p", "partner", null, 1)],
      anchorId: "h",
      mode: "spouse",
    });
    dialog.toggleMarriageStatus(dialog.existingMarriages.value[0]);
    expect(store.relationships[0].relationType).toBe(RelationType.PARTNER);
  });
});
