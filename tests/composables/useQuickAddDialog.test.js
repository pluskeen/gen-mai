import { ElMessageBox } from "element-plus";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Gender, RelationType } from "../../src/config/relationTypes.js";
import {
  Affil,
  AddRole,
  NEW_PARENT,
  affilAdoptedWith,
  affilBornWith,
  useQuickAddDialog,
} from "../../src/composables/useQuickAddDialog.js";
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

  it("只有一位配偶：另一方自动选中为所生，写入 otherParentId", async () => {
    const { store, dialog, fill, edgesOf } = setup({
      members: base.slice(0, 2),
      relationships: [union("u1", "f", "w1", "spouse", 1)],
      anchorId: "f",
    });
    expect(dialog.needSelectOtherParent.value).toBe(false);
    expect(dialog.form.affiliation).toBe(affilBornWith("w1"));
    fill({ gender: Gender.MALE });
    await dialog.handleSubmit();

    const child = store.members.find((m) => m.name === "新人");
    const edge = edgesOf((r) => r.relatedId === child.id)[0];
    expect(edge.memberId).toBe("f");
    expect(edge.attrs.otherParentId).toBe("w1");
  });

  it("多位配偶：未选归属时拒绝提交，不产生任何成员", async () => {
    const { store, dialog, fill } = setup({
      members: base,
      relationships: [
        union("u1", "f", "w1", "spouse", 1),
        union("u2", "f", "w2", "spouse", 2),
      ],
      anchorId: "f",
    });
    expect(dialog.needSelectOtherParent.value).toBe(true);
    expect(dialog.form.affiliation).toBeNull();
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
        union("u1", "f", "w1", "spouse", 1),
        union("u2", "f", "w2", "spouse", 2),
      ],
      anchorId: "f",
    });
    fill({ affiliation: Affil.BORN_SINGLE });
    await dialog.handleSubmit();
    const child = store.members.find((m) => m.name === "新人");
    const edges = edgesOf((r) => r.relatedId === child.id);
    expect(edges).toHaveLength(1);
    expect(edges[0].attrs).toEqual({ otherParentId: null });
  });

  it("另一方为族内成员：双方各有一条亲子边且互相指向", async () => {
    const { store, dialog, fill, edgesOf } = setup({
      members: [M("f", "张父", "male"), M("mo", "族内母", "female")],
      relationships: [union("u1", "f", "mo", "spouse", 1)],
      anchorId: "f",
    });
    fill({ gender: Gender.FEMALE });
    await dialog.handleSubmit();
    const child = store.members.find((m) => m.name === "新人");
    const edges = edgesOf((r) => r.relatedId === child.id);
    expect(edges.map((r) => [r.memberId, r.attrs.otherParentId]).sort()).toEqual([
      ["f", "mo"],
      ["mo", "f"],
    ]);
  });

  it("和另一方领养：双方镜像边都是养子类型", async () => {
    const { store, dialog, fill, edgesOf } = setup({
      members: [M("f", "张父", "male"), M("mo", "族内母", "female")],
      relationships: [union("u1", "f", "mo", "spouse", 1)],
      anchorId: "f",
    });
    fill({ affiliation: affilAdoptedWith("mo") });
    await dialog.handleSubmit();
    const child = store.members.find((m) => m.name === "新人");
    expect(edgesOf((r) => r.relatedId === child.id).map((r) => r.relationType)).toEqual([
      RelationType.ADOPTED_CHILD,
      RelationType.ADOPTED_CHILD,
    ]);
  });

  it("外来配偶作为锚点：边挂在其配偶名下并用 otherParentId 指回自己", async () => {
    const { store, dialog, fill, edgesOf } = setup({
      members: base.slice(0, 2),
      relationships: [union("u1", "f", "w1", "spouse", 1)],
      anchorId: "w1",
    });
    fill({ gender: Gender.MALE });
    await dialog.handleSubmit();
    const child = store.members.find((m) => m.name === "新人");
    const edge = edgesOf((r) => r.relatedId === child.id)[0];
    expect(edge.memberId).toBe("f");
    expect(edge.attrs.otherParentId).toBe("w1");
  });

  it("外来配偶尚无配偶关系：报错并回滚刚创建的成员", async () => {
    const { store, dialog, fill } = setup({
      members: [ext("w1", "孤立氏", "female")],
      relationships: [],
      anchorId: "w1",
    });
    fill({ affiliation: Affil.ADOPTED_SINGLE });
    await dialog.handleSubmit();
    expect(msg.error).toHaveBeenCalled();
    expect(store.members.find((m) => m.name === "新人")).toBeUndefined();
  });

  it("外来配偶只能添加子女", () => {
    const { dialog } = setup({
      members: base.slice(0, 2),
      relationships: [union("u1", "f", "w1", "spouse", 1)],
      anchorId: "w1",
    });
    expect(dialog.visibleModes.value.map((m) => m.value)).toEqual(["child"]);
  });

  describe("新建另一方", () => {
    it("无配偶时新建另一方：先建外来配偶与婚姻（只补婚序），子女指向她", async () => {
      const { store, dialog, fill, edgesOf } = setup({
        members: [M("f", "张父", "male")],
        relationships: [],
        anchorId: "f",
      });
      fill({ affiliation: Affil.BORN_NEW, newParentName: " 田氏 " });
      await dialog.handleSubmit();
      const other = store.members.find((m) => m.name === "田氏");
      const child = store.members.find((m) => m.name === "新人");
      expect(other).toMatchObject({ isSpouseMember: true, gender: Gender.FEMALE });
      const u = edgesOf((r) => r.relationType === "spouse")[0];
      expect([u.memberId, u.relatedId]).toEqual(["f", other.id]);
      expect(u.attrs).toEqual({ orderBy: { f: 1, [other.id]: 1 } });
      const edges = edgesOf((r) => r.relatedId === child.id);
      expect(edges).toHaveLength(1);
      expect(edges[0]).toMatchObject({ memberId: "f", attrs: { otherParentId: other.id } });
    });

    it("新建非婚伴侣：结合为 partner；锚点为女性时对方为男性", async () => {
      const { store, dialog, fill, edgesOf } = setup({
        members: [M("mo", "族内母", "female")],
        relationships: [],
        anchorId: "mo",
        mode: "child",
      });
      fill({
        gender: Gender.FEMALE,
        affiliation: Affil.BORN_NEW,
        newParentName: "某男",
        newParentUnion: "partner",
      });
      await dialog.handleSubmit();
      const other = store.members.find((m) => m.name === "某男");
      expect(other.gender).toBe(Gender.MALE);
      expect(edgesOf((r) => r.relationType === "partner")).toHaveLength(1);
      const child = store.members.find((m) => m.name === "新人");
      expect(edgesOf((r) => r.relatedId === child.id)[0].attrs.otherParentId).toBe(other.id);
    });

    it("未填对方姓名：拒绝提交，不产生任何成员", async () => {
      const { store, dialog, fill } = setup({ members: [M("f", "张父", "male")], anchorId: "f" });
      fill({ affiliation: Affil.BORN_NEW, newParentName: "  " });
      await dialog.handleSubmit();
      expect(msg.warning).toHaveBeenCalled();
      expect(store.members).toHaveLength(1);
    });

    it("严格一夫一妻制且已有存续婚姻：新建婚姻被拒绝，改为伴侣则可以", async () => {
      const opts = {
        policy: "monogamy",
        members: [M("f", "张父", "male"), ext("w1", "王氏", "female")],
        relationships: [union("u1", "f", "w1", "spouse", 1)],
        anchorId: "f",
      };
      let { store, dialog, fill } = setup(opts);
      fill({ affiliation: Affil.BORN_NEW, newParentName: "李氏" });
      await dialog.handleSubmit();
      expect(msg.error).toHaveBeenCalled();
      expect(store.members).toHaveLength(2);

      ({ store, dialog, fill } = setup(opts));
      fill({ affiliation: Affil.BORN_NEW, newParentName: "李氏", newParentUnion: "partner" });
      await dialog.handleSubmit();
      expect(store.members.map((m) => m.name)).toEqual(expect.arrayContaining(["李氏", "新人"]));
    });

    it("切换模式会清空新建另一方的输入", () => {
      const { dialog, fill } = setup({ members: [M("f", "张父", "male")], anchorId: "f" });
      fill({ affiliation: Affil.BORN_NEW, newParentName: "田氏", newParentUnion: "partner" });
      dialog.switchMode("child");
      expect(dialog.form.newParentName).toBe("");
      expect(dialog.form.newParentUnion).toBe("marriage");
      expect(dialog.isNewOtherParent.value).toBe(false);
    });
  });
});

describe("快速添加父母", () => {
  it("已有父亲再添加母亲：母亲为外来配偶，只在父亲的亲子边记另一方，并建立婚姻", async () => {
    const { store, dialog, fill, edgesOf } = setup({
      members: [M("me", "我", "male"), M("f", "父", "male")],
      relationships: [R("e1", "f", "me", RelationType.CHILD)],
      anchorId: "me",
      mode: "parent",
    });
    expect(dialog.form.gender).toBe(Gender.FEMALE);
    expect(dialog.parentRole.value).toBe(AddRole.MOTHER);
    fill({ gender: Gender.FEMALE });
    await dialog.handleSubmit();

    const mother = store.members.find((m) => m.name === "新人");
    expect(mother.isSpouseMember).toBe(true);
    expect(edgesOf((r) => r.memberId === mother.id)).toEqual([]);
    expect(edgesOf((r) => r.id === "e1")[0].attrs.otherParentId).toBe(mother.id);
    const marriage = edgesOf((r) => r.relationType === RelationType.SPOUSE);
    expect(marriage).toHaveLength(1);
    expect([marriage[0].memberId, marriage[0].relatedId].sort()).toEqual(["f", mother.id].sort());
  });

  it("新建第二位父母时提示确认本谱血脉，原父/母无其他关系时可改为是", async () => {
    const { dialog } = setup({
      members: [M("me", "我", "male"), M("f", "父", "male")],
      relationships: [R("e1", "f", "me", RelationType.CHILD)],
      anchorId: "me",
      mode: "parent",
    });
    expect(dialog.creatingExternalParent.value).toBe(true);
    // 已有父无其他关系：可确认新建的母亲为本谱血脉（原父转外来配偶）
    expect(dialog.canPickMainline.value).toBe(true);
    expect(dialog.form.newParentIsClan).toBe(false);
  });

  it("本谱血脉选是：新建母亲成为本谱族人，原父亲转为外来配偶并迁移亲子边", async () => {
    const { store, dialog, fill, edgesOf } = setup({
      members: [M("me", "我", "male"), M("f", "父", "male")],
      relationships: [R("e1", "f", "me", RelationType.CHILD)],
      anchorId: "me",
      mode: "parent",
    });
    fill({ newParentIsClan: true });
    await dialog.handleSubmit();

    const mother = store.members.find((m) => m.name === "新人");
    expect(mother.isSpouseMember).toBe(false);
    expect(store.memberMap.get("f").isSpouseMember).toBe(true);
    expect(edgesOf((r) => r.id === "e1")[0]).toMatchObject({
      memberId: mother.id,
      relatedId: "me",
      attrs: { otherParentId: "f" },
    });
    expect(edgesOf((r) => r.relationType === RelationType.SPOUSE)).toEqual([
      expect.objectContaining({ memberId: mother.id, relatedId: "f" }),
    ]);
    // 原父亲已转为外来配偶，不能在其下继续添加父母
    const spouseDialog = useQuickAddDialog({
      getAnchorMember: () => store.memberMap.get("f"),
      getInitialMode: () => "parent",
      getVisible: () => false,
      close: () => {},
    });
    expect(spouseDialog.visibleModes.value.map((m) => m.value)).toEqual(["child"]);
  });

  it("原父/母已有其他关系时不可对调主线，即使强行要求本谱血脉也会拒绝且不写入", async () => {
    const { store, dialog, fill } = setup({
      members: [M("me", "我", "male"), M("f", "父", "male"), ext("w1", "王氏", "female")],
      relationships: [
        union("u1", "f", "w1", "spouse", 1),
        R("e1", "f", "me", RelationType.CHILD),
      ],
      anchorId: "me",
      mode: "parent",
    });
    expect(dialog.canPickMainline.value).toBe(false);
    fill({ parentPick: NEW_PARENT, newParentIsClan: true });
    expect(dialog.creatingExternalParent.value).toBe(true);
    const before = store.members.length;
    await dialog.handleSubmit();
    expect(store.members).toHaveLength(before);
    expect(msg.error).toHaveBeenCalledWith(expect.stringContaining("不能把本谱血脉"));
  });

  it("切换到已有父母候选时清空本谱血脉选择，不再对调主线", async () => {
    const { dialog, fill } = setup({
      members: [M("me", "我", "male"), M("f", "父", "male"), ext("mo", "外来母", "female")],
      relationships: [union("u1", "f", "mo", "spouse", 1), R("e1", "f", "me", RelationType.CHILD)],
      anchorId: "me",
      mode: "parent",
    });
    fill({ parentPick: NEW_PARENT, newParentIsClan: true });
    fill({ parentPick: "mo" });
    expect(dialog.form.newParentIsClan).toBe(false);
  });

  it("一夫一妻制下，父亲已有存续婚姻：新母亲与父亲记为离异并提示", async () => {
    const { store, dialog, fill, edgesOf } = setup({
      policy: "monogamy",
      members: [M("me", "我", "male"), M("f", "父", "male"), ext("old", "原配", "female")],
      relationships: [
        R("e1", "f", "me", RelationType.CHILD),
        union("u1", "f", "old", "spouse", 1),
      ],
      anchorId: "me",
      mode: "parent",
    });
    fill({ parentPick: NEW_PARENT });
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
        R("e1", "f", "me", RelationType.CHILD),
        union("u1", "f", "old", "spouse", 1),
      ],
      anchorId: "me",
      mode: "parent",
    });
    fill({ parentPick: NEW_PARENT });
    await dialog.handleSubmit();
    const mother = store.members.find((m) => m.name === "新人");
    expect(
      edgesOf((r) => r.relationType === RelationType.SPOUSE && [r.memberId, r.relatedId].includes(mother.id)),
    ).toHaveLength(1);
  });

  describe("同父异母的兄弟姐妹不被错挂", () => {
    it("父亲无其他结合时：另一方未确认的兄弟姐妹挂到新母亲下；明确不详的不动", async () => {
      const { store, dialog, fill, edgesOf } = setup({
        members: [M("me", "我", "male"), M("f", "父", "male"), M("s1", "兄", "male"), M("s2", "妹", "female")],
        relationships: [
          R("e1", "f", "me", RelationType.CHILD),
          R("e2", "f", "s1", RelationType.CHILD),
          R("e3", "f", "s2", RelationType.CHILD, { otherParentId: null }),
        ],
        anchorId: "me",
        mode: "parent",
      });
      expect(dialog.parentCandidates.value).toEqual([]);
      fill({});
      await dialog.handleSubmit();
      const mother = store.members.find((m) => m.name === "新人");
      // 新母亲是外来配偶，亲子边仍由父亲持有，只把另一方指向新母亲
      expect(edgesOf((r) => r.memberId === mother.id)).toEqual([]);
      expect(edgesOf((r) => r.id === "e1")[0].attrs.otherParentId).toBe(mother.id);
      expect(edgesOf((r) => r.id === "e2")[0].attrs.otherParentId).toBe(mother.id);
      expect(edgesOf((r) => r.id === "e3")[0].attrs).toEqual({ otherParentId: null });
    });

    it("父亲另有婚姻时：新建母亲不连带任何兄弟姐妹，已归属一婚的孩子保持不变", async () => {
      const { store, dialog, fill, edgesOf } = setup({
        members: [
          M("me", "我", "male"), M("f", "父", "male"), ext("w1", "王氏", "female"),
          M("s1", "王氏子", "male"), M("s2", "未确认子", "male"),
        ],
        relationships: [
          union("u1", "f", "w1", "divorced", 1),
          R("e1", "f", "me", RelationType.CHILD),
          R("e2", "f", "s1", RelationType.CHILD, { otherParentId: "w1" }),
          R("e3", "f", "s2", RelationType.CHILD),
        ],
        anchorId: "me",
        mode: "parent",
      });
      fill({ parentPick: NEW_PARENT });
      await dialog.handleSubmit();
      const mother = store.members.find((m) => m.name === "新人");
      expect(mother.isSpouseMember).toBe(true);
      expect(edgesOf((r) => r.memberId === mother.id)).toEqual([]);
      expect(edgesOf((r) => r.id === "e1")[0].attrs.otherParentId).toBe(mother.id);
      expect(edgesOf((r) => r.id === "e2")[0].attrs.otherParentId).toBe("w1");
      expect(edgesOf((r) => r.id === "e3")[0].attrs).toEqual({});
    });
  });

  describe("从另一方的配偶中选已有成员", () => {
    const wives = {
      members: [M("me", "我", "male"), M("f", "父", "male"), ext("w1", "王氏", "female"), ext("w2", "李氏", "female")],
      relationships: [
        union("u1", "f", "w1", "divorced", 1),
        union("u2", "f", "w2", "spouse", 2),
        R("e1", "f", "me", RelationType.CHILD),
      ],
      anchorId: "me",
      mode: "parent",
    };

    it("父亲有多位配偶：列出候选（带婚次），未选择时拒绝提交", async () => {
      const { store, dialog, fill } = setup(wives);
      expect(dialog.parentCandidates.value.map((c) => c.label)).toEqual(["王氏（一婚·离）", "李氏（二婚）"]);
      expect(dialog.form.parentPick).toBeNull();
      fill({});
      const before = store.relationships.length;
      await dialog.handleSubmit();
      expect(store.relationships).toHaveLength(before);
      expect(msg.warning).toHaveBeenCalled();
    });

    it("选外来配偶为母亲：不新建成员、不新建婚姻，只在父亲的边上记另一方", async () => {
      const { store, dialog, edgesOf } = setup(wives);
      dialog.form.parentPick = "w2";
      await dialog.handleSubmit();
      expect(store.members).toHaveLength(4);
      expect(edgesOf((r) => r.relatedId === "me")).toEqual([
        expect.objectContaining({ id: "e1", attrs: { otherParentId: "w2" } }),
      ]);
      expect(edgesOf((r) => r.relationType === RelationType.SPOUSE || r.relationType === RelationType.DIVORCED)).toHaveLength(2);
      expect(dialog.alreadyHasMother.value).toBe(true);
    });

    it("只有一位外来配偶时默认选中；不为其补写直接亲子边", async () => {
      const { store, dialog, edgesOf } = setup({
        members: [M("me", "我", "male"), M("f", "父", "male"), ext("mo", "外来母", "female")],
        relationships: [union("u1", "f", "mo", "spouse", 1), R("e1", "f", "me", RelationType.CHILD)],
        anchorId: "me",
        mode: "parent",
      });
      expect(dialog.form.parentPick).toBe("mo");
      await dialog.handleSubmit();
      expect(store.members).toHaveLength(3);
      expect(edgesOf((r) => r.relatedId === "me")).toEqual([
        expect.objectContaining({ memberId: "f", attrs: { otherParentId: "mo" } }),
      ]);
    });

    it("候选人只列外来配偶，不把另一段婚姻里的本谱族人列为候选", () => {
      const { dialog } = setup({
        members: [
          M("me", "我", "male"),
          M("f", "父", "male"),
          ext("w1", "王氏", "female"),
          M("mo", "族内母", "female"),
        ],
        relationships: [
          union("u1", "f", "w1", "divorced", 1),
          union("u2", "f", "mo", "spouse", 2),
          R("e1", "f", "me", RelationType.CHILD),
        ],
        anchorId: "me",
        mode: "parent",
      });
      expect(dialog.parentCandidates.value.map((c) => c.id)).toEqual(["w1"]);
    });

    it("强选族内成员作为第二位父母会被拒绝，不产生写入", async () => {
      const { store, dialog, edgesOf } = setup({
        members: [M("me", "我", "male"), M("f", "父", "male"), M("mo", "族内母", "female")],
        relationships: [union("u1", "f", "mo", "spouse", 1), R("e1", "f", "me", RelationType.CHILD)],
        anchorId: "me",
        mode: "parent",
      });
      dialog.form.parentPick = "mo";
      await dialog.handleSubmit();
      expect(msg.error).toHaveBeenCalledWith(expect.stringContaining("本谱族人"));
      expect(edgesOf((r) => r.id === "e1")[0].attrs).toEqual({});
      expect(store.members.find((m) => m.id === "mo").isSpouseMember).toBeFalsy();
    });
  });

  it("母亲只记在父亲边的 otherParentId 上（外来配偶）时，也算已有妈妈", () => {
    const { dialog } = setup({
      members: [M("me", "我", "male"), M("f", "父", "male"), ext("w1", "王氏", "female")],
      relationships: [union("u1", "f", "w1", "spouse", 1), R("e1", "f", "me", RelationType.CHILD, { otherParentId: "w1" })],
      anchorId: "me",
      mode: "parent",
    });
    expect(dialog.alreadyHasMother.value).toBe(true);
    expect(dialog.parentBothExist.value).toBe(true);
    expect(dialog.contextInfo.value).toBe("已有爸爸：父；已有妈妈：王氏");
  });

  it("已有父亲时不能重复添加父亲", async () => {
    const { store, dialog, fill } = setup({
      members: [M("me", "我", "male"), M("f", "父", "male")],
      relationships: [R("e1", "f", "me", RelationType.CHILD)],
      anchorId: "me",
      mode: "parent",
    });
    fill({ gender: Gender.MALE });
    const before = store.members.length;
    await dialog.handleSubmit();
    expect(store.members).toHaveLength(before);
    expect(msg.error).toHaveBeenCalledWith("已有爸爸，无法重复添加");
  });
});

describe("快速添加兄弟姐妹", () => {
  it("没有父母时：面板停留在兄弟姐妹页并直接提示，不弹 toast，确定也不新增成员", async () => {
    const { store, dialog, fill } = setup({
      members: [M("me", "我", "male")],
      relationships: [],
      anchorId: "me",
      mode: "sibling",
    });
    expect(dialog.canAddSibling.value).toBe(false);
    expect(dialog.selectedMode.value).toBe("sibling");
    fill({ gender: Gender.MALE });
    await dialog.handleSubmit();
    expect(store.members).toHaveLength(1);
    expect(msg.error).not.toHaveBeenCalled();
    expect(msg.warning).not.toHaveBeenCalled();
  });

  it("没有父母时点击「添加兄弟姐妹」页签：留在该页签，不弹 toast，也不自动切到添加父母", () => {
    const { dialog } = setup({
      members: [M("me", "我", "male")],
      relationships: [],
      anchorId: "me",
      mode: "child",
    });
    dialog.onModeTabClick("sibling");
    expect(dialog.selectedMode.value).toBe("sibling");
    expect(msg.warning).not.toHaveBeenCalled();
  });

  it("有父母且双方有生日：挂到父母下，并按生日写 elderId", async () => {
    const { store, dialog, fill, edgesOf } = setup({
      members: [M("me", "我", "male"), M("f", "父", "male"), M("mo", "母", "female")],
      relationships: [
        union("u1", "f", "mo", "spouse", 1),
        R("e1", "f", "me", RelationType.CHILD, { otherParentId: "mo" }),
        R("e2", "mo", "me", RelationType.CHILD, { otherParentId: "f" }),
      ],
      anchorId: "me",
      mode: "sibling",
    });
    // 锚点 1980，新人 2000 → 锚点年长
    fill({ gender: Gender.MALE, birthDate: "2000-01-01" });
    await dialog.handleSubmit();
    const sib = store.members.find((m) => m.name === "新人");
    const parentEdges = edgesOf((r) => r.relatedId === sib.id && r.relationType === RelationType.CHILD);
    expect(parentEdges.map((r) => [r.memberId, r.attrs.otherParentId]).sort()).toEqual([
      ["f", "mo"],
      ["mo", "f"],
    ]);
    expect(edgesOf((r) => r.relationType === RelationType.SIBLING)).toEqual([
      expect.objectContaining({ memberId: "me", relatedId: sib.id, attrs: { elderId: "me" } }),
    ]);
    expect(msg.success).toHaveBeenCalledWith("已添加弟弟「新人」");
  });

  it("缺生日：不写 elderId，接受称谓不定", async () => {
    const { store, dialog, fill, edgesOf } = setup({
      members: [M("me", "我", "male"), M("f", "父", "male"), M("mo", "母", "female")],
      relationships: [
        union("u1", "f", "mo", "spouse", 1),
        R("e1", "f", "me", RelationType.CHILD, { otherParentId: "mo" }),
        R("e2", "mo", "me", RelationType.CHILD, { otherParentId: "f" }),
      ],
      anchorId: "me",
      mode: "sibling",
    });
    fill({ gender: Gender.FEMALE, birthDate: "" });
    await dialog.handleSubmit();
    const sib = store.members.find((m) => m.name === "新人");
    expect(edgesOf((r) => r.relationType === RelationType.SIBLING)).toEqual([
      expect.objectContaining({ memberId: "me", relatedId: sib.id, attrs: {} }),
    ]);
    expect(msg.success).toHaveBeenCalledWith("已添加姐妹「新人」");
  });
});

describe("提交前预览（试跑 + 确认）", () => {
  const family = () => ({
    members: [M("f", "张父", "male"), ext("w1", "王氏", "female")],
    relationships: [union("u1", "f", "w1", "spouse", 1)],
    anchorId: "f",
  });

  it("预览列出将新增的成员与关系，确认后才真正写入", async () => {
    const { store, dialog, fill } = setup(family());
    fill({ gender: Gender.MALE, name: "新儿" });
    const before = store.members.length;
    await dialog.handleSubmit();

    expect(ElMessageBox.confirm).toHaveBeenCalledTimes(1);
    const html = ElMessageBox.confirm.mock.calls[0][0];
    expect(html).toContain("新增成员【新儿】");
    expect(html).toContain("新增关系");
    expect(store.members).toHaveLength(before + 1);
    expect(msg.success).toHaveBeenCalledWith("已添加儿子「新儿」");
  });

  it("点击「返回修改」：试跑数据被丢弃，store 与关系都不变，也不提示成功", async () => {
    const { store, dialog, fill } = setup(family());
    ElMessageBox.confirm.mockRejectedValueOnce("cancel");
    fill({ gender: Gender.MALE, name: "新儿" });
    const membersBefore = JSON.stringify(store.members);
    const relsBefore = JSON.stringify(store.relationships);

    await dialog.handleSubmit();

    expect(ElMessageBox.confirm).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(store.members)).toBe(membersBefore);
    expect(JSON.stringify(store.relationships)).toBe(relsBefore);
    expect(msg.success).not.toHaveBeenCalled();
    expect(store.members.find((m) => m.name === "新儿")).toBeUndefined();
  });

  it("未填出生日期：预览里给出风险提示（不再单独弹一次确认）", async () => {
    const { dialog, fill } = setup(family());
    fill({ gender: Gender.MALE, name: "无生日", birthDate: "" });
    await dialog.handleSubmit();

    expect(ElMessageBox.confirm).toHaveBeenCalledTimes(1);
    const [html, title] = ElMessageBox.confirm.mock.calls[0];
    expect(title).toBe("确认添加");
    expect(html).toContain("未填写出生日期");
  });

  it("阻断性错误（外来配偶无关联主线）：直接报错，不弹预览、不写入", async () => {
    const { store, dialog, fill } = setup({
      members: [ext("w9", "孤立配偶", "female")],
      relationships: [],
      anchorId: "w9",
    });
    fill({ gender: Gender.MALE, name: "不该出现", affiliation: Affil.ADOPTED_SINGLE });
    const before = store.members.length;
    await dialog.handleSubmit();

    expect(ElMessageBox.confirm).not.toHaveBeenCalled();
    expect(msg.error).toHaveBeenCalled();
    expect(store.members).toHaveLength(before);
  });

  it("试跑中产生的警告（一夫一妻下父亲已有存续婚姻）出现在预览里，确认后仍正常写入", async () => {
    const { store, dialog, fill } = setup({
      policy: "monogamy",
      members: [M("me", "我", "male"), M("f", "父", "male"), M("w1", "旧妻", "female")],
      relationships: [R("e1", "f", "me", RelationType.CHILD), union("u1", "f", "w1", RelationType.SPOUSE, 1)],
      anchorId: "me",
      mode: "parent",
    });
    fill({ gender: Gender.FEMALE, name: "新母" });
    dialog.form.parentPick = NEW_PARENT;
    await dialog.handleSubmit();

    const [html] = ElMessageBox.confirm.mock.calls[0];
    expect(html).toContain("已有存续婚姻");
    expect(store.members.some((m) => m.name === "新母")).toBe(true);
    expect(msg.success).toHaveBeenCalled();
  });
});
