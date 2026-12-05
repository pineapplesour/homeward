// Shared server helpers for Homeward's Pages Functions.
// LLM chain: Gemini API models (keys rotated) -> Cloudflare Workers AI fallback.
// Nothing the user sends is stored except a cache entry keyed by a SHA-256 hash of the text,
// holding the model's structured output (24 h), so repeated runs of the same papers are instant.

export const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemma-4-26b-a4b-it"];
export const WORKERS_AI_MODEL = "@cf/openai/gpt-oss-120b";

export const json = (obj, status = 200, extra = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra } });

export async function sha256(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function parseJSON(text) {
  let s = String(text || "").trim();
  s = s.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b < a) throw new Error("model did not return JSON");
  return JSON.parse(s.slice(a, b + 1));
}

async function withTimeout(p, ms) {
  let t;
  return Promise.race([p, new Promise((_, rej) => (t = setTimeout(() => rej(new Error("timeout")), ms)))]).finally(() => clearTimeout(t));
}

async function gemini(key, model, system, user, maxTokens) {
  const isGemma = model.startsWith("gemma");
  const body = {
    contents: [{ role: "user", parts: [{ text: isGemma ? `${system}\n\n${user}` : user }] }],
    generationConfig: { temperature: 0.1, maxOutputTokens: maxTokens, ...(isGemma ? {} : { responseMimeType: "application/json" }) },
    ...(isGemma ? {} : { systemInstruction: { parts: [{ text: system }] } }),
  };
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${model} ${r.status}`);
  const d = await r.json();
  const parts = d?.candidates?.[0]?.content?.parts || [];
  const text = parts.filter((p) => !p.thought).map((p) => p.text || "").join("");
  if (!text) throw new Error(`${model} empty`);
  return text;
}

// Returns { data, model }. Tries each model with up to 3 rotated keys, then Workers AI.
export async function llmJSON(env, { system, user, maxTokens = 4096, timeoutMs = 45000 }) {
  const keys = String(env.GEMINI_KEYS || "").split(",").map((k) => k.trim()).filter(Boolean);
  const errors = [];
  const start = Math.floor(Math.random() * Math.max(keys.length, 1));
  for (const model of GEMINI_MODELS) {
    for (let k = 0; k < Math.min(3, keys.length); k++) {
      const key = keys[(start + k) % keys.length];
      try {
        const text = await withTimeout(gemini(key, model, system, user, maxTokens), timeoutMs);
        return { data: parseJSON(text), model };
      } catch (e) {
        errors.push(String(e.message || e));
        if (!/429|503|timeout|500/.test(String(e.message))) break; // bad output: next model
      }
    }
  }
  if (env.AI) {
    try {
      const r = await withTimeout(env.AI.run(WORKERS_AI_MODEL, {
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        max_tokens: maxTokens, temperature: 0.1,
      }), timeoutMs);
      const text = r?.response ?? r?.choices?.[0]?.message?.content ?? r?.output_text ?? "";
      return { data: parseJSON(typeof text === "string" ? text : JSON.stringify(text)), model: WORKERS_AI_MODEL };
    } catch (e) { errors.push(String(e.message || e)); }
  }
  const err = new Error("All AI models are busy right now. Please try again in a minute.");
  err.detail = errors.slice(-6);
  throw err;
}

// Small per-IP limiter (KV, best effort). limit per hour per route.
export async function rateLimit(env, request, route, limit) {
  if (!env.CACHE) return true;
  const ip = request.headers.get("cf-connecting-ip") || "anon";
  const hour = Math.floor(Date.now() / 3600000);
  const k = `rl:${route}:${await sha256(ip)}:${hour}`;
  const n = Number((await env.CACHE.get(k)) || 0);
  if (n >= limit) return false;
  await env.CACHE.put(k, String(n + 1), { expirationTtl: 3700 });
  return true;
}

export async function cached(env, key, fn, ttl = 86400) {
  if (env.CACHE) {
    const hit = await env.CACHE.get(key, "json");
    if (hit) return { ...hit, cached: true };
  }
  const val = await fn();
  if (env.CACHE) await env.CACHE.put(key, JSON.stringify(val), { expirationTtl: ttl });
  return val;
}

export async function readBody(request, maxChars = 30000) {
  const raw = await request.text();
  if (raw.length > maxChars * 2) throw new Error("too large");
  return JSON.parse(raw || "{}");
}
