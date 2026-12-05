// A2R-PaymentProtocol console. Plain JS, no build step. Chinese / English.
// All text from the server is escaped before rendering (provider descriptions are untrusted:
// the demo includes one that tries prompt injection).
"use strict";

const I18N = {
  zh: {
    evHead: "真实证据 · 松果 CAM + MiniCPM-V", evBefore: "动作前：识别到泡沫块，路径通畅", evDone: "竖起来了：完成 → 放款", evRefund: "仍平躺：未完成 → 退款", evNote: "现场真实照片；②③中木块由人手摆放，代替机械臂动作。",
    tagline: "让你的 OpenClaw 雇机器人办事：先看环境、先派最省钱的动作，失败升级，最后交给人；积分托管，有证据才付款",
    myCredits: "我的积分", inEscrow: "托管中", autoLimit: "自动付款上限", ledgerChip: "账本", toStory: "← 动画演示", reset: "重置演示",
    h1: "1 · 发布任务", desc: "任务描述", objType: "物体类型", budget: "预算（积分）", publish: "发布任务", runAgent: "让 Agent 自动执行",
    oBall: "软球 soft ball", oCube: "方块 cube", oCrawfish: "小龙虾玩偶 crawfish", oEgg: "鸡蛋 egg", oCup: "杯子 cup",
    defaultDesc: "把桌上的软球放进盒子", noTask: "还没有任务",
    hPrices: "价目表 · 每个动作花多少", thAction: "动作", thWho: "谁做", thCost: "花费",
    priceHint: "花费只在托管锁定时扣出；验证不通过全额退回。演示积分，不涉及真实资金。",
    hReco: "2 · 推荐 · 按期望花费排序", recoHint: "期望花费 = 报价 + (1 − 成功率) × 人工报价。成功率来自服务方声明 + 同类物体的历史。",
    recoEmpty: "发布任务后显示", hFlow: "3 · 工作流", noHire: "还没有雇佣", hTimeline: "时间线",
    hApprove: "待你批准", noApproval: "没有待批准的雇佣", approveHint: "真实使用时，这个审批出现在 OpenClaw 里（插件审批），由 Gateway 处理，模型无法替你点。",
    hHuman: "人工接手台 · 主从臂遥操作", noHuman: "没有派给人的任务", hLedger: "账本 · 每条记录带上一条的哈希",
    free: "免费", credits: "{n} 积分", fullRefund: "全额退回", blocked: "（已拉黑）",
    pQuote: "询价（HTTP 402 报价）", pPolicy: "策略检查（预算、上限、黑名单）", pScene: "环境理解（摄像头 + MiniCPM-V）",
    pVerify: "独立验证（摄像头 + MiniCPM-V）", pRefund: "验证失败 / 超时", whoCode: "代码", whoVerifier: "验证方", whoEscrow: "托管",
    expected: "期望", price: "报价", successRate: "成功率", history: "历史", last: "上次", skip: "跳过", hire: "手动雇佣",
    curTask: "当前任务：<b>{d}</b>（{o}）· 预算 {b} · 已占用 {c} · {s}", done: "已完成", inProgress: "进行中",
    attempt: "第 {n} 次", selfReport: "服务方自报：{s} · {n}（不作为放款依据）", verdict: "验证：<b>{r}</b> · 置信度 {c}% · {why}",
    vDone: "完成", vNot: "未完成",
    S_PENDING_APPROVAL: "等你批准", S_LOCKED: "已锁定，等执行", S_RUNNING: "执行中", S_VERIFYING: "验证中", S_RELEASED: "已放款", S_REFUNDED: "已退款", S_CANCELLED: "已取消",
    st: ["询价", "策略", "人工批准", "托管锁定", "执行", "独立验证", "结算"], stSub: ["402 报价", "代码检查", "超上限时", "扣积分", "机器人/人", "看证据", "放款/退款"],
    apHire: "雇佣 <b>{p}</b>，<b>{n} 积分</b>（超过自动上限 {l}）", allowOnce: "允许一次", deny: "拒绝",
    hTask: "任务：<b>{d}</b>（{o}）· 报酬 <b>{n} 积分</b>", hPrior: "接手前，你能看到之前的尝试：", hSelf: "自报", hVer: "验证",
    hHint: "用主臂（leader arm）遥操作从臂完成任务，然后报告结果。是否放款仍由验证方决定。", hPlaced: "已放好", hNot: "没放好 / 拒单",
    hQueue: "有 <b>{n}</b> 个任务派给人工，报酬 {p} 积分", claim: "接单",
    me: "我", escrowAcc: "托管", mintAcc: "发放",
    ledgerOk: "✔ {n} 条", ledgerBad: "✘ 被篡改", verifyOk: "账本校验通过：{n} 条记录，哈希与余额全部一致", verifyBad: "账本异常：{p}",
    modeRO: "只读模式（未开启演示或不在本机）", mode: "演示模式 · 仿真机械臂{a} · 仿真验证{v}", on: "开", off: "关",
    tApproved: "已批准，积分进入托管", tWait: "超过自动付款上限，等你批准", tDone: "验证通过，已放款，任务完成",
    tPick: "Agent 选择 {p} · {a}（期望花费 {e}）", tNone: "没有可雇佣的服务方：预算不足或都已失败，Agent 停下来向你报告", tCancel: "雇佣被拒绝，Agent 停止",
    resetConfirm: "清空所有任务、账本和历史记录，重新发放 30 演示积分？",
    e_task: "发布任务「{d}」，预算 {b}", e_scene: "摄像头看环境：{n}", e_quote: "询价：{p} · {a} 报价 {n} 积分（HTTP 402，尚未扣款）",
    e_denied: "策略拒绝 {p}：{r}", e_needs: "需要你批准：{p} {n} 积分（超过自动上限）", e_rejected: "你拒绝了这次雇佣", e_timeout: "审批超时，已取消",
    e_locked: "托管锁定 → {p}{h}", e_lockedHuman: "（已获你批准）", e_started: "{p} 开始执行 {a}", e_reported: "{p} 自报：{s}{n}",
    e_evidence: "验证方：{r}，置信度 {c}% — {why}", e_needsHuman: "证据不确定，等人工确认", e_released: "托管放款给 {p}（有验证证据）",
    e_refunded: "退款给我：{r}", e_contra: "{p} 自称完成但验证不通过，信誉 −2", e_reset: "演示已重置，发放 {n} 演示积分",
    sDone: "完成", sFailed: "失败",
  },
  en: {
    evHead: "Real evidence · PineaCAM + MiniCPM-V", evBefore: "Before: foam block found, path clear", evDone: "Standing upright: done → released", evRefund: "Still lying flat: not done → refunded", evNote: "Real photos from the venue; in 2 and 3 the block was placed by hand, standing in for the arm.",
    tagline: "Let your OpenClaw hire robots: look first, send the cheapest action, escalate on failure, hand over to a person last; credits in escrow, paid only on evidence",
    myCredits: "My credits", inEscrow: "In escrow", autoLimit: "Auto-approve limit", ledgerChip: "Ledger", toStory: "← Animated demo", reset: "Reset demo",
    h1: "1 · New task", desc: "Task", objType: "Object", budget: "Budget (credits)", publish: "Create task", runAgent: "Let the agent run",
    oBall: "soft ball", oCube: "cube", oCrawfish: "crawfish toy", oEgg: "egg", oCup: "cup",
    defaultDesc: "Put the soft ball on the table into the box", noTask: "No task yet",
    hPrices: "Price list · what each action costs", thAction: "Action", thWho: "Who", thCost: "Cost",
    priceHint: "Credits leave your wallet only when escrow locks them; a failed verification refunds them in full. Demo credits, no real money.",
    hReco: "2 · Recommendation · by expected cost", recoHint: "Expected cost = price + (1 − success rate) × human price. Success rate = provider claim + history on this kind of object.",
    recoEmpty: "Shown after you create a task", hFlow: "3 · Workflow", noHire: "No hire yet", hTimeline: "Timeline",
    hApprove: "Waiting for your approval", noApproval: "Nothing to approve", approveHint: "In real use this approval appears in OpenClaw (plugin approval); the Gateway handles it and the model cannot press it for you.",
    hHuman: "Human takeover desk · leader-arm teleoperation", noHuman: "No job assigned to a person", hLedger: "Ledger · each entry carries the previous hash",
    free: "free", credits: "{n} credits", fullRefund: "full refund", blocked: " (blocked)",
    pQuote: "Quote (HTTP 402)", pPolicy: "Policy check (budget, limit, blocklist)", pScene: "Scene analysis (camera + MiniCPM-V)",
    pVerify: "Independent verification (camera + MiniCPM-V)", pRefund: "Verification failed / timeout", whoCode: "code", whoVerifier: "verifier", whoEscrow: "escrow",
    expected: "expected", price: "price", successRate: "success", history: "history", last: "last", skip: "Skipped", hire: "Hire manually",
    curTask: "Current task: <b>{d}</b> ({o}) · budget {b} · committed {c} · {s}", done: "done", inProgress: "in progress",
    attempt: "Attempt {n}", selfReport: "Provider says: {s} · {n} (not a basis for payment)", verdict: "Verifier: <b>{r}</b> · confidence {c}% · {why}",
    vDone: "done", vNot: "not done",
    S_PENDING_APPROVAL: "awaiting approval", S_LOCKED: "locked, waiting", S_RUNNING: "running", S_VERIFYING: "verifying", S_RELEASED: "released", S_REFUNDED: "refunded", S_CANCELLED: "cancelled",
    st: ["Quote", "Policy", "Approval", "Escrow", "Run", "Verify", "Settle"], stSub: ["402", "in code", "above limit", "lock credits", "robot/human", "evidence", "release/refund"],
    apHire: "Hire <b>{p}</b> for <b>{n} credits</b> (above the auto-approve limit of {l})", allowOnce: "Allow once", deny: "Deny",
    hTask: "Task: <b>{d}</b> ({o}) · pays <b>{n} credits</b>", hPrior: "Before taking over you can see the earlier attempts:", hSelf: "said", hVer: "verifier",
    hHint: "Teleoperate the follower arm with the leader arm, then report. The verifier still decides whether you get paid.", hPlaced: "Placed it", hNot: "Could not / decline",
    hQueue: "<b>{n}</b> job(s) for a person, paying {p} credits", claim: "Take the job",
    me: "me", escrowAcc: "escrow", mintAcc: "issue",
    ledgerOk: "✔ {n} entries", ledgerBad: "✘ tampered", verifyOk: "Ledger verified: {n} entries, all hashes and balances match", verifyBad: "Ledger problem: {p}",
    modeRO: "Read-only (demo off or not on this computer)", mode: "Demo mode · simulated arm {a} · simulated verifier {v}", on: "on", off: "off",
    tApproved: "Approved; credits moved into escrow", tWait: "Above the auto-approve limit: waiting for your approval", tDone: "Verified: released, task done",
    tPick: "Agent picks {p} · {a} (expected cost {e})", tNone: "Nothing left to hire (budget or all failed); the agent stops and reports", tCancel: "Hire denied; the agent stops",
    resetConfirm: "Clear all tasks, the ledger and history, and issue 30 fresh demo credits?",
    e_task: "Task “{d}”, budget {b}", e_scene: "Camera looked at the scene: {n}", e_quote: "Quote: {p} · {a} — {n} credits (HTTP 402, nothing paid yet)",
    e_denied: "Policy refused {p}: {r}", e_needs: "Needs your approval: {p}, {n} credits (above the auto-approve limit)", e_rejected: "You denied this hire", e_timeout: "Approval timed out; cancelled",
    e_locked: "Escrow locked → {p}{h}", e_lockedHuman: " (approved by you)", e_started: "{p} started {a}", e_reported: "{p} reports: {s}{n}",
    e_evidence: "Verifier: {r}, confidence {c}% — {why}", e_needsHuman: "Evidence unclear; waiting for a human check", e_released: "Escrow released to {p} (verified)",
    e_refunded: "Refunded to me: {r}", e_contra: "{p} claimed done but verification failed; reputation −2", e_reset: "Demo reset; {n} demo credits issued",
    sDone: "done", sFailed: "failed",
  },
};

let lang = "zh";
try { lang = localStorage.getItem("a2r.lang") || (navigator.language.startsWith("zh") ? "zh" : "en"); } catch { /* storage blocked */ }
const q = new URLSearchParams(location.search);
if (q.get("lang") === "en" || q.get("lang") === "zh") lang = q.get("lang");

function t(key, vars = {}) {
  const s = I18N[lang][key] ?? I18N.zh[key] ?? key;
  return typeof s === "string" ? s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? "")) : s;
}

const state = { token: null, session: null, providers: [], taskId: null, agentRunning: false, events: [] };
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, path, body) {
  const headers = { "content-type": "application/json" };
  if (state.token) headers.authorization = `Bearer ${state.token}`;
  const res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok && res.status !== 402) throw Object.assign(new Error(data.message || data.error || res.statusText), { status: res.status, data });
  return data;
}

function toast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (el.hidden = true), 4000);
}

const cr = (n) => (lang === "en" && Number(n) === 1 ? "1 credit" : t("credits", { n }));
const providerName = (id) => state.providers.find((p) => p.id === id)?.name ?? id;
const objLabel = (o) => ({ "soft ball": t("oBall"), cube: t("oCube"), crawfish: t("oCrawfish"), egg: t("oEgg"), cup: t("oCup") }[o] ?? o);
const actionsOf = (p) => { try { const a = JSON.parse(p.actions || "[]"); return a.length ? a : [{ id: "default", name: p.name, price: p.price }]; } catch { return [{ id: "default", name: p.name, price: p.price }]; } };

// ---------------- static text ----------------

function applyI18n() {
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll("[data-lang]").forEach((b) => b.classList.toggle("on", b.dataset.lang === lang));
  const d = $("desc-input");
  if (!d.value || d.value === I18N.zh.defaultDesc || d.value === I18N.en.defaultDesc) d.value = t("defaultDesc");
  if (!state.taskId) { $("current-task").textContent = t("noTask"); $("reco").innerHTML = `<li class="empty">${esc(t("recoEmpty"))}</li>`; $("attempts").innerHTML = `<p class="empty">${esc(t("noHire"))}</p>`; }
  $("mode").textContent = !state.session?.enabled ? t("modeRO")
    : t("mode", { a: state.session.simArm ? t("on") : t("off"), v: state.session.simVerifier ? t("on") : t("off") });
  renderPrices();
  $("timeline").innerHTML = "";
  state.events.forEach((e) => addEvent(e, false));
  refresh();
}

// ---------------- price list ----------------

function renderPrices() {
  const blocked = new Set(state.session?.policy?.blocklist ?? []);
  const rows = [
    [t("pScene"), "PineaCAM", 0],
    [t("pQuote"), "A2R", 0],
    [t("pPolicy"), t("whoCode"), 0],
    ...state.providers.flatMap((p) => actionsOf(p).map((a) => [a.name, p.name, a.price, blocked.has(p.id) ? "blocked" : ""])),
    [t("pVerify"), t("whoVerifier"), 0],
    [t("pRefund"), t("whoEscrow"), t("fullRefund")],
  ];
  $("price-body").innerHTML = rows.map(([action, who, cost, cls]) => {
    const costText = typeof cost === "number" ? (cost === 0 ? `<span class="free">${esc(t("free"))}</span>` : `<span class="cost">${esc(cr(cost))}</span>`) : esc(cost);
    return `<tr class="${cls || ""}"><td>${esc(action)}${cls ? `<small>${esc(t("blocked"))}</small>` : ""}</td><td>${esc(who)}</td><td class="num">${costText}</td></tr>`;
  }).join("");
}

// ---------------- recommendation ----------------

async function renderReco() {
  if (!state.taskId) return null;
  const r = await api("GET", `/tasks/${state.taskId}/recommend`);
  $("reco").innerHTML = r.ranked.map((p, i) => `
    <li class="${p.skip ? "skipped" : i === 0 ? "top" : ""}">
      <span class="name">${esc(p.name)} · ${esc(p.action_name || p.action)}</span>
      <span class="exp">${esc(t("expected"))} <b>${p.expected_cost}</b> · ${esc(t("price"))} ${p.price}</span>
      <span class="meta">${esc(t("successRate"))} ${(p.success_rate * 100).toFixed(0)}% · ${esc(t("history"))} ${p.history.successes}/${p.history.attempts}${p.history.last_reason ? ` · ${esc(t("last"))}: ${esc(p.history.last_reason)}` : ""}</span>
      ${p.skip ? `<span class="skip">${esc(t("skip"))}: ${esc(p.skip)}</span>` : `<span class="meta"><button class="small" data-hire="${esc(p.provider_id)}" data-action="${esc(p.action)}">${esc(t("hire"))}</button></span>`}
    </li>`).join("");
  return r;
}

// ---------------- workflow ----------------

function stepClasses(a) {
  const s = a.state;
  const order = { PENDING_APPROVAL: 2, LOCKED: 3, RUNNING: 4, VERIFYING: 5, RELEASED: 7, REFUNDED: 7, CANCELLED: 2 };
  const reached = order[s] ?? 0;
  return [0, 1, 2, 3, 4, 5, 6].map((i) => {
    if (i === 2 && a.approved_by !== "human" && s !== "PENDING_APPROVAL") return "skip";
    if (i === 6 && s === "RELEASED") return "good";
    if (i === 6 && s === "REFUNDED") return "badstep";
    if (s === "CANCELLED" && i === 2) return "badstep";
    if (i < reached) return "done";
    if (i === reached && !["RELEASED", "REFUNDED", "CANCELLED"].includes(s)) return "now";
    return "";
  });
}

async function renderTask() {
  if (!state.taskId) return null;
  const ctx = await api("GET", `/tasks/${state.taskId}`);
  const tk = ctx.task;
  $("current-task").innerHTML = t("curTask", { d: esc(tk.description), o: esc(objLabel(tk.object_type)), b: tk.budget, c: tk.committed, s: tk.status === "done" ? `<b style="color:var(--ok)">${esc(t("done"))}</b>` : esc(t("inProgress")) });
  if (!ctx.attempts.length) { $("attempts").innerHTML = `<p class="empty">${esc(t("noHire"))}</p>`; return ctx; }
  const st = t("st"), sub = t("stSub");
  $("attempts").innerHTML = ctx.attempts.map((a, idx) => {
    const cls = stepClasses(a);
    const ev = a.evidence;
    return `<div class="attempt">
      <div class="attempt-head"><span>${esc(t("attempt", { n: idx + 1 }))} · <b>${esc(providerName(a.provider_id))}</b> · ${esc(a.action_name || "")} · ${esc(cr(a.price))}</span><span>${esc(t("S_" + a.state))}</span></div>
      <div class="pipeline">${st.map((label, i) => `<div class="step ${cls[i]}">${esc(label)}<small>${esc(sub[i])}</small></div>`).join("")}</div>
      ${a.report ? `<div class="evidence">${esc(t("selfReport", { s: a.report.status, n: a.report.note }))}</div>` : ""}
      ${ev ? `<div class="evidence">${ev.image_ref ? `<img src="${esc(ev.image_ref)}" alt="evidence">` : ""}<span>${t("verdict", { r: esc(ev.done ? t("vDone") : t("vNot")), c: Math.round(ev.confidence * 100), why: esc(ev.reason) })}</span></div>` : ""}
    </div>`;
  }).join("");
  return ctx;
}

// ---------------- approvals ----------------

async function renderApprovals() {
  const { jobs } = await api("GET", "/jobs?state=PENDING_APPROVAL");
  $("approval-card").classList.toggle("active", jobs.length > 0);
  if (!jobs.length) { $("approvals").innerHTML = `<p class="empty">${esc(t("noApproval"))}</p>`; return; }
  const limit = state.session?.policy?.autoApproveLimit;
  $("approvals").innerHTML = jobs.map((j) => `
    <div class="approval">
      <div>${t("apHire", { p: esc(providerName(j.provider_id)), n: j.price, l: limit })}</div>
      <div class="actions">
        <button class="ok" data-approve="${esc(j.id)}">${esc(t("allowOnce"))}</button>
        <button class="bad" data-reject="${esc(j.id)}">${esc(t("deny"))}</button>
      </div>
    </div>`).join("");
}

// ---------------- human desk ----------------

let humanClaim = null;

async function renderHuman() {
  const box = $("human");
  if (humanClaim) {
    const { job, context } = humanClaim;
    const prior = context.attempts.filter((a) => a.job_id !== job.id);
    box.innerHTML = `<div class="human-task">
      <div>${t("hTask", { d: esc(context.task.description), o: esc(objLabel(context.task.object_type)), n: job.price })}</div>
      ${prior.length ? `<div class="hint">${esc(t("hPrior"))}</div>` : ""}
      ${prior.map((a) => `<div class="prior"><b>${esc(providerName(a.provider_id))}</b> · ${esc(a.action_name || "")}: ${esc(t("S_" + a.state))}
        ${a.report ? `<br>${esc(t("hSelf"))}: ${esc(a.report.note)}` : ""}
        ${a.evidence ? `<br>${esc(t("hVer"))}: ${esc(a.evidence.reason)}${a.evidence.image_ref ? `<br><img src="${esc(a.evidence.image_ref)}" alt="evidence" style="width:120px;border-radius:6px;margin-top:4px">` : ""}` : ""}</div>`).join("")}
      <div class="hint">${esc(t("hHint"))}</div>
      <div class="human-actions">
        <button class="ok" data-human-done="1">${esc(t("hPlaced"))}</button>
        <button class="bad" data-human-done="0">${esc(t("hNot"))}</button>
      </div>
    </div>`;
    return;
  }
  const { jobs } = await api("GET", "/jobs?state=LOCKED");
  const mine = jobs.filter((j) => j.provider_id === "provider:human-expert");
  box.innerHTML = mine.length
    ? `<div class="human-task"><div>${t("hQueue", { n: mine.length, p: mine[0].price })}</div><button class="primary" id="btn-claim">${esc(t("claim"))}</button></div>`
    : `<p class="empty">${esc(t("noHuman"))}</p>`;
}

// ---------------- ledger, balances ----------------

async function renderLedger() {
  const [{ entries }, { accounts }, verify] = await Promise.all([api("GET", "/ledger"), api("GET", "/accounts"), api("GET", "/ledger/verify")]);
  const bal = Object.fromEntries(accounts.map((a) => [a.id, a.balance]));
  $("stat-balance").textContent = bal[state.session?.payer] ?? "–";
  $("stat-escrow").textContent = bal["system:escrow"] ?? 0;
  const chip = $("ledger-chip");
  chip.classList.toggle("verified", verify.ok);
  chip.classList.toggle("broken", !verify.ok);
  $("stat-ledger").textContent = verify.ok ? t("ledgerOk", { n: verify.entries }) : t("ledgerBad");
  const short = (id) => (id === "system:escrow" ? t("escrowAcc") : id === "system:mint" ? t("mintAcc") : id === state.session?.payer ? t("me") : providerName(id));
  $("ledger").innerHTML = entries.slice().reverse().slice(0, 30).map((e) => `
    <li><span>#${e.seq}</span><span>${esc(short(e.from_acct))} → ${esc(short(e.to_acct))} · ${esc(e.reason)}<br><code>${esc(e.hash.slice(0, 16))}…</code></span><b class="num">${e.amount}</b></li>`).join("");
}

// ---------------- timeline ----------------

function actionName(providerId, actionId) {
  const p = state.providers.find((x) => x.id === providerId);
  return p ? (actionsOf(p).find((a) => a.id === actionId)?.name ?? actionId ?? "") : (actionId ?? "");
}

function describe(e) {
  const d = e.data;
  const who = esc(providerName(d.provider_id));
  switch (e.type) {
    case "task.created": return ["", t("e_task", { d: esc(d.description), b: d.budget }), ""];
    case "scene.analyzed": return ["", t("e_scene", { n: esc(d.notes || (d.path_clear === false ? "obstacle" : "clear")) }), ""];
    case "quote.issued": return ["", t("e_quote", { p: who, a: esc(d.action_name || actionName(d.provider_id, d.action)), n: d.price }), ""];
    case "hire.denied": return ["deny", t("e_denied", { p: who, r: esc((d.reasons || []).join("; ")) }), "0"];
    case "hire.needs_approval": return ["approval", t("e_needs", { p: who, n: d.price }), ""];
    case "hire.rejected": return ["deny", t("e_rejected"), ""];
    case "hire.approval_timeout": return ["deny", t("e_timeout"), ""];
    case "escrow.locked": return ["lock", t("e_locked", { p: who, h: d.approved_by === "human" ? t("e_lockedHuman") : "" }), `−${d.amount}`];
    case "job.started": return ["", t("e_started", { p: who, a: esc(d.action_name || "") }), ""];
    case "job.reported": return ["", t("e_reported", { p: who, s: d.status === "done" ? t("sDone") : t("sFailed"), n: d.note ? ` (${esc(d.note)})` : "" }), ""];
    case "evidence.received": return ["", t("e_evidence", { r: d.done ? t("vDone") : t("vNot"), c: Math.round(d.confidence * 100), why: esc(d.reason) }), ""];
    case "evidence.needs_human": return ["approval", t("e_needsHuman"), ""];
    case "escrow.released": return ["release", t("e_released", { p: who }), `→ ${d.amount}`];
    case "escrow.refunded": return ["refund", t("e_refunded", { r: esc(d.reason) }), `+${d.amount}`];
    case "provider.claim_contradicted": return ["deny", t("e_contra", { p: who }), ""];
    case "demo.reset": return ["", t("e_reset", { n: d.credits }), ""];
    default: return ["", esc(e.type), ""];
  }
}

function addEvent(e, remember = true) {
  if (remember) state.events.push(e);
  const [cls, text, amt] = describe(e);
  const li = document.createElement("li");
  li.className = cls;
  const time = new Date(e.ts ?? Date.now());
  li.innerHTML = `<time>${time.toLocaleTimeString(lang === "zh" ? "zh-CN" : "en-GB", { hour12: false })}</time><span>${text}</span><span class="amt">${esc(amt)}</span>`;
  $("timeline").prepend(li);
}

// ---------------- refresh ----------------

let refreshQueued = false;
function refresh() {
  if (refreshQueued) return;
  refreshQueued = true;
  setTimeout(async () => {
    refreshQueued = false;
    try { await Promise.all([renderLedger(), renderApprovals(), renderHuman(), renderTask(), renderReco()]); }
    catch (err) { toast(err.message); }
  }, 120);
}

function listen() {
  const es = new EventSource("/events?stream=1&after=" + (state.events.length ? state.events[state.events.length - 1].seq : 0));
  es.onmessage = (m) => {
    const e = JSON.parse(m.data);
    if (e.type === "demo.reset") { state.events = []; $("timeline").innerHTML = ""; }
    addEvent({ ...e, ts: e.ts ?? new Date().toISOString() });
    refresh();
  };
}

// ---------------- agent loop (what the OpenClaw plugin does, shown step by step) ----------------

async function waitForFinal(jobId) {
  for (;;) {
    const j = await api("GET", `/jobs/${jobId}`);
    if (["RELEASED", "REFUNDED", "CANCELLED"].includes(j.state)) return j;
    await sleep(500);
  }
}

async function runAgent() {
  if (!state.taskId || state.agentRunning) return;
  state.agentRunning = true;
  $("btn-agent").disabled = true;
  try {
    for (let round = 0; round < 5; round++) {
      const task = (await api("GET", `/tasks/${state.taskId}`)).task;
      if (task.status === "done") { toast(t("tDone")); break; }
      const reco = await renderReco();
      const pick = reco.ranked.find((p) => !p.skip);
      if (!pick) { toast(t("tNone")); break; }
      toast(t("tPick", { p: pick.name, a: pick.action_name, e: pick.expected_cost }));
      const hired = await api("POST", "/demo/hire", { task_id: state.taskId, provider_id: pick.provider_id, action: pick.action });
      if (hired.job.state === "PENDING_APPROVAL") toast(t("tWait"));
      const final = await waitForFinal(hired.job.id);
      if (final.state === "RELEASED") { toast(t("tDone")); break; }
      if (final.state === "CANCELLED") { toast(t("tCancel")); break; }
      await sleep(800);
    }
  } catch (err) {
    toast(`Agent: ${err.message}`);
  } finally {
    state.agentRunning = false;
    $("btn-agent").disabled = !state.taskId;
  }
}

// ---------------- wiring ----------------

document.addEventListener("click", async (ev) => {
  const el = ev.target.closest("button");
  if (!el) return;
  try {
    if (el.dataset.lang) {
      lang = el.dataset.lang;
      try { localStorage.setItem("a2r.lang", lang); } catch { /* ignore */ }
      applyI18n();
      return;
    }
    if (el.dataset.approve) { await api("POST", `/demo/approve/${el.dataset.approve}`); toast(t("tApproved")); }
    else if (el.dataset.reject) { await api("POST", `/jobs/${el.dataset.reject}/reject`); }
    else if (el.dataset.hire) {
      const r = await api("POST", "/demo/hire", { task_id: state.taskId, provider_id: el.dataset.hire, action: el.dataset.action });
      if (r?.job?.state === "PENDING_APPROVAL") toast(t("tWait"));
    }
    else if (el.id === "btn-claim") { humanClaim = await api("POST", "/demo/human/claim"); }
    else if (el.dataset.humanDone !== undefined) {
      const placed = el.dataset.humanDone === "1";
      await api("POST", `/demo/human/${humanClaim.job.id}/done`, { placed, note: placed ? "teleoperated the arm with the leader arm and placed the object" : "could not complete" });
      humanClaim = null;
    }
    else if (el.id === "btn-agent") { runAgent(); return; }
    else if (el.id === "btn-reset") {
      if (!confirm(t("resetConfirm"))) return;
      await api("POST", "/demo/reset");
      state.taskId = null;
      applyI18n();
      $("btn-agent").disabled = true;
    }
    else if (el.id === "ledger-chip") { const v = await api("GET", "/ledger/verify"); toast(v.ok ? t("verifyOk", { n: v.entries }) : t("verifyBad", { p: v.problems.join("; ") })); }
    refresh();
  } catch (err) { toast(err.message); }
});

$("task-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const f = new FormData(ev.target);
  try {
    const tk = await api("POST", "/tasks", { payer: state.session.payer, description: f.get("description"), object_type: f.get("object_type"), budget: Number(f.get("budget")) });
    state.taskId = tk.id;
    $("btn-agent").disabled = false;
    // In demo mode, let the simulated camera describe the scene (a real PineaCAM verifier does this itself).
    if (state.session?.simVerifier) api("POST", `/demo/scene/${tk.id}`, { obstacle: false }).catch(() => {});
    refresh();
  } catch (err) { toast(err.message); }
});

(async function init() {
  state.session = await api("GET", "/demo/session").catch(() => ({ enabled: false }));
  if (state.session.enabled) {
    state.token = state.session.operatorToken;
    $("stat-limit").textContent = state.session.policy.autoApproveLimit;
  }
  state.providers = (await api("GET", "/providers")).providers;
  const { tasks } = await api("GET", "/tasks");
  if (tasks.length) { state.taskId = tasks[0].id; $("btn-agent").disabled = !state.token || tasks[0].status !== "open"; }
  state.events = (await api("GET", "/events?after=0")).events;
  applyI18n();
  listen();
})();
