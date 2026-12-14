import { ref } from "vue";

const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY ?? "";
/** 未配置 Site Key（本地自测常见）时整体跳过人机校验，UI 也不再留空位 */
const TURNSTILE_ENABLED = Boolean(TURNSTILE_SITE_KEY);

/** Cloudflare Turnstile 人机校验的脚本加载/挂载/重置/校验，与登录表单状态解耦以便独立复用 */
export function useTurnstile() {
  const turnstileContainer = ref(null);
  const turnstileToken = ref("");
  let turnstileWidgetId = null;

  function loadScript() {
    if (document.getElementById("cf-turnstile-script")) return;
    const s = document.createElement("script");
    s.id = "cf-turnstile-script";
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    document.head.appendChild(s);
  }

  function mount() {
    if (!TURNSTILE_ENABLED || !turnstileContainer.value) return;
    loadScript();
    const doRender = () => {
      if (!window.turnstile) {
        setTimeout(doRender, 100);
        return;
      }
      if (turnstileWidgetId !== null) return;
      turnstileWidgetId = window.turnstile.render(turnstileContainer.value, {
        sitekey: TURNSTILE_SITE_KEY,
        theme: "light",
        callback: (token) => {
          turnstileToken.value = token;
        },
        "expired-callback": () => {
          turnstileToken.value = "";
        },
        "error-callback": () => {
          turnstileToken.value = "";
        },
      });
    };
    doRender();
  }

  function reset() {
    if (turnstileWidgetId !== null && window.turnstile) {
      window.turnstile.reset(turnstileWidgetId);
    }
    turnstileToken.value = "";
  }

  function remove() {
    if (turnstileWidgetId !== null && window.turnstile) {
      window.turnstile.remove(turnstileWidgetId);
      turnstileWidgetId = null;
    }
    turnstileToken.value = "";
  }

  async function verify() {
    if (!TURNSTILE_ENABLED) return; // 未配置时跳过校验（开发环境）
    if (!turnstileToken.value) throw new Error("请完成人机验证");
    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
    const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    const res = await fetch(`${supabaseUrl}/functions/v1/verify-turnstile`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: publishableKey },
      body: JSON.stringify({ token: turnstileToken.value }),
    });
    if (!res.ok) throw new Error("人机验证失败，请重试");
  }

  return { turnstileContainer, enabled: TURNSTILE_ENABLED, mount, reset, remove, verify };
}
