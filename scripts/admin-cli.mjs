#!/usr/bin/env node

import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { stdin as input, stdout as output } from "node:process";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";

const IDLE_TIMEOUT_MS = 15 * 60 * 1000;
const FUNCTION_NAME = "admin-delete-user";
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(SCRIPT_DIR, "..");
const ENV_CONFIG = {
  development: ".env.development",
  production: ".env.production",
};

const rl = createInterface({ input, output });

let appState = {
  supabaseUrl: String(process.env.VITE_SUPABASE_URL ?? "").trim(),
  anonKey: String(process.env.VITE_SUPABASE_ANON_KEY ?? "").trim(),
  selectedEnv: "",
  configSource: process.env.VITE_SUPABASE_URL ? "process.env" : "",
  supabase: null,
  session: null,
  lastActiveAt: 0,
};

function nowMs() {
  return Date.now();
}

function isUuid(value) {
  return UUID_RE.test(value);
}

function touch() {
  appState.lastActiveAt = nowMs();
}

async function ask(question, { required = true, defaultValue = "" } = {}) {
  const suffix = defaultValue ? ` (默认: ${defaultValue})` : "";
  while (true) {
    const raw = await rl.question(`${question}${suffix}: `);
    const value = String(raw ?? "").trim() || defaultValue;
    if (!required || value) {
      touch();
      return value;
    }
    console.log("输入不能为空，请重试。\n");
  }
}

async function askPassword(question) {
  return ask(question, { required: true });
}

function parseDotEnvFile(filePath) {
  const values = {};
  if (!existsSync(filePath)) {
    return values;
  }

  const lines = readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) continue;

    const key = trimmed.slice(0, eqIdx).trim();
    let value = trimmed.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }

  return values;
}

function setConnectionConfig({ supabaseUrl, anonKey, selectedEnv, configSource }) {
  appState.supabaseUrl = String(supabaseUrl ?? "").trim();
  appState.anonKey = String(anonKey ?? "").trim();
  appState.selectedEnv = selectedEnv;
  appState.configSource = configSource;
  appState.supabase = null;
  appState.session = null;
  appState.lastActiveAt = 0;
}

async function configureEnvironmentBeforeLogin() {
  console.log("\n请选择环境:");
  console.log("1) 开发环境 (.env.development)");
  console.log("2) 生产环境 (.env.production)");
  console.log("3) 手动输入");

  const choice = await ask("环境选项", { required: true });

  if (choice === "1" || choice === "2") {
    const envName = choice === "1" ? "development" : "production";
    const envFile = ENV_CONFIG[envName];
    const envPath = resolve(PROJECT_ROOT, envFile);
    const parsed = parseDotEnvFile(envPath);
    const supabaseUrl = String(parsed.VITE_SUPABASE_URL ?? "").trim();
    const anonKey = String(parsed.VITE_SUPABASE_ANON_KEY ?? "").trim();

    if (!supabaseUrl || !anonKey) {
      console.log(`未在 ${envFile} 读取到完整的 Supabase 配置，转为手动输入。`);
      await configureManualEnvironment(envName);
      return;
    }

    setConnectionConfig({
      supabaseUrl,
      anonKey,
      selectedEnv: envName,
      configSource: envFile,
    });
    console.log(`已加载 ${envFile}`);
    return;
  }

  if (choice === "3") {
    await configureManualEnvironment("manual");
    return;
  }

  console.log("无效选项，请输入 1/2/3。\n");
  await configureEnvironmentBeforeLogin();
}

async function configureManualEnvironment(selectedEnv = "manual") {
  const supabaseUrl = await ask("Supabase URL", {
    defaultValue: appState.supabaseUrl,
  });
  const anonKey = await ask("Supabase ANON KEY", {
    defaultValue: appState.anonKey,
  });

  setConnectionConfig({
    supabaseUrl,
    anonKey,
    selectedEnv,
    configSource: "manual-input",
  });
}

function sessionExpired() {
  if (!appState.session) return true;
  const expireAtSec = Number(appState.session.expires_at ?? 0);
  const expireAtMs = expireAtSec * 1000;
  if (!expireAtSec || nowMs() >= expireAtMs - 30_000) return true;
  if (nowMs() - appState.lastActiveAt > IDLE_TIMEOUT_MS) return true;
  return false;
}

function isLoggedIn() {
  if (!appState.session) return false;
  if (sessionExpired()) {
    appState.session = null;
    appState.lastActiveAt = 0;
    return false;
  }
  return true;
}

function requireSupabaseClient() {
  if (!appState.supabase) {
    throw new Error("Supabase 客户端未初始化");
  }
  return appState.supabase;
}

async function setupClientIfNeeded() {
  if (appState.supabase) return;

  if (!appState.supabaseUrl || !appState.anonKey) {
    await configureManualEnvironment("manual");
  }

  appState.supabase = createClient(appState.supabaseUrl, appState.anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

async function login() {
  await configureEnvironmentBeforeLogin();
  await setupClientIfNeeded();
  const supabase = requireSupabaseClient();

  const email = await ask("管理员邮箱");
  let password = "";
  while (!password) {
    try {
      password = await askPassword("管理员密码");
    } catch (err) {
      if (err instanceof Error && err.message === "输入不能为空") {
        console.log("输入不能为空，请重试。\n");
        continue;
      }
      throw err;
    }
  }

  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.session) {
    throw new Error(error?.message ?? "登录失败");
  }

  appState.session = data.session;
  touch();
  console.log(`当前环境: ${appState.selectedEnv || "manual"} (${appState.configSource || "manual-input"})`);
  console.log(`登录成功: ${data.user?.email ?? "(unknown)"}`);
}

async function ensureLogin() {
  if (!appState.session || sessionExpired()) {
    if (appState.session) {
      console.log("会话已过期或超时，需要重新登录。\n");
    }
    await login();
  }
}

async function confirmDangerousAction(targetUserId) {
  const text = await ask(
    `高危操作确认，请输入 DELETE ${targetUserId} 继续`,
    { required: true },
  );
  return text === `DELETE ${targetUserId}`;
}

async function callAdminDeleteFunction(payload) {
  await ensureLogin();
  const token = appState.session.access_token;
  const resp = await fetch(`${appState.supabaseUrl}/functions/v1/${FUNCTION_NAME}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const text = await resp.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = { raw: text };
  }

  if (!resp.ok) {
    throw new Error(`请求失败 ${resp.status}: ${JSON.stringify(body)}`);
  }
  return body;
}

async function handleDeleteUserAccount() {
  await ensureLogin();
  const targetUserId = await ask("目标用户 ID (UUID)");
  if (!isUuid(targetUserId)) {
    throw new Error("目标用户 ID 不是合法 UUID");
  }

  const ticketId = await ask("工单号 ticketId");
  const reason = await ask("操作原因 reason");

  const confirmed = await confirmDangerousAction(targetUserId);
  if (!confirmed) {
    console.log("已取消操作。\n");
    return;
  }

  const requestPayload = {
    requestId: crypto.randomUUID(),
    requestTimestamp: Math.floor(Date.now() / 1000),
    targetUserId,
    ticketId,
    reason,
  };

  const result = await callAdminDeleteFunction(requestPayload);
  console.log("删除成功", result);
}

async function logout() {
  if (!appState.supabase || !appState.session) {
    console.log("当前未登录。\n");
    return;
  }
  await appState.supabase.auth.signOut();
  appState.session = null;
  appState.lastActiveAt = 0;
  console.log("已退出管理员会话。\n");
}

function getEnvironmentLabel() {
  if (appState.selectedEnv === "development") return "开发环境";
  if (appState.selectedEnv === "production") return "生产环境";
  return "手动环境";
}

async function showMenu() {
  if (!isLoggedIn()) {
    console.log("\n管理员 CLI (未登录)");
    console.log("1) 登录");
    console.log("2) 结束\n");
    return {
      loggedIn: false,
      choice: await ask("请选择功能", { required: true }),
    };
  }

  console.log(`\n管理员 CLI (${getEnvironmentLabel()}，已登录)`);
  console.log("1) 删除用户账号及数据");
  console.log("2) 退出登录");
  console.log("3) 结束\n");
  return {
    loggedIn: true,
    choice: await ask("请选择功能", { required: true }),
  };
}

async function main() {
  console.log("管理员操作工具");
  console.log(`会话空闲超时: ${Math.floor(IDLE_TIMEOUT_MS / 60000)} 分钟\n`);

  while (true) {
    try {
      const { loggedIn, choice } = await showMenu();

      if (!loggedIn) {
        if (choice === "1") {
          await login();
        } else if (choice === "2") {
          break;
        } else {
          console.log("无效选项，请输入 1/2。\n");
        }
        continue;
      }

      if (choice === "1") {
        await handleDeleteUserAccount();
      } else if (choice === "2") {
        await logout();
      } else if (choice === "3") {
        break;
      } else {
        console.log("无效选项，请输入 1/2/3。\n");
      }
    } catch (err) {
      console.error("操作失败", err instanceof Error ? err.message : err);
      console.log("");
    }
  }

  await logout();
  rl.close();
}

main().catch((err) => {
  console.error("执行异常", err instanceof Error ? err.message : err);
  rl.close();
  process.exit(1);
});
