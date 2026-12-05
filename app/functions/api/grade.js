import { llmJSON, json, rateLimit, readBody } from "../_lib.js";
import { GRADE_SYSTEM, gradeUser } from "../_prompts.js";

export async function onRequestPost({ request, env }) {
  let b;
  try { b = await readBody(request, 6000); } catch { return json({ error: "Could not read the request." }, 400); }
  const question = String(b.question || "").slice(0, 400);
  const facts = (Array.isArray(b.facts) ? b.facts : []).map((f) => String(f).slice(0, 400)).slice(0, 8);
  const answer = String(b.answer || "").slice(0, 1500).trim();
  if (!question || !facts.length) return json({ error: "Missing question." }, 400);
  if (!answer) return json({ verdict: "missed", feedback: "No answer yet. Try saying it in your own words, even a few words is fine.", missing: [] });
  if (!(await rateLimit(env, request, "grade", 200))) return json({ error: "Too many requests. Try again later." }, 429);
  try {
    const { data, model } = await llmJSON(env, { system: GRADE_SYSTEM, user: gradeUser({ question, facts, answer }), maxTokens: 800, timeoutMs: 25000 });
    const verdict = ["got_it", "partly", "missed"].includes(data.verdict) ? data.verdict : "partly";
    return json({ verdict, feedback: String(data.feedback || ""), missing: Array.isArray(data.missing) ? data.missing.slice(0, 5) : [], model });
  } catch (e) { return json({ error: e.message }, 503); }
}
