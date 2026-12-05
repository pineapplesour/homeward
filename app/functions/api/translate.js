import { llmJSON, json, sha256, cached, rateLimit, readBody } from "../_lib.js";
import { TRANSLATE_SYSTEM } from "../_prompts.js";

const LANGS = { es: "Spanish", ko: "Korean", zh: "Simplified Chinese", vi: "Vietnamese", tl: "Tagalog", ar: "Arabic", fr: "French", ru: "Russian", ht: "Haitian Creole", pt: "Portuguese" };

export async function onRequestPost({ request, env }) {
  let b;
  try { b = await readBody(request, 40000); } catch { return json({ error: "Could not read the request." }, 400); }
  const lang = LANGS[b.lang];
  if (!lang || !b.strings || typeof b.strings !== "object") return json({ error: "Unsupported language." }, 400);
  const payload = JSON.stringify(b.strings);
  const key = `tr1:${b.lang}:${await sha256(payload)}`;
  try {
    const out = await cached(env, key, async () => {
      if (!(await rateLimit(env, request, "translate", 60))) throw Object.assign(new Error("Too many requests. Try again later."), { status: 429 });
      const { data, model } = await llmJSON(env, { system: TRANSLATE_SYSTEM, user: `Target language: ${lang}\nJSON:\n${payload}`, maxTokens: 8192 });
      return { strings: data, model };
    });
    return json(out);
  } catch (e) { return json({ error: e.message }, e.status || 503); }
}
