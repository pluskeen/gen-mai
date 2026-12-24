import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({
  auth: {
    getSession: vi.fn(),
    onAuthStateChange: vi.fn(),
    signInWithPassword: vi.fn(),
    signUp: vi.fn(),
    signOut: vi.fn(),
    updateUser: vi.fn(),
  },
  functions: {
    invoke: vi.fn(),
  },
}));

vi.mock("../../src/services/supabaseClient.js", () => ({
  supabase: mock,
  isSupabaseConfigured: true,
}));

const { useAuthStore } = await import("../../src/stores/authStore.js");
const { installLocalStorageMock } = await import("../helpers/localStorageMock.js");

installLocalStorageMock();

describe("authStore", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    vi.clearAllMocks();
    mock.auth.getSession.mockResolvedValue({ data: { session: null } });
    mock.auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
  });

  it("初始状态：未登录，loading 为 true", () => {
    const store = useAuthStore();
    expect(store.isLoggedIn).toBe(false);
    expect(store.userId).toBeNull();
    expect(store.userEmail).toBe("");
    expect(store.loading).toBe(true);
  });

  describe("同步状态转换", () => {
    it("setSyncing 进入同步中，并清空上一次错误", () => {
      const store = useAuthStore();
      store.setSyncError("上次失败");

      store.setSyncing();

      expect(store.syncStatus).toBe("syncing");
      expect(store.syncError).toBeNull();
    });

    it("setSyncSuccess 记录成功状态与同步时间", () => {
      const store = useAuthStore();
      store.setSyncSuccess();
      expect(store.syncStatus).toBe("success");
      expect(store.lastSyncAt).toBeInstanceOf(Date);
      expect(store.syncError).toBeNull();
    });

    it("setSyncError 记录失败状态与错误信息", () => {
      const store = useAuthStore();
      store.setSyncError("网络超时");
      expect(store.syncStatus).toBe("error");
      expect(store.syncError).toBe("网络超时");
    });

    it("setSyncConflict 记录冲突状态", () => {
      const store = useAuthStore();
      store.setSyncConflict();
      expect(store.syncStatus).toBe("conflict");
      expect(store.syncError).toContain("冲突".length >= 0 ? "云端有更新" : "");
    });
  });

  describe("computed", () => {
    it("登录后 isLoggedIn/userId/userEmail/nickname 反映 user", () => {
      const store = useAuthStore();
      store.user = {
        id: "u1",
        email: "a@b.com",
        user_metadata: { nickname: "小明" },
      };

      expect(store.isLoggedIn).toBe(true);
      expect(store.userId).toBe("u1");
      expect(store.userEmail).toBe("a@b.com");
      expect(store.nickname).toBe("小明");
    });
  });

  describe("init", () => {
    it("恢复已有 session 并订阅登录状态变化", async () => {
      mock.auth.getSession.mockResolvedValue({ data: { session: { user: { id: "u1" } } } });
      const store = useAuthStore();

      await store.init();

      expect(store.user).toEqual({ id: "u1" });
      expect(store.loading).toBe(false);
      expect(mock.auth.onAuthStateChange).toHaveBeenCalledTimes(1);
    });
  });

  describe("signIn / signUp / signOut", () => {
    it("signIn 成功后写入 user 并返回", async () => {
      mock.auth.signInWithPassword.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
      const store = useAuthStore();

      const user = await store.signIn("a@b.com", "pw");

      expect(user).toEqual({ id: "u1" });
      expect(store.user).toEqual({ id: "u1" });
    });

    it("signIn 失败时抛出错误，且不修改 user", async () => {
      mock.auth.signInWithPassword.mockResolvedValue({ data: null, error: new Error("密码错误") });
      const store = useAuthStore();

      await expect(store.signIn("a@b.com", "wrong")).rejects.toThrow("密码错误");
      expect(store.user).toBeNull();
    });

    it("signOut 清空 user", async () => {
      mock.auth.signOut.mockResolvedValue({ error: null });
      const store = useAuthStore();
      store.user = { id: "u1" };

      await store.signOut();

      expect(store.user).toBeNull();
    });

    /**
     * 注册确认邮件必须回跳当前站点，否则会回落模板里的 {{ .SiteURL }}（线上域名），
     * 本地开发点邮件链接只会跳到线上站，没法验证注册闭环。
     */
    it("signUp 带上 emailRedirectTo，回跳当前站点的 /app", async () => {
      globalThis.window = { location: { origin: "http://localhost:6230" } };
      mock.auth.signUp.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
      const store = useAuthStore();

      await store.signUp("a@b.com", "pw");

      expect(mock.auth.signUp).toHaveBeenCalledWith({
        email: "a@b.com",
        password: "pw",
        options: { emailRedirectTo: "http://localhost:6230/app" },
      });
    });

    it("requestPasswordReset 的 redirectTo 跟随当前站点", async () => {
      globalThis.window = { location: { origin: "https://genmai.xyz" } };
      mock.auth.resetPasswordForEmail = vi.fn().mockResolvedValue({ error: null });
      const store = useAuthStore();

      await store.requestPasswordReset(" a@b.com ");

      expect(mock.auth.resetPasswordForEmail).toHaveBeenCalledWith("a@b.com", {
        redirectTo: "https://genmai.xyz/app",
      });
    });
  });

  describe("deleteAccount", () => {
    it("成功后清除本地族谱相关数据，保留其它 localStorage 项", async () => {
      mock.auth.getSession.mockResolvedValue({ data: { session: { access_token: "tok" } } });
      mock.functions.invoke.mockResolvedValue({ error: null });
      mock.auth.signOut.mockResolvedValue({ error: null });
      localStorage.setItem("zu_pu_tree_t1", "{}");
      localStorage.setItem("tree-list", "[]");
      localStorage.setItem("unrelated-key", "keep-me");
      const store = useAuthStore();
      store.user = { id: "u1" };

      await store.deleteAccount();

      expect(localStorage.getItem("zu_pu_tree_t1")).toBeNull();
      expect(localStorage.getItem("tree-list")).toBeNull();
      expect(localStorage.getItem("unrelated-key")).toBe("keep-me");
      expect(store.user).toBeNull();
    });

    it("未登录（无 session）时抛出错误，不调用删除接口", async () => {
      mock.auth.getSession.mockResolvedValue({ data: { session: null } });
      const store = useAuthStore();

      await expect(store.deleteAccount()).rejects.toThrow("未登录");
      expect(mock.functions.invoke).not.toHaveBeenCalled();
    });
  });
});
