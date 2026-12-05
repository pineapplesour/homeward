import { llmJSON, json, rateLimit, readBody } from "../_lib.js";
import { ASK_SYSTEM, askUser } from "../_prompts.js";
import { locate, numbersOf } from "../../public/verify.js";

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
    // Every number in the answer must be in the quoted lines (or the question); otherwise only the lines are shown.
    let numbersChecked = true;
    if (answered) {
      const have = new Set(numbersOf(located.map((l) => text.slice(l.start, l.end)).join(" ") + " " + q));
      const bad = numbersOf(answer).filter((n) => n !== 911 && n !== 0 && !have.has(n));
      if (bad.length) { numbersChecked = false; answer = "Here is what your papers say about this (the AI's wording had a number that is not in these lines, so it is not shown):"; }
      // a flat "yes" or "no" needs a line that itself allows or forbids something; otherwise only the lines are shown
      const lines = located.map((l) => text.slice(l.start, l.end)).join(" ");
      if (numbersChecked && /^\s*(yes|no)\b/i.test(answer) && !/\b(no|not|don'?t|never|avoid|only|may|can|okay|ok|allowed|until|unless|do not|should|stop|stopped|hold|resume|limit)\b/i.test(lines)) {
        answer = "Your papers have this line, but they don't clearly answer yes or no. Ask your care team:";
      }
    }
    return json({ answered, answer, source: located, emergency: !!data.emergency, model, grounded: located.length, numbersChecked });
  } catch (e) { return json({ error: e.message }, 503); }
}
