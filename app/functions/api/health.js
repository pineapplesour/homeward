import { json, GEMINI_MODELS, WORKERS_AI_MODEL } from "../_lib.js";
export const onRequestGet = ({ env }) => json({ ok: true, models: [...GEMINI_MODELS, WORKERS_AI_MODEL], configured: !!env.GEMINI_KEYS, cache: !!env.CACHE });
