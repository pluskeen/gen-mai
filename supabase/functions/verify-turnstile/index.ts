// @ts-nocheck
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  let token: string;
  try {
    const body = await req.json();
    token = body?.token;
  } catch {
    return json({ error: "Invalid request body" }, 400);
  }

  if (!token) {
    return json({ error: "Missing turnstile token" }, 400);
  }

  const secret = Deno.env.get("TURNSTILE_SECRET_KEY");
  if (!secret) {
    return json({ error: "Server misconfiguration" }, 500);
  }

  const formData = new FormData();
  formData.append("secret", secret);
  formData.append("response", token);

  const cfRes = await fetch(
    "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    { method: "POST", body: formData },
  );
  const cfData = await cfRes.json();

  if (!cfData.success) {
    return json({ success: false, codes: cfData["error-codes"] ?? [] }, 400);
  }

  return json({ success: true });
});
