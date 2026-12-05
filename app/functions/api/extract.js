import { llmJSON, json, sha256, cached, rateLimit, readBody } from "../_lib.js";
import { EXTRACT_SYSTEM, extractUser } from "../_prompts.js";
import { verifyPlan } from "../../public/verify.js";

export async function onRequestPost({ request, env }) {
  let body;
  try { body = await readBody(request); } catch { return json({ error: "Could not read the request." }, 400); }
  const text = String(body.text || "").trim();
  if (text.length < 80) return json({ error: "That is too short to be discharge papers. Paste the whole page." }, 400);
  if (text.length > 30000) return json({ error: "That is longer than 30,000 characters. Split it into parts." }, 413);
  const key = `x4:${await sha256(text)}`;
  try {
    const raw = await cached(env, key, async () => {
      if (!(await rateLimit(env, request, "extract", 40))) throw Object.assign(new Error("Too many requests from this network. Try again in an hour."), { status: 429 });
      const t0 = Date.now();
      const { data, model } = await llmJSON(env, { system: EXTRACT_SYSTEM, user: extractUser(text), maxTokens: 8192 });
      return { data, model, ms: Date.now() - t0 };
    });
    // Verification always runs on the server against the exact text the user sent.
    const { plan, report } = verifyPlan(text, raw.data);
    return json({ plan, report, model: raw.model, ms: raw.ms, cached: !!raw.cached });
  } catch (e) {
    return json({ error: e.message, detail: e.detail }, e.status || 503);
  }
}
