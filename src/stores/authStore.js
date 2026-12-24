import { defineStore } from "pinia";
import { computed, ref } from "vue";
import { supabase } from "../services/supabaseClient";

/** 邮件回跳地址：跟随当前站点，本地开发即 localhost，线上即正式域名。
 *  必须是 Supabase → Authentication → URL Configuration 的白名单成员。 */
function appUrl() {
  return `${window.location.origin}/app`;
}

export const useAuthStore = defineStore("auth", () => {
  const user = ref(null); // supabase User 对象
  const loading = ref(true); // 初始化中（避免页面闪烁）
  const initialized = ref(false); // init() 幂等标记
  let _initPromise = null;

  // 同步状态：'idle' | 'syncing' | 'error' | 'success' | 'conflict'
  const syncStatus = ref("idle");
  const syncError = ref(null);
  const lastSyncAt = ref(null);

  /** 进入"同步中"状态，并清除上一次的错误信息 */
  function setSyncing() {
    syncStatus.value = "syncing";
    syncError.value = null;
  }

  /** 标记本次同步成功，记录同步时间 */
  function setSyncSuccess() {
    syncStatus.value = "success";
    lastSyncAt.value = new Date();
    syncError.value = null;
  }

  /** 标记本次同步失败，记录错误信息 */
  function setSyncError(msg) {
    syncStatus.value = "error";
    syncError.value = msg;
  }

  /** 标记云端数据有更新，本地与云端存在冲突需用户处理 */
  function setSyncConflict() {
    syncStatus.value = "conflict";
    syncError.value = "云端有更新，请点同步按钮处理";
  }

  const isLoggedIn = computed(() => !!user.value);
  const userId = computed(() => user.value?.id ?? null);
  const userEmail = computed(() => user.value?.email ?? "");
  const nickname = computed(() => user.value?.user_metadata?.nickname ?? "");

  // 初始化：读取当前 session，并监听变化（幂等；重复调用直接复用同一 Promise）
  async function init() {
    if (initialized.value) return;
    if (_initPromise) return _initPromise;
    _initPromise = (async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      user.value = session?.user ?? null;
      loading.value = false;

      supabase.auth.onAuthStateChange((_event, session) => {
        user.value = session?.user ?? null;
      });
      initialized.value = true;
    })();
    return _initPromise;
  }

  // 邮箱 + 密码登录
  async function signIn(email, password) {
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (error) throw error;
    user.value = data.user;
    return data.user;
  }

  // 邮箱 + 密码注册
  // 必须带上 emailRedirectTo，否则确认邮件用模板里的 {{ .SiteURL }}（固定线上域名），
  // 本地起服务时点邮件链接会跳到线上站，没法验证注册流程。
  // 该地址须在 Supabase → Authentication → URL Configuration 的 Redirect URLs 白名单内。
  async function signUp(email, password) {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: appUrl() },
    });
    if (error) throw error;
    return data;
  }

  // 退出登录
  async function signOut() {
    await supabase.auth.signOut();
    user.value = null;
  }

  // 修改昵称
  async function updateNickname(newNickname) {
    const { data, error } = await supabase.auth.updateUser({
      data: { nickname: newNickname.trim() },
    });
    if (error) throw error;
    user.value = data.user;
  }

  /** 敏感操作前用当前密码重新登录，确认仍是本人 */
  async function reauthenticate(password) {
    const email = userEmail.value;
    if (!email) throw new Error("未登录");
    if (!password) throw new Error("请输入当前密码");
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (error) throw new Error("当前密码不正确");
  }

  // 修改密码（须先通过 reauthenticate）
  async function updatePassword(newPassword) {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw error;
  }

  /** 发送重置密码邮件 */
  async function requestPasswordReset(email) {
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: appUrl(),
    });
    if (error) throw error;
  }

  // 注销账号：调用 Edge Function 删除云端数据和 Auth 用户，然后清理本地数据
  async function deleteAccount() {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) throw new Error("未登录");

    const { error } = await supabase.functions.invoke("delete-account", {
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    if (error) throw error;

    // 清除本地所有族谱数据（避免注销后本地残留再被推回云端）
    Object.keys(localStorage)
      .filter((k) => k.startsWith("zu_pu_") || k === "tree-list")
      .forEach((k) => localStorage.removeItem(k));

    await supabase.auth.signOut();
    user.value = null;
  }

  return {
    user,
    loading,
    initialized,
    loading,
    initialized,
    isLoggedIn,
    userId,
    userEmail,
    nickname,
    syncStatus,
    syncError,
    lastSyncAt,
    setSyncing,
    setSyncSuccess,
    setSyncError,
    setSyncConflict,
    init,
    signIn,
    signUp,
    signOut,
    updateNickname,
    reauthenticate,
    updatePassword,
    requestPasswordReset,
    deleteAccount,
  };
});
