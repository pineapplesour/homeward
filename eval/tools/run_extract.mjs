// usage: node eval/tools/run_extract.mjs <note.txt> [model]  -> prints JSON {raw, plan, report, model, ms}
// Calls the same prompts and verifier as the deployed API, directly against the Gemini API.
import fs from "node:fs";
import { llmJSON, GEMINI_MODELS } from "../../app/functions/_lib.js";
import { EXTRACT_SYSTEM, extractUser } from "../../app/functions/_prompts.js";
import { verifyPlan } from "../../app/public/verify.js";
const [file, model] = process.argv.slice(2);
const text = fs.readFileSync(file, "utf8");
if (model) { GEMINI_MODELS.length = 0; GEMINI_MODELS.push(model); }
const env = { GEMINI_KEYS: process.env.GEMINI_KEYS };
const t0 = Date.now();
const { data, model: used } = await llmJSON(env, { system: EXTRACT_SYSTEM, user: extractUser(text), maxTokens: 8192, timeoutMs: 90000 });
const { plan, report } = verifyPlan(text, data);
console.log(JSON.stringify({ model: used, ms: Date.now() - t0, raw: data, plan, report }));
