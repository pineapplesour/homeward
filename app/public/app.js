import { redact } from "./redact.js";
import { verifyPlan } from "./verify.js";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const SAMPLES = [
  { id: "01-heart-failure", tag: "Adult", title: "Heart failure", sub: "New water pill, daily weights, 6 medicines" },
  { id: "02-appendectomy", tag: "Surgery", title: "Appendix removed", sub: "Wound care, pain medicine, lifting limits" },
  { id: "03-pediatric-asthma", tag: "Child", title: "Child's asthma attack", sub: "Inhaler schedule for a parent to follow" },
  { id: "04-chf-metformin-hold", tag: "Tricky", title: "A medicine on hold", sub: "Old vs new doses, a held drug, dates with no year" },
];

const state = {
  text: "",          // text that was sent (after redaction)
  plan: null,
  report: null,
  meta: null,
  tab: "today",
  lang: "en",
  tr: null,          // translated strings map (path -> text)
  quiz: null,
  docKey: "",
  sampleId: null,
};

/* ---------- navigation ---------- */
function show(id) {
  $$(".screen").forEach((s) => (s.hidden = s.id !== `s-${id}`));
  $("#topnav").hidden = id !== "plan";
  window.scrollTo({ top: 0 });
}
document.addEventListener("click", (e) => {
  const g = e.target.closest("[data-go]");
  if (!g) return;
  e.preventDefault();
  if (g.dataset.go === "input") { openInput(g.dataset.mode || "paste"); return; }
  if (g.dataset.go === "home") { history.replaceState(null, "", location.pathname); show("home"); }
});

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("on");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove("on"), 2600);
}

/* ---------- home ---------- */
$("#samples").innerHTML = SAMPLES.map((s) => `<button class="sample" data-sample="${s.id}" type="button"><span class="tag">${s.tag}</span><b>${s.title}</b><small>${s.sub}</small></button>`).join("");
$("#samples").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-sample]");
  if (!b) return;
  const id = b.dataset.sample;
  const text = await (await fetch(`samples/${id}.txt`)).text();
  state.sampleId = id;
  run(text, { sample: id });
});

/* ---------- input ---------- */
function openInput(mode) {
  show("input");
  setMode(mode);
}
function setMode(mode) {
  $$(".seg button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.mode === mode)));
  $("#photo-box").hidden = mode !== "photo";
  $("#paste-box").hidden = mode !== "paste" && !$("#paper").value;
}
$$(".seg button").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
const paper = $("#paper");
paper.addEventListener("input", () => {
  const n = paper.value.trim().length;
  $("#chars").textContent = n ? `${n.toLocaleString()} characters` : "";
  $("#btn-build").disabled = n < 80;
});
$("#btn-build").addEventListener("click", () => { state.sampleId = null; run(paper.value, {}); });

let tesseract = null;
$("#file").addEventListener("change", async (e) => {
  const files = [...e.target.files];
  if (!files.length) return;
  const st = $("#ocr-status");
  try {
    st.textContent = "Loading the text reader (about 10 MB, first time only)…";
    if (!tesseract) {
      await new Promise((res, rej) => {
        const s = document.createElement("script");
        s.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
        s.onload = res; s.onerror = () => rej(new Error("Could not load the text reader."));
        document.head.appendChild(s);
      });
      tesseract = await window.Tesseract.createWorker("eng", 1, {
        logger: (m) => { if (m.status === "recognizing text") st.textContent = `Reading page… ${Math.round(m.progress * 100)}%`; },
      });
    }
    let all = "";
    for (let i = 0; i < files.length; i++) {
      st.textContent = `Reading page ${i + 1} of ${files.length}…`;
      const { data } = await tesseract.recognize(files[i]);
      all += (all ? "\n\n" : "") + data.text;
    }
    paper.value = all.trim();
    paper.dispatchEvent(new Event("input"));
    $("#paste-box").hidden = false;
    st.textContent = `Done. Please check the text below and fix anything the reader got wrong, especially doses.`;
    paper.focus();
  } catch (err) {
    st.textContent = `${err.message} You can paste the text instead.`;
  }
});

/* ---------- run ---------- */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function step(k, cls) { const li = $(`#steps [data-k="${k}"]`); if (li) li.className = cls; }

async function run(raw, { sample }) {
  show("work");
  $$("#steps li").forEach((li) => (li.className = ""));
  $("#work-title").textContent = "Reading your papers";
  $("#work-hint").textContent = "This usually takes 5 to 20 seconds.";
  step("hide", "on");
  const doRedact = sample ? true : $("#redact").checked;
  const r = doRedact ? redact(raw) : { text: raw, count: 0 };
  await sleep(350);
  step("hide", "done");
  $(`#steps [data-k="hide"]`).textContent = r.count ? `Hid ${r.count} personal detail${r.count > 1 ? "s" : ""} before sending` : doRedact ? "No personal details found to hide" : "Personal details not hidden (you turned this off)";
  step("read", "on");
  let res;
  try {
    const resp = await fetch("api/extract", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: r.text }) });
    res = await resp.json();
    if (!resp.ok) throw new Error(res.error || "Something went wrong.");
  } catch (err) {
    // Samples have a saved result so the demo still works if every AI model is busy.
    if (sample) {
      try {
        res = await (await fetch(`samples/${sample}.result.json`)).json();
        res.saved = true;
      } catch { /* fall through */ }
    }
    if (!res || res.error) {
      $("#work-title").textContent = "We couldn't read that just now";
      $("#work-hint").innerHTML = `${esc(err.message)}<br><br><button class="cta secondary" data-go="home" type="button">Back</button>`;
      $(".spinner").hidden = true;
      return;
    }
  }
  step("read", "done");
  step("check", "on");
  await sleep(400);
  step("check", "done");
  await sleep(250);
  $(".spinner").hidden = false;
  state.text = r.text;
  state.redactCount = r.count;
  state.plan = res.plan;
  state.report = res.report;
  state.meta = { model: res.model, ms: res.ms, cached: res.cached, saved: res.saved };
  state.docKey = await hash(r.text);
  state.tr = null;
  state.lang = "en";
  $("#lang").value = "en";
  state.quiz = null;
  state.tab = "today";
  renderPlan();
  show("plan");
  history.replaceState(null, "", sample ? `#sample=${sample}` : "#plan");
}

async function hash(s) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].slice(0, 8).map((x) => x.toString(16).padStart(2, "0")).join("");
}

/* ---------- translation helpers ---------- */
// Every displayed AI string has a path like "medications.0.how_plain"; T() returns the translation if any.
function T(path, fallback) { return (state.tr && state.tr[path]) || fallback || ""; }
function collectStrings() {
  const p = state.plan, out = {};
  const add = (k, v) => { if (v) out[k] = v; };
  add("summary_plain", p.summary_plain);
  p.medications.forEach((m, i) => { add(`medications.${i}.how_plain`, m.how_plain); add(`medications.${i}.purpose_plain`, m.purpose_plain); add(`medications.${i}.change_plain`, m.change_plain); });
  p.followups.forEach((f, i) => { add(`followups.${i}.why_plain`, f.why_plain); add(`followups.${i}.with`, f.with); });
  p.warning_911.forEach((w, i) => add(`warning_911.${i}.sign_plain`, w.sign_plain));
  p.warning_call.forEach((w, i) => add(`warning_call.${i}.sign_plain`, w.sign_plain));
  p.dos.forEach((d, i) => add(`dos.${i}.plain`, d.plain));
  p.donts.forEach((d, i) => add(`donts.${i}.plain`, d.plain));
  (p.unclear || []).forEach((u, i) => add(`unclear.${i}.question`, u.question));
  return out;
}
$("#lang").addEventListener("change", async (e) => {
  const lang = e.target.value;
  state.lang = lang;
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  if (lang === "en") { state.tr = null; renderPlan(); return; }
  toast("Translating…");
  try {
    const r = await fetch("api/translate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lang, strings: collectStrings() }) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error);
    // Keep a translated sentence only if it has exactly the same numbers as the English one.
    const src = collectStrings(), nums = (x) => (String(x).match(/\d+(?:[.,]\d+)?/g) || []).sort().join(" ");
    let kept = 0, back = 0;
    state.tr = {};
    for (const [k, v] of Object.entries(d.strings || {})) {
      if (src[k] && nums(src[k]) === nums(v)) { state.tr[k] = v; kept++; } else back++;
    }
    renderPlan();
    toast(back ? `Translated ${kept} lines. ${back} stayed in English because a number changed in translation.` : "Translated. Every number was checked to be unchanged.");
  } catch (err) {
    toast(err.message || "Translation failed.");
    e.target.value = "en"; state.lang = "en";
  }
});

/* ---------- plan rendering ---------- */
const SLOTS = [
  { k: "morning", label: "Morning", ico: "🌅", time: "08:00" },
  { k: "noon", label: "Midday", ico: "☀️", time: "12:00" },
  { k: "evening", label: "Evening", ico: "🌇", time: "18:00" },
  { k: "bedtime", label: "Bedtime", ico: "🌙", time: "21:00" },
];
const STATUS = { new: "New", changed: "Changed", continue: "Keep taking", stop: "Stop", hold: "On hold" };
const checks = (m) => m.checks || [];
const trimBadge = (m) => (m.dose_trimmed ? '<span class="badge warn" title="The AI added how many tablets to take, but your papers do not say it, so it was removed.">how many: see papers</span>' : "");
const scheduled = (m) => !m.prn && !["stop", "hold"].includes(m.status) && !checks(m).includes("timing") && !checks(m).includes("time_unspecified") && (m.times_of_day || []).length;

function srcBtn(item, label = "See in my papers") {
  if (!item.source || !item.source.length) return "";
  const s = item.source[0];
  return `<button class="src" data-src="${s.start}:${s.end}" type="button">${label} ›</button>`;
}

function renderPlan() {
  const p = state.plan, r = state.report;
  const meds = p.medications;
  const nNew = meds.filter((m) => m.status === "new").length;
  const nChanged = meds.filter((m) => m.status === "changed").length;
  const nStop = meds.filter((m) => m.status === "stop").length;
  const nHold = meds.filter((m) => m.status === "hold").length;
  $("#sum-who").textContent = state.sampleId ? "Example papers (fictional patient)" : "Your plan";
  $("#sum-title").textContent = headline(nNew, nChanged, nStop, nHold);
  $("#sum-text").textContent = T("summary_plain", p.summary_plain);
  $("#kpis").innerHTML = [
    [meds.filter((m) => !["stop", "hold"].includes(m.status)).length, "medicines to take"],
    [nStop + nHold, nHold ? "to stop or hold" : "to stop"],
    [p.followups.length, "appointments"],
    [p.warning_911.length + p.warning_call.length, "warning signs", "red"],
  ].map(([n, l, c]) => `<div class="kpi ${c || ""}"><b>${n}</b><span>${l}</span></div>`).join("");
  const dropped = r.dropped;
  const trust = $("#trust");
  const flagged = r.flagged || 0;
  trust.className = `trust${dropped || flagged ? " warn" : ""}`;
  trust.innerHTML = dropped
    ? `⚠️ ${r.verified} of ${r.total} items were matched to a line in your papers. ${dropped} could not be checked and are not shown.${flagged ? ` ${flagged} need a check.` : ""} See why ›`
    : flagged
      ? `✅ All ${r.verified} items were matched to a line in your papers. Names, doses, dates and phones were checked against those lines. ⚠️ ${flagged} need a check (time or status). See why ›`
      : `✅ All ${r.verified} items were matched to a line in your papers. Names, doses, dates, phones, times and status were checked against those lines. How this works ›`;
  trust.insertAdjacentHTML("beforeend", `<small class="trust-note">The plain-language wording is not checked, and Homeward can still miss something. Your papers and your care team come first.</small>`);
  // medicines the checker could not confirm are not dropped silently: they are named here
  const lostMeds = r.unverified.filter((u) => u.kind === "medications").map((u) => u.item.name_as_written || u.item.name).filter(Boolean);
  const lost = $("#lost");
  if (lost) lost.innerHTML = lostMeds.length ? `<b>⚠️ Homeward could not check ${lostMeds.length === 1 ? "1 medicine" : `${lostMeds.length} medicines`}: ${lostMeds.map(esc).join(", ")}.</b> ${lostMeds.length === 1 ? "It is" : "They are"} not on this plan. Read ${lostMeds.length === 1 ? "it" : "them"} in your papers and ask your nurse before you leave.` : "";
  if (lost) lost.hidden = !lostMeds.length;
  $("#doc-text").innerHTML = docHTML(state.text);
  $("#doc-note").textContent = state.redactCount ? `${state.redactCount} personal details hidden` : "";
  $$("#tabs button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === state.tab)));
  renderTab();
}

function headline(nNew, nChanged, nStop, nHold) {
  const parts = [];
  if (nHold) parts.push(`${nHold} on hold`);
  if (nNew) parts.push(`${nNew} new medicine${nNew > 1 ? "s" : ""}`);
  if (nChanged) parts.push(`${nChanged} changed`);
  if (nStop) parts.push(`${nStop} to stop`);
  return parts.length ? `${parts.join(", ")}. Here is your plan.` : "Here is your plan.";
}

function docHTML(text) {
  return esc(text).replace(/\[hidden\]/g, '<span class="redacted">[hidden]</span>');
}

// larger text, remembered on this device
const setBig = (on) => { document.documentElement.classList.toggle("big", on); $("#btn-big").setAttribute("aria-pressed", String(on)); try { localStorage.setItem("hw-big", on ? "1" : ""); } catch {} };
$("#btn-big").addEventListener("click", () => setBig(!document.documentElement.classList.contains("big")));
try { if (localStorage.getItem("hw-big")) setBig(true); } catch {}
$("#tabs").addEventListener("scroll", (e) => e.currentTarget.classList.toggle("end", e.currentTarget.scrollLeft + e.currentTarget.clientWidth >= e.currentTarget.scrollWidth - 4));
$("#tabs").addEventListener("click", (e) => {
  const b = e.target.closest("[data-tab]");
  if (!b) return;
  state.tab = b.dataset.tab;
  $$("#tabs button").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
  const tb = $("#tabs"); tb.scrollTo({ left: Math.max(0, b.offsetLeft - tb.clientWidth / 2 + b.offsetWidth / 2), behavior: "smooth" });
  renderTab();
});

function renderTab() {
  const el = $("#panel");
  const f = { today: tabToday, meds: tabMeds, warn: tabWarn, visits: tabVisits, dodont: tabDoDont, check: tabCheck, ask: tabAsk }[state.tab];
  el.innerHTML = f();
  if (state.tab === "check") bindQuiz();
  if (state.tab === "ask") bindAsk();
  if (state.tab === "today") bindToday();
}

function unclearHTML() {
  const u = state.plan.unclear || [];
  if (!u.length) return "";
  return `<div class="unclear"><h3>❓ Ask before you leave</h3><ul>${u.map((x, i) => `<li>${esc(T(`unclear.${i}.question`, x.question))} ${srcBtn(x, "See")}</li>`).join("")}</ul></div>`;
}

function takenKey() { return `hw:${state.docKey}:${new Date().toISOString().slice(0, 10)}`; }
function getTaken() { try { return JSON.parse(localStorage.getItem(takenKey()) || "{}"); } catch { return {}; } }

// a dose rule copied word for word from the papers ("Hold dose if heart rate under 55")
const holdRule = (m) => (m.hold_rule ? `<div class="s rule">⚠️ Your papers say: “${esc(m.hold_rule)}”</div>` : "");
const fromPapers = (m) => (checks(m).includes("status_from_papers") ? '<span class="badge gen" title="The AI said on hold; your papers state this status, so it is used.">status from your papers</span>' : "");
function medRow(m, ico = "💊", extra = "") {
  return `<div class="row"><span class="ico">${ico}</span><div class="body"><div class="t">${esc(cap(m.name))} ${esc(m.dose)}${trimBadge(m)}${extra}</div><div class="s">${esc(T(`medications.${m.i}.how_plain`, m.how_plain))}</div>${holdRule(m)}<div class="q">${srcBtn(m)}</div></div></div>`;
}
function tabToday() {
  const meds = state.plan.medications.map((m, i) => ({ ...m, i }));
  const active = meds.filter((m) => !["stop", "hold"].includes(m.status));
  const taken = getTaken();
  const date = new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  let html = `<p class="hint">${esc(date)} · Tap the circle when you take a dose. Saved only on this device. Only times written in your papers are placed here.</p>`;
  for (const s of SLOTS) {
    const list = active.filter((m) => scheduled(m) && m.times_of_day.includes(s.k));
    if (!list.length) continue;
    html += `<div class="group"><h3>${s.ico} ${s.label}</h3>${list.map((m) => {
      const id = `${s.k}:${m.i}`;
      const on = !!taken[id];
      return `<div class="row${on ? " taken" : ""}"><button class="check" data-take="${id}" aria-pressed="${on}" aria-label="Mark ${esc(m.name)} as taken" type="button">${on ? "✓" : ""}</button>
      <div class="body"><div class="t">${esc(cap(m.name))} ${esc(m.dose)}${trimBadge(m)}${m.status === "new" || m.status === "changed" ? `<span class="badge ${m.status}">${STATUS[m.status]}</span>` : ""}${checks(m).includes("status") ? '<span class="badge warn">status unclear</span>' : ""}</div>
      <div class="s">${esc(T(`medications.${m.i}.how_plain`, m.how_plain))}</div>${holdRule(m)}<div class="q">${srcBtn(m)}</div></div></div>`;
    }).join("")}</div>`;
  }
  const unsure = active.filter((m) => !m.prn && checks(m).includes("timing"));
  if (unsure.length) html += `<div class="group"><h3>⚠️ Check the time with your papers</h3><p class="hint">The AI's times did not match the words in your papers, so these are not placed on the schedule.</p>${unsure.map((m) => medRow(m, "⚠️")).join("")}</div>`;
  const noTime = active.filter((m) => !m.prn && !scheduled(m) && !checks(m).includes("timing"));
  if (noTime.length) html += `<div class="group"><h3>🕒 Your papers don't say what time</h3><p class="hint">Ask your nurse or pharmacist which time of day is best.</p>${noTime.map((m) => medRow(m, "🕒")).join("")}</div>`;
  const prn = active.filter((m) => m.prn);
  if (prn.length) html += `<div class="group"><h3>💊 Only if you need it</h3>${prn.map((m) => medRow(m)).join("")}</div>`;
  const hold = meds.filter((m) => m.status === "hold");
  if (hold.length) html += `<div class="group"><h3>⏸️ On hold: don't take for now</h3>${hold.map((m) => medRow(m, "⏸️", '<span class="badge hold">On hold</span>')).join("")}</div>`;
  const stop = meds.filter((m) => m.status === "stop");
  if (stop.length) html += `<div class="group"><h3>⛔ Do not take any more</h3>${stop.map((m) => `<div class="row"><span class="ico" style="background:var(--red50)">⛔</span><div class="body"><div class="t">${esc(cap(m.name))}<span class="badge stop">Stop</span></div><div class="s">${esc(T(`medications.${m.i}.change_plain`, m.change_plain) || T(`medications.${m.i}.how_plain`, m.how_plain))}</div><div class="q">${srcBtn(m)}</div></div></div>`).join("")}</div>`;
  if (!meds.length) html += `<div class="empty">No medicines were found in these papers.</div>`;
  return unclearHTML() + html;
}
function bindToday() {
  $$("[data-take]").forEach((b) => b.addEventListener("click", () => {
    const t = getTaken();
    t[b.dataset.take] = !t[b.dataset.take];
    localStorage.setItem(takenKey(), JSON.stringify(t));
    renderTab();
  }));
}
const cap = (s) => String(s || "").replace(/^./, (c) => c.toUpperCase());

function tabMeds() {
  const meds = state.plan.medications.map((m, i) => ({ ...m, i }));
  if (!meds.length) return `<div class="empty">No medicines were found in these papers.</div>`;
  const order = ["new", "changed", "hold", "stop", "continue"];
  const groups = { new: "New medicines", changed: "Changed", hold: "On hold: don't take for now", stop: "Stop taking", continue: "Keep taking as before" };
  return order.map((st) => {
    const list = meds.filter((m) => m.status === st);
    if (!list.length) return "";
    return `<div class="group"><h3>${groups[st]}</h3>${list.map((m) => `<div class="row"><span class="ico"${st === "stop" ? ' style="background:var(--red50)"' : ""}>${st === "stop" ? "⛔" : "💊"}</span><div class="body">
      <div class="t">${esc(cap(m.name))} ${esc(m.dose)}${trimBadge(m)}<span class="badge ${m.status}">${STATUS[m.status]}</span>${m.prn ? '<span class="badge prn">As needed</span>' : ""}${checks(m).includes("status") ? '<span class="badge warn">status unclear</span>' : ""}${checks(m).includes("timing") ? '<span class="badge warn">time unclear</span>' : ""}${fromPapers(m)}</div>
      ${m.name_as_written && normalizeName(m.name_as_written) !== normalizeName(m.name) ? `<div class="s">Written as “${esc(m.name_as_written)}”</div>` : ""}
      <div class="s">${esc(T(`medications.${m.i}.how_plain`, m.how_plain))}</div>${holdRule(m)}
      ${m.change_plain ? `<div class="s"><b>What changed:</b> ${esc(T(`medications.${m.i}.change_plain`, m.change_plain))}</div>` : ""}
      ${m.purpose_plain ? `<div class="s"><b>For:</b> ${esc(T(`medications.${m.i}.purpose_plain`, m.purpose_plain))}${m.purpose_from_papers === false ? '<span class="badge gen" title="Your papers do not say what this is for. This is general information.">general info</span>' : ""}</div>` : ""}
      <div class="q">${srcBtn(m)}</div></div></div>`).join("")}</div>`;
  }).join("");
}
const normalizeName = (s) => String(s).toLowerCase().replace(/[^a-z]/g, "");

function telLink(phone, cls, label) {
  const d = String(phone || "").replace(/[^\d+]/g, "");
  return d.length >= 7 ? `<a class="callbtn ${cls}" href="tel:${d}">📞 ${label} ${esc(phone)}</a>` : "";
}
function firstPhone() {
  const f = state.plan.warning_call.find((w) => w.phone) || state.plan.followups.find((x) => x.phone);
  return f ? f.phone : "";
}

function tabWarn() {
  const p = state.plan;
  let h = "";
  if (p.warning_911.length) h += `<div class="alert red"><h3>🚨 Call 911 now if</h3><ul>${p.warning_911.map((w, i) => `<li>${esc(T(`warning_911.${i}.sign_plain`, w.sign_plain))} ${srcBtn(w, "See")}</li>`).join("")}</ul><a class="callbtn" href="tel:911">📞 Call 911</a></div>`;
  if (p.warning_call.length) h += `<div class="alert amber"><h3>📞 Call your care team today if</h3><ul>${p.warning_call.map((w, i) => `<li>${esc(T(`warning_call.${i}.sign_plain`, w.sign_plain))} ${srcBtn(w, "See")}</li>`).join("")}</ul>${telLink(firstPhone(), "amber", "Call")}</div>`;
  if (!h) h = `<div class="empty">These papers do not list warning signs. Ask your nurse: “Which symptoms mean I should call, and which mean I should go to the emergency room?”</div>`;
  return h;
}

function tabVisits() {
  const f = state.plan.followups.map((x, i) => ({ ...x, i }));
  if (!f.length) return `<div class="empty">No follow-up appointments were found. Ask your nurse who you should see next and when.</div>`;
  return `<div class="group">${f.map((x) => `<div class="row"><span class="ico">🗓️</span><div class="body">
    <div class="t">${esc(T(`followups.${x.i}.with`, x.with))}</div>
    <div class="s">${x.date ? esc(fmtDate(x.date, checks(x).includes("date_year"))) : "Date not set yet"}${checks(x).includes("date_year") ? '<span class="badge warn">year not in papers</span>' : ""}${x.time ? ` · ${esc(x.time)}` : ""}</div>
    ${x.why_plain ? `<div class="s">${esc(T(`followups.${x.i}.why_plain`, x.why_plain))}</div>` : ""}
    ${x.phone ? `<div class="s"><a href="tel:${esc(x.phone.replace(/[^\d+]/g, ""))}">${esc(x.phone)}</a></div>` : ""}
    <div class="q">${srcBtn(x)}</div></div></div>`).join("")}</div>`;
}
function fmtDate(d, noYear) {
  const m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return d;
  return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(undefined, noYear ? { month: "short", day: "numeric" } : { weekday: "short", month: "short", day: "numeric", year: "numeric" });
}

function tabDoDont() {
  const p = state.plan;
  const list = (arr, key, ico) => arr.map((d, i) => `<div class="row"><span class="ico">${ico}</span><div class="body"><div class="s" style="color:var(--g900);font-size:16px">${esc(T(`${key}.${i}.plain`, d.plain))}</div><div class="q">${srcBtn(d)}</div></div></div>`).join("");
  let h = "";
  if (p.dos.length) h += `<div class="group"><h3>✅ Do</h3>${list(p.dos, "dos", "✅")}</div>`;
  if (p.donts.length) h += `<div class="group"><h3>🚫 Don't</h3>${list(p.donts, "donts", "🚫")}</div>`;
  return h || `<div class="empty">No activity or diet instructions were found.</div>`;
}

/* ---------- teach-back ---------- */
function buildQuiz() {
  const p = state.plan, qs = [];
  const facts = (items, f) => items.map((x) => `${f(x)} (papers: "${(x.quote || "").replace(/\s+/g, " ").slice(0, 160)}")`);
  if (p.warning_911.length) qs.push({ q: "Name two signs that mean you should call 911 right away.", facts: facts(p.warning_911, (x) => x.sign_plain), need: "any two" });
  const stop = p.medications.filter((m) => m.status === "stop");
  if (stop.length) qs.push({ q: `Which medicine${stop.length > 1 ? "s" : ""} should you stop taking?`, facts: facts(stop, (m) => `Stop ${m.name} (${m.name_as_written})`) });
  const nw = p.medications.filter((m) => m.status === "new");
  if (nw.length) qs.push({ q: `What is ${cap(nw[0].name)} for, and how do you take it?`, facts: facts([nw[0]], (m) => `${m.name} ${m.dose}: ${m.how_plain}${m.purpose_plain ? `; for ${m.purpose_plain}` : ""}`) });
  const ch = p.medications.filter((m) => m.status === "changed");
  if (ch.length) qs.push({ q: `What changed about your ${cap(ch[0].name)}?`, facts: facts([ch[0]], (m) => `${m.name}: ${m.change_plain || m.how_plain}`) });
  if (p.warning_call.length) qs.push({ q: "When should you call your doctor's office instead of 911?", facts: facts(p.warning_call, (x) => x.sign_plain), need: "any two" });
  if (p.followups.length) qs.push({ q: "When is your next appointment, and who is it with?", facts: facts([p.followups[0]], (f) => `${f.with}${f.date ? ` on ${f.date}` : ""}${f.time ? ` at ${f.time}` : ""}`) });
  if (qs.length < 5 && p.donts.length) qs.push({ q: "Name one thing you should NOT do while you recover.", facts: facts(p.donts, (d) => d.plain), need: "any one" });
  return { items: qs.slice(0, 5), i: 0, results: [] };
}

function tabCheck() {
  if (!state.quiz) state.quiz = buildQuiz();
  const z = state.quiz;
  if (!z.items.length) return `<div class="empty">Not enough in these papers to quiz you on.</div>`;
  const bar = `<div class="progress">${z.items.map((_, i) => `<i class="${z.results[i] ? z.results[i].verdict : i === z.i ? "cur" : ""}"></i>`).join("")}</div>`;
  if (z.i >= z.items.length) return bar + quizSummary();
  const it = z.items[z.i];
  const res = z.results[z.i];
  return `${bar}<div class="quiz"><div class="qn">Teach-back · Question ${z.i + 1} of ${z.items.length}</div>
    <h3>${esc(it.q)}</h3>
    <p class="hint">Answer in your own words, the way you would explain it to a family member. Any language is fine.</p>
    <textarea id="ans" placeholder="Type or tap the microphone">${esc(res ? res.answer : "")}</textarea>
    <div class="acts">${"webkitSpeechRecognition" in window || "SpeechRecognition" in window ? '<button class="mic" id="mic" type="button" aria-label="Answer by voice">🎤</button>' : ""}
      <button class="cta" id="btn-grade" type="button">${res ? "Check again" : "Check my answer"}</button></div>
    ${res ? `<div class="result ${res.verdict}"><b>${{ got_it: "You got it.", partly: "Almost.", missed: "Let's go over this one." }[res.verdict]}</b> ${esc(res.feedback)}
      ${res.missing && res.missing.length ? `<div style="margin-top:6px"><b>Missed:</b> ${res.missing.map(esc).join(", ")}</div>` : ""}</div>
      <div class="acts"><button class="cta secondary" id="btn-next" type="button">${z.i + 1 < z.items.length ? "Next question" : "See my results"}</button></div>` : ""}
  </div>`;
}
function quizSummary() {
  const z = state.quiz;
  const got = z.results.filter((r) => r && r.verdict === "got_it").length;
  const toAsk = z.items.map((it, i) => ({ it, r: z.results[i] })).filter((x) => !x.r || x.r.verdict !== "got_it");
  return `<div class="quiz"><div class="qn">Teach-back results</div><h3>You explained ${got} of ${z.items.length} parts of your plan clearly.</h3>
  ${toAsk.length ? `<p>Before you leave, ask your nurse to go over:</p><ul>${toAsk.map((x) => `<li>${esc(x.it.q.replace(/\?$/, ""))}${x.r && x.r.missing && x.r.missing.length ? ` (you missed: ${x.r.missing.map(esc).join(", ")})` : ""}</li>`).join("")}</ul>` : "<p>Great. You can explain your plan in your own words. Keep this page or print the fridge sheet.</p>"}
  <div class="acts"><button class="cta secondary" id="btn-retry" type="button">Try again</button></div></div>`;
}
function bindQuiz() {
  const z = state.quiz;
  $("#btn-retry")?.addEventListener("click", () => { state.quiz = buildQuiz(); renderTab(); });
  $("#btn-next")?.addEventListener("click", () => { z.i++; renderTab(); });
  $("#btn-grade")?.addEventListener("click", async (e) => {
    const answer = $("#ans").value.trim();
    const it = z.items[z.i];
    e.target.disabled = true; e.target.textContent = "Checking…";
    try {
      const r = await fetch("api/grade", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question: it.q + (it.need ? ` (${it.need} is enough)` : ""), facts: it.facts, answer }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      z.results[z.i] = { ...d, answer };
    } catch (err) { toast(err.message || "Could not check right now."); }
    renderTab();
  });
  const mic = $("#mic");
  if (mic) mic.addEventListener("click", () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SR();
    rec.lang = state.lang === "en" ? "en-US" : state.lang;
    rec.interimResults = true;
    mic.classList.add("on");
    const base = $("#ans").value;
    rec.onresult = (ev) => { $("#ans").value = (base ? base + " " : "") + [...ev.results].map((x) => x[0].transcript).join(""); };
    rec.onend = () => mic.classList.remove("on");
    rec.onerror = () => { mic.classList.remove("on"); toast("Microphone not available. Please type instead."); };
    rec.start();
  });
}

/* ---------- ask ---------- */
function tabAsk() {
  const chips = ["Can I drive?", "Can I take Tylenol?", "When can I shower?", "What if I miss a dose?", "Can I drink alcohol?"];
  return `<div class="ask"><h3 style="margin:0 0 4px">Ask about your papers</h3><p class="hint">Answers come only from your papers, with the exact line shown. If your papers don't say, Homeward tells you so instead of guessing.</p>
    <form id="askf"><input id="askq" placeholder="Type a question" autocomplete="off" aria-label="Your question"><button class="cta" type="submit">Ask</button></form>
    <div class="chips">${chips.map((c) => `<button class="chip" type="button">${c}</button>`).join("")}</div><div id="ans-box"></div></div>`;
}
function bindAsk() {
  $$(".chip").forEach((c) => c.addEventListener("click", () => { $("#askq").value = c.textContent; $("#askf").requestSubmit(); }));
  $("#askf").addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = $("#askq").value.trim();
    if (!q) return;
    const box = $("#ans-box");
    box.innerHTML = `<div class="answer">Looking in your papers…</div>`;
    try {
      const r = await fetch("api/ask", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: state.text, question: q }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      const src = d.source && d.source[0];
      box.innerHTML = d.emergency
        ? `<div class="answer sos"><b>This may be an emergency. Call 911 now.</b><br>${esc(d.answer)}</div>`
        : `<div class="answer ${d.answered ? "" : "no"}"><b>${d.answered ? "From your papers:" : "Your papers don't say."}</b> ${esc(d.answer)}
          ${d.answered && d.source ? d.source.slice(0, 2).map((x) => `<div class="s quote">“${esc(state.text.slice(x.start, x.end).replace(/\s+/g, " "))}”</div>`).join("") : ""}
          ${src ? `<div><button class="src" data-src="${src.start}:${src.end}" type="button">See the line ›</button></div>` : ""}</div>`;
    } catch (err) { box.innerHTML = `<div class="answer no">${esc(err.message || "Could not answer right now.")}</div>`; }
  });
}

/* ---------- source highlight ---------- */
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-src]");
  if (!b) return;
  const [s, en] = b.dataset.src.split(":").map(Number);
  highlight(s, en);
});
function highlight(start, end) {
  const t = state.text;
  $("#doc-text").innerHTML = docHTML(t.slice(0, start)) + `<mark class="flash">${docHTML(t.slice(start, end))}</mark>` + docHTML(t.slice(end));
  const doc = $("#doc");
  if (getComputedStyle($("#btn-doc")).display !== "none") { doc.classList.add("open"); document.body.classList.add("doc-open"); }
  const m = $("#doc-text mark"), pre = $("#doc-text");
  // scroll only the papers panel, never the page
  pre.scrollTo({ top: Math.max(0, m.offsetTop - pre.offsetTop - pre.clientHeight / 2), behavior: "smooth" });
}
$("#btn-doc").addEventListener("click", () => { $("#doc-text").innerHTML = docHTML(state.text); $("#doc").classList.add("open"); document.body.classList.add("doc-open"); });
$("#doc-close").addEventListener("click", () => { $("#doc").classList.remove("open"); document.body.classList.remove("doc-open"); });

/* ---------- trust sheet ---------- */
function sheet(html) { $("#sheet-body").innerHTML = html; $("#sheet").hidden = false; }
$("#sheet-close").addEventListener("click", () => ($("#sheet").hidden = true));
$("#sheet").addEventListener("click", (e) => { if (e.target.id === "sheet") $("#sheet").hidden = true; });
$("#trust").addEventListener("click", () => {
  const r = state.report, m = state.meta;
  const reasons = r.unverified.map((u) => `<li><b>${esc(labelOf(u))}</b>: ${esc(u.reason)}</li>`).join("");
  const flaggedList = [...state.plan.medications].filter((x) => checks(x).some((c) => c !== "time_unspecified"))
    .map((x) => `<li><b>${esc(cap(x.name))}</b>: ${checks(x).filter((c) => c !== "time_unspecified").map((c) => ({ hold: "your papers say to hold it, so it is shown as on hold", status: "the papers don't clearly say new / changed / stop / keep taking", timing: "the times don't match the papers, so it is not on the schedule", status_from_papers: "the AI said on hold, but your papers state another status, so that one is used" }[c])).join("; ")}</li>`).join("");
  sheet(`<h2>What Homeward checks, and what it doesn't</h2>
  <p>The AI (${esc(m.model || "")}) must copy the exact sentence each item came from. Then a separate checker, plain code with no AI, makes sure that:</p>
  <ul><li>the sentence is really in your papers,</li><li>the medicine name and its dose (number and unit) are written for that medicine, not taken from an old dose or a different drug,</li>
  <li>every number in the plain-language wording is in the papers,</li><li>appointment dates and phone numbers are written there,</li>
  <li>a medicine's status (new, changed, stop, on hold) and its times of day match the words in the papers.</li></ul>
  <p><b>${r.verified}</b> of <b>${r.total}</b> items passed.${r.fuzzy ? ` ${r.fuzzy} matched with small spacing or scan differences.` : ""} Tap “See in my papers” on any item to see its line.</p>
  ${reasons ? `<p>Not shown, because they could not be checked:</p><ul>${reasons}</ul>` : ""}
  ${flaggedList ? `<p>Shown with a warning:</p><ul>${flaggedList}</ul>` : ""}
  <p class="hint">Not checked: whether the plain-language sentence keeps every nuance of the original (that is why the original line is always one tap away), and whether the papers themselves are right.</p>
  ${m.saved ? `<p class="hint">The AI was busy, so this example shows a result saved earlier from the same model and checker.</p>` : ""}
  ${m.shared ? `<p class="hint">This plan came from a shared link and was checked again on this device against the papers inside the link.</p>` : ""}
  <p class="hint">Homeward is a study aid, not medical advice. If anything here differs from what your care team told you, follow your care team.</p>`);
});
function labelOf(u) {
  const i = u.item || {};
  return i.name_as_written || i.name || i.sign_plain || i.plain || i.with || u.kind;
}

/* ---------- calendar (.ics) ---------- */
$("#btn-ics").addEventListener("click", () => {
  const p = state.plan;
  const pad = (n) => String(n).padStart(2, "0");
  const today = new Date();
  const ymd = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  const icsEsc = (s) => String(s).replace(/[\\;,]/g, (c) => "\\" + c).replace(/\n/g, "\\n");
  const ev = [];
  let uid = 0;
  for (const m of p.medications) {
    if (!scheduled(m)) continue;
    for (const k of m.times_of_day || []) {
      const slot = SLOTS.find((s) => s.k === k);
      if (!slot) continue;
      ev.push(["BEGIN:VEVENT", `UID:hw-${state.docKey}-${uid++}@homeward`, `DTSTAMP:${ymd(today)}T000000Z`, `DTSTART:${ymd(today)}T${slot.time.replace(":", "")}00`, "DURATION:PT15M", "RRULE:FREQ=DAILY;COUNT=30",
        `SUMMARY:${icsEsc(`Take ${cap(m.name)} ${m.dose}`)}`, `DESCRIPTION:${icsEsc(`${m.how_plain}\nFrom your papers: "${(m.quote || "").replace(/\s+/g, " ")}"\nCheck with your care team for the exact time.`)}`,
        "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:PT0M", `DESCRIPTION:${icsEsc(`Take ${m.name}`)}`, "END:VALARM", "END:VEVENT"].join("\r\n"));
    }
  }
  for (const f of p.followups) {
    if (!f.date || checks(f).includes("date_year")) continue;
    const d = f.date.replace(/-/g, "");
    const tm = String(f.time || "").match(/(\d{1,2}):(\d{2})\s*([ap]\.?m\.?)?/i);
    let start = `DTSTART;VALUE=DATE:${d}`;
    if (tm) { let h = +tm[1]; if (tm[3] && /p/i.test(tm[3]) && h < 12) h += 12; if (tm[3] && /a/i.test(tm[3]) && h === 12) h = 0; start = `DTSTART:${d}T${pad(h)}${tm[2]}00`; }
    ev.push(["BEGIN:VEVENT", `UID:hw-${state.docKey}-${uid++}@homeward`, `DTSTAMP:${ymd(today)}T000000Z`, start, ...(tm ? ["DURATION:PT1H"] : []), `SUMMARY:${icsEsc(`Appointment: ${f.with}`)}`,
      `DESCRIPTION:${icsEsc(`${f.why_plain || ""}${f.phone ? `\nPhone: ${f.phone}` : ""}`)}`, "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:-P1D", "DESCRIPTION:Appointment tomorrow", "END:VALARM", "END:VEVENT"].join("\r\n"));
  }
  if (!ev.length) { toast("Nothing with a time or date to add."); return; }
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Homeward//EN", "CALSCALE:GREGORIAN", ...ev, "END:VCALENDAR"].join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
  a.download = "homeward-plan.ics";
  a.click();
  toast(`Calendar file with ${ev.length} reminders downloaded.`);
});

/* ---------- print (fridge sheet) ---------- */
$("#btn-print").addEventListener("click", () => {
  const p = state.plan;
  const meds = p.medications.map((m, i) => ({ ...m, i })).filter((m) => !["stop", "hold"].includes(m.status));
  const stop = p.medications.map((m, i) => ({ ...m, i })).filter((m) => ["stop", "hold"].includes(m.status));
  const tick = (m, k) => scheduled(m) && m.times_of_day.includes(k) ? "☐" : "";
  $("#print").innerHTML = `<h1>My plan at home</h1><div>${esc(T("summary_plain", p.summary_plain))}</div>
  <div class="red"><b>CALL 911 IF:</b> ${p.warning_911.map((w, i) => esc(T(`warning_911.${i}.sign_plain`, w.sign_plain))).join(" · ") || "see your papers"}</div>
  ${p.warning_call.length ? `<div class="red"><b>CALL ${esc(firstPhone() || "YOUR DOCTOR")} IF:</b> ${p.warning_call.map((w, i) => esc(T(`warning_call.${i}.sign_plain`, w.sign_plain))).join(" · ")}</div>` : ""}
  <h2>Medicines</h2><table><tr><th>Medicine</th><th>How</th><th>Morning</th><th>Midday</th><th>Evening</th><th>Bedtime</th></tr>
  ${meds.map((m) => `<tr><td><b>${esc(cap(m.name))} ${esc(m.dose)}${trimBadge(m)}</b>${m.status !== "continue" ? ` (${STATUS[m.status]})` : ""}</td><td>${esc(T(`medications.${m.i}.how_plain`, m.how_plain))}</td><td>${tick(m, "morning")}</td><td>${tick(m, "noon")}</td><td>${tick(m, "evening")}</td><td>${tick(m, "bedtime")}</td></tr>`).join("")}</table>
  ${stop.length ? `<p><b>DO NOT take now:</b> ${stop.map((m) => `${esc(cap(m.name))} (${m.status === "hold" ? "on hold" : "stopped"})`).join(", ")}</p>` : ""}
  <h2>Appointments</h2><ul>${p.followups.map((f, i) => `<li>${esc(T(`followups.${i}.with`, f.with))}: ${f.date ? esc(fmtDate(f.date, checks(f).includes("date_year"))) : "date to be set"} ${esc(f.time || "")} ${esc(f.phone || "")}</li>`).join("")}</ul>
  <h2>Do / Don't</h2><ul>${p.dos.map((d, i) => `<li>${esc(T(`dos.${i}.plain`, d.plain))}</li>`).join("")}${p.donts.map((d, i) => `<li>Don't: ${esc(T(`donts.${i}.plain`, d.plain))}</li>`).join("")}</ul>
  <p style="font-size:11px">Made with Homeward from your discharge papers. Every item was matched to the papers' exact words. Your care team's instructions come first.</p>`;
  window.print();
});

/* ---------- read aloud ---------- */
$("#btn-read").addEventListener("click", () => {
  if (!("speechSynthesis" in window)) { toast("Read aloud is not available in this browser."); return; }
  if (speechSynthesis.speaking) { speechSynthesis.cancel(); toast("Stopped."); return; }
  const text = $("#panel").innerText.replace(/See in my papers ›|See ›|See the line ›/g, "");
  const u = new SpeechSynthesisUtterance(`${$("#sum-text").textContent}. ${text}`);
  u.lang = { en: "en-US", es: "es-US", zh: "zh-CN", vi: "vi-VN", tl: "fil-PH", ko: "ko-KR", ar: "ar-SA", ht: "fr-HT", ru: "ru-RU", pt: "pt-BR", fr: "fr-FR" }[state.lang] || "en-US";
  u.rate = 0.92;
  speechSynthesis.speak(u);
  toast("Reading this tab aloud. Tap again to stop.");
});

/* ---------- share: the redacted papers and the plan travel inside the link; nothing is stored on a server ---------- */
$("#btn-share").addEventListener("click", async () => {
  const payload = { t: state.text, p: state.plan, r: state.report, m: state.meta };
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const cs = new CompressionStream("gzip");
  const zipped = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(cs)).arrayBuffer());
  let bin = ""; zipped.forEach((b) => (bin += String.fromCharCode(b)));
  const url = `${location.origin}${location.pathname}#share=${btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
  try {
    if (navigator.share) await navigator.share({ title: "My Homeward plan", url });
    else { await navigator.clipboard.writeText(url); toast("Link copied. Your papers (with personal details hidden) and plan live inside the link; nothing is saved on a server."); }
  } catch { /* cancelled */ }
});
async function loadShare(hashStr) {
  const b64 = hashStr.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "===".slice((b64.length + 3) % 4));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const ds = new DecompressionStream("gzip");
  const json = await new Response(new Blob([bytes]).stream().pipeThrough(ds)).text();
  const d = JSON.parse(json);
  // A shared link is never trusted: the plan is checked again against the papers inside the link.
  const strip = (arr) => (Array.isArray(arr) ? arr : []).map(({ source, checks, ...x }) => x);
  const raw = { ...d.p };
  for (const k of ["medications", "followups", "warning_911", "warning_call", "dos", "donts"]) raw[k] = strip(d.p[k]);
  raw.unclear = strip(d.p.unclear).filter((u) => !u.auto);
  const v = verifyPlan(d.t, raw);
  Object.assign(state, { text: d.t, plan: v.plan, report: v.report, meta: { ...(d.m || {}), shared: true }, sampleId: null, tab: "today", tr: null, quiz: null });
  state.docKey = await hash(d.t);
  renderPlan();
  show("plan");
}

$("#btn-new").addEventListener("click", () => { history.replaceState(null, "", location.pathname); show("home"); });

/* ---------- boot ---------- */
(async function boot() {
  const h = location.hash;
  try {
    if (h.startsWith("#share=")) return await loadShare(h.slice(7));
    const m = h.match(/^#sample=([\w-]+)/);
    if (m && SAMPLES.some((s) => s.id === m[1])) {
      const text = await (await fetch(`samples/${m[1]}.txt`)).text();
      state.sampleId = m[1];
      return run(text, { sample: m[1] });
    }
  } catch { /* fall back to home */ }
  show("home");
})();
