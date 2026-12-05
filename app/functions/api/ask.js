import { llmJSON, json, rateLimit, readBody } from "../_lib.js";
import { ASK_SYSTEM, askUser } from "../_prompts.js";
import { locate } from "../../public/verify.js";

export async function onRequestPost({ request, env }) {
  let b;
  try { b = await readBody(request); } catch { return json({ error: "Could not read the request." }, 400); }
  const text = String(b.text || "").slice(0, 30000);
  const q = String(b.question || "").slice(0, 500).trim();
  if (!text || !q) return json({ error: "Missing question." }, 400);
  if (!(await rateLimit(env, request, "ask", 120))) return json({ error: "Too many requests. Try again later." }, 429);
  try {
    // Quotes shortened with "..." are split and each piece must be found.
    const findAll = (d) => (Array.isArray(d.quotes) ? d.quotes : []).filter(Boolean)
      .flatMap((qq) => String(qq).split(/\.\.\.|…/)).map((x) => x.trim()).filter((x) => x.length >= 8)
      .map((qq) => locate(text, qq)).filter(Boolean);
    let { data, model } = await llmJSON(env, { system: ASK_SYSTEM, user: askUser(text, q), maxTokens: 1200, timeoutMs: 30000 });
    let located = findAll(data);
    if (data.answered && !located.length) {
      // one retry, telling the model its quote was not found verbatim
      const again = await llmJSON(env, { system: ASK_SYSTEM, user: askUser(text, q) + "\n\nYour previous quote was not found word-for-word in the papers. Copy one short exact sentence.", maxTokens: 1200, timeoutMs: 30000 });
      ({ data, model } = again);
      located = findAll(data);
    }
    // An "answered" reply must be backed by at least one real quote; otherwise it is downgraded.
    let answered = !!data.answered && located.length > 0;
    let answer = String(data.answer || "");
    if (data.answered && !located.length) answer = "I could not find this in your papers, so I won't guess. Please ask your care team.";
    return json({ answered, answer, source: located, emergency: !!data.emergency, model, grounded: located.length });
  } catch (e) { return json({ error: e.message }, 503); }
}
