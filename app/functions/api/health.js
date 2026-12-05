import { json, GEMINI_MODELS, WORKERS_AI_MODEL } from "../_lib.js";
export const onRequestGet = ({ env }) => json({ ok: true, models: [...GEMINI_MODELS, WORKERS_AI_MODEL], keys: String(env.GEMINI_KEYS || "").split(",").filter(Boolean).length, cache: !!env.CACHE });
