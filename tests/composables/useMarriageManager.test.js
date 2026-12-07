import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Gender, RelationType } from "../../src/config/relationTypes.js";
import { MarriageStatus, UnionMode, useMarriageManager } from "../../src/composables/useMarriageManager.js";
import { useTreeListStore } from "../../src/stores/treeListStore.js";
import { useTreeStore } from "../../src/stores/treeStore.js";
import { installLocalStorageMock } from "../helpers/localStorageMock.js";

const msg = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
const box = vi.hoisted(() => ({ confirm: vi.fn() }));
vi.mock("element-plus", () => ({ ElMessage: msg, ElMessageBox: box }));

installLocalStorageMock();

const M = (id, name, gender, extra = {}) => ({ id, name, gender, birthDate: "1980-01-01", ...extra });
const ext = (id, name, gender) => M(id, name, gender, { isSpouseMember: true });
const union = (id, a, b, type, oa, ob = 1, extra = {}) => ({
  id, memberId: a, relatedId: b, relationType: type, attrs: { orderBy: { [a]: oa, [b]: ob }, ...extra },
});

function setup({ policy = "plural", members, relationships = [], anchorId = "h" }) {
  setActivePinia(createPinia());
  const list = useTreeListStore();
  list.switchTree(list.createTree("测试", { marriagePolicy: policy }));
  const store = useTreeStore();
  store.members = members;
  store.relationships = relationships;
  const mgr = useMarriageManager({ getAnchorMember: () => store.memberMap.get(anchorId) });
  const rel = (id) => store.relationships.find((r) => r.id === id);
  return { store, mgr, rel };
}

const newForm = (patch = {}) => ({
  name: "新人", gender: Gender.FEMALE, birthDate: "2000-01-01", deathDate: "", birthDateLunar: "", deathDateLunar: "",
  unionMode: UnionMode.MARRIAGE, marriageStatus: MarriageStatus.ACTIVE, divorceDate: "", divorceDateLunar: "",
  ...patch,
});
const withWife = () => ({
  members: [M("h", "夫", "male"), ext("w1", "原配", "female")],
  relationships: [union("u1", "h", "w1", "spouse", 1)],
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  box.confirm.mockResolvedValue("confirm");
});

describe("婚姻列表", () => {
  it("按婚序排列，婚姻记一婚 / 二婚，伴侣不占婚次，已离婚带日期文案", () => {
    const { mgr } = setup({
      members: [M("h", "夫", "male"), ext("w1", "前妻", "female"), ext("p", "伴侣", "female"), ext("w2", "现妻", "female")],
      relationships: [
        union("u2", "h", "w2", "spouse", 3),
        union("u1", "h", "w1", "divorced", 1, 1, { divorceDate: "1990-05-01", divorceDateLunar: "庚午年四月初七" }),
        union("u3", "h", "p", "partner", 2),
      ],
    });
    expect(mgr.marriages.value.map((m) => [m.spouseName, m.ordinalText])).toEqual([
      ["前妻", "一婚"], ["伴侣", "伴侣"], ["现妻", "二婚"],
    ]);
    const ex = mgr.marriages.value[0];
    expect(ex.statusText).toBe("已离婚");
    expect(ex.divorceText).toContain("1990-05-01");
    expect(ex.divorceText).toContain("庚午年四月初七");
    expect(mgr.marriages.value[2].divorceText).toBe("");
  });

  it("moveMarriage 调整婚序，一婚 / 二婚随之变化", () => {
    const { mgr } = setup({
      members: [M("h", "夫", "male"), ext("w1", "甲", "female"), ext("w2", "乙", "female")],
      relationships: [union("u1", "h", "w1", "spouse", 1), union("u2", "h", "w2", "spouse", 2)],
    });
    mgr.moveMarriage("u2", "up");
    expect(mgr.marriages.value.map((m) => [m.spouseName, m.ordinalText])).toEqual([["乙", "一婚"], ["甲", "二婚"]]);
  });
});

describe("新增婚姻", () => {
  it("多段并存：可再新增存续婚姻，记为二婚，只补婚序", async () => {
    const { store, mgr } = setup(withWife());
    expect(await mgr.addMarriage(newForm())).toBe(true);
    const wife = store.members.find((m) => m.name === "新人");
    expect(wife).toMatchObject({ isSpouseMember: true, gender: Gender.FEMALE });
    const edge = store.relationships.find((r) => r.relatedId === wife.id);
    expect(edge.relationType).toBe(RelationType.SPOUSE);
    expect(edge.attrs).toEqual({ orderBy: { h: 2, [wife.id]: 1 } });
    expect(mgr.marriages.value.map((m) => m.ordinalText)).toEqual(["一婚", "二婚"]);
  });

  it("已离婚可选填离婚日期（公历 + 农历原文）；存续婚姻不写离婚日期；不填则不带该字段", async () => {
    const a = setup(withWife());
    await a.mgr.addMarriage(newForm({ birthDate: "1982-01-01", marriageStatus: "divorced", divorceDate: "1990-05-01", divorceDateLunar: "庚午年四月初七" }));
    const ex = a.store.members.find((m) => m.name === "新人");
    expect(a.store.relationships.find((r) => r.relatedId === ex.id)).toMatchObject({
      relationType: "divorced", attrs: { divorceDate: "1990-05-01", divorceDateLunar: "庚午年四月初七" },
    });

    const b = setup(withWife());
    await b.mgr.addMarriage(newForm({ divorceDate: "1990-05-01" }));
    const wife = b.store.members.find((m) => m.name === "新人");
    expect("divorceDate" in b.store.relationships.find((r) => r.relatedId === wife.id).attrs).toBe(false);

    const c = setup(withWife());
    await c.mgr.addMarriage(newForm({ marriageStatus: "divorced" }));
    const none = c.store.members.find((m) => m.name === "新人");
    expect(c.store.relationships.find((r) => r.relatedId === none.id).attrs).toEqual({ orderBy: { h: 2, [none.id]: 1 } });
  });

  it("非婚伴侣：关系为 partner，不受一夫一妻限制", async () => {
    const { store, mgr } = setup({ ...withWife(), policy: "monogamy" });
    expect(await mgr.addMarriage(newForm({ unionMode: "partner" }))).toBe(true);
    const p = store.members.find((m) => m.name === "新人");
    expect(store.relationships.find((r) => r.relatedId === p.id).relationType).toBe(RelationType.PARTNER);
  });

  it("严格一夫一妻：已有存续婚姻时拒绝新增存续婚姻，离异婚姻可以", async () => {
    const a = setup({ ...withWife(), policy: "monogamy" });
    expect(a.mgr.activeMarriageBlocked.value).toBe(true);
    expect(await a.mgr.addMarriage(newForm())).toBe(false);
    expect(a.store.members).toHaveLength(2);
    expect(msg.error).toHaveBeenCalled();
    expect(await a.mgr.addMarriage(newForm({ marriageStatus: "divorced" }))).toBe(true);
    expect(a.store.members).toHaveLength(3);
  });

  it("缺姓名时拒绝；未填出生日期且用户选择「去填写」时不新增", async () => {
    const a = setup(withWife());
    expect(await a.mgr.addMarriage(newForm({ name: "  " }))).toBe(false);
    expect(msg.warning).toHaveBeenCalled();
    box.confirm.mockRejectedValueOnce("cancel");
    expect(await a.mgr.addMarriage(newForm({ birthDate: "" }))).toBe(false);
    expect(a.store.members).toHaveLength(2);
  });
});

describe("修改婚姻", () => {
  const twoWives = (extra = {}) => ({
    members: [M("h", "夫", "male"), ext("w1", "前妻", "female"), ext("w2", "现妻", "female")],
    relationships: [
      union("u1", "h", "w1", "divorced", 1, 1, { divorceDate: "1990-05-01" }),
      union("u2", "h", "w2", "spouse", 2),
    ],
    ...extra,
  });
  const f = (patch) => ({ unionMode: "marriage", marriageStatus: "divorced", divorceDate: "", divorceDateLunar: "", ...patch });

  it("修改离婚日期；清空即删除字段；婚序保持", () => {
    const { mgr, rel } = setup(twoWives());
    expect(mgr.updateMarriage("u1", f({ divorceDate: "1991-02-03", divorceDateLunar: "辛未年十二月十九" }))).toBe(true);
    expect(rel("u1").attrs).toMatchObject({ divorceDate: "1991-02-03", divorceDateLunar: "辛未年十二月十九", orderBy: { h: 1, w1: 1 } });
    mgr.updateMarriage("u1", f({}));
    expect("divorceDate" in rel("u1").attrs).toBe(false);
    expect("divorceDateLunar" in rel("u1").attrs).toBe(false);
  });

  it("存续标为离婚；恢复存续时清除离婚日期", () => {
    const { mgr, rel } = setup(twoWives());
    mgr.updateMarriage("u2", f({ divorceDate: "2001-08-15" }));
    expect(rel("u2")).toMatchObject({ relationType: "divorced", attrs: { divorceDate: "2001-08-15" } });
    mgr.updateMarriage("u1", f({ marriageStatus: "active" }));
    expect(rel("u1").relationType).toBe("spouse");
    expect("divorceDate" in rel("u1").attrs).toBe(false);
  });

  it("婚姻改为非婚伴侣：类型变更并清除离婚日期", () => {
    const { mgr, rel } = setup(twoWives());
    mgr.updateMarriage("u1", f({ unionMode: "partner" }));
    expect(rel("u1").relationType).toBe("partner");
    expect("divorceDate" in rel("u1").attrs).toBe(false);
    expect(mgr.marriages.value.find((m) => m.id === "u1").ordinalText).toBe("伴侣");
  });

  it("一夫一妻制：对方或本人已有存续婚姻时，拒绝恢复存续 / 改为存续婚姻", () => {
    const a = setup(twoWives({ policy: "monogamy" }));
    expect(a.mgr.updateMarriage("u1", f({ marriageStatus: "active" }))).toBe(false);
    expect(a.rel("u1").relationType).toBe("divorced");
    expect(msg.error).toHaveBeenCalled();

    // 本人无存续婚姻，但对方（前妻）另有现任丈夫
    const b = setup({
      policy: "monogamy",
      members: [M("h", "夫", "male"), M("h2", "后夫", "male"), ext("w1", "前妻", "female")],
      relationships: [union("u1", "h", "w1", "divorced", 1), union("u2", "h2", "w1", "spouse", 1)],
    });
    expect(b.mgr.updateMarriage("u1", f({ marriageStatus: "active" }))).toBe(false);
    expect(b.rel("u1").relationType).toBe("divorced");
  });

  it("一夫一妻制：伴侣可改为存续婚姻（无冲突时）；多段并存制恢复离异婚姻 / 标为离异均可", () => {
    const a = setup({
      policy: "monogamy",
      members: [M("h", "夫", "male"), ext("p", "伴侣", "female")],
      relationships: [union("u1", "h", "p", "partner", 1)],
    });
    expect(a.mgr.updateMarriage("u1", f({ marriageStatus: "active" }))).toBe(true);
    expect(a.rel("u1").relationType).toBe("spouse");

    const b = setup(twoWives());
    expect(b.mgr.updateMarriage("u1", f({ marriageStatus: "active" }))).toBe(true);
    expect(b.mgr.updateMarriage("u2", f({}))).toBe(true);
  });
});

describe("离婚日期校验", () => {
  const divorced = (patch) => newForm({ marriageStatus: MarriageStatus.DIVORCED, ...patch });

  it("新增：离婚日期早于本人或对方出生日期、晚于对方去世日期、晚于今天都拒绝", async () => {
    const { mgr, store } = setup(withWife());
    expect(await mgr.addMarriage(divorced({ divorceDate: "1970-01-01" }))).toBe(false); // 早于本人出生（1980）
    expect(await mgr.addMarriage(divorced({ divorceDate: "1995-01-01" }))).toBe(false); // 晚于本人出生但早于对方出生（2000）
    expect(await mgr.addMarriage(divorced({ divorceDate: "2010-01-01", deathDate: "2005-01-01" }))).toBe(false); // 晚于对方去世
    expect(await mgr.addMarriage(divorced({ divorceDate: "2999-01-01" }))).toBe(false);
    expect(msg.error).toHaveBeenCalledTimes(4);
    expect(store.members).toHaveLength(2);
  });

  it("新增：合理的离婚日期、以及不填离婚日期都可以", async () => {
    const { mgr, store } = setup(withWife());
    expect(await mgr.addMarriage(divorced({ name: "甲", divorceDate: "2010-01-01" }))).toBe(true);
    expect(await mgr.addMarriage(divorced({ name: "乙" }))).toBe(true);
    expect(store.members).toHaveLength(4);
  });

  it("修改：同样校验，被拒绝时关系不变", () => {
    const { mgr, rel } = setup(withWife());
    const f = (divorceDate) => ({ unionMode: "marriage", marriageStatus: "divorced", divorceDate, divorceDateLunar: "" });
    expect(mgr.updateMarriage("u1", f("1970-01-01"))).toBe(false);
    expect(mgr.updateMarriage("u1", f("2999-01-01"))).toBe(false);
    expect(rel("u1").relationType).toBe(RelationType.SPOUSE);
    expect(mgr.updateMarriage("u1", f("2005-05-05"))).toBe(true);
    expect(rel("u1").attrs.divorceDate).toBe("2005-05-05");
  });

  it("修改：晚于已故一方的去世日期时拒绝", () => {
    const { mgr } = setup({
      members: [M("h", "夫", "male"), ext("w1", "原配", "female")].map((m) => (m.id === "w1" ? { ...m, deathDate: "2001-01-01" } : m)),
      relationships: [union("u1", "h", "w1", "spouse", 1)],
    });
    expect(mgr.updateMarriage("u1", { unionMode: "marriage", marriageStatus: "divorced", divorceDate: "2002-01-01" })).toBe(false);
  });
});

describe("外来配偶不能新增婚姻 / 伴侣", () => {
  it("anchor 是外来配偶时 addMarriage 直接拒绝，不新建成员；仍可修改已有婚姻", async () => {
    const { mgr, store } = setup({ ...withWife(), anchorId: "w1" });
    expect(await mgr.addMarriage(newForm())).toBe(false);
    expect(msg.warning).toHaveBeenCalled();
    expect(store.members).toHaveLength(2);
    expect(mgr.updateMarriage("u1", { unionMode: "marriage", marriageStatus: "divorced", divorceDate: "2005-05-05" })).toBe(true);
  });
});
