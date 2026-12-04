// A2R-PaymentPolicy dashboard. Plain JS, no build step. All text from the server is escaped before rendering
// (provider descriptions are untrusted: the demo includes one that tries prompt injection).
"use strict";

const state = {
  token: null,
  session: null,
  providers: [],
  taskId: null,
  agentRunning: false,
};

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
  const t = $("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), 4000);
}

const providerName = (id) => state.providers.find((p) => p.id === id)?.name ?? id;
const objectLabel = { "soft ball": "软球", cube: "方块", crawfish: "小龙虾玩偶", egg: "鸡蛋", cup: "杯子" };
const objLabel = (o) => objectLabel[o] ?? o;

// ---------------- price list ----------------

function renderPrices() {
  const blocked = new Set(state.session?.policy?.blocklist ?? []);
  const rows = [
    ["询价（HTTP 402 报价）", "Bazaar", 0],
    ["策略检查（预算、上限、黑名单）", "代码", 0],
    ...state.providers.map((p) => [
      p.kind === "human" ? "人工接手：主从臂遥操作" : `机器人执行：抓取放置`,
      p.name, p.price, blocked.has(p.id) ? "blocked" : "",
    ]),
    ["独立验证（摄像头 + MiniCPM-V）", "验证方", 0],
    ["验证失败 / 超时", "托管", "全额退回"],
  ];
  $("price-body").innerHTML = rows.map(([action, who, cost, cls]) => {
    const costText = typeof cost === "number" ? (cost === 0 ? `<span class="free">免费</span>` : `<span class="cost">${cost} 积分</span>`) : esc(cost);
    return `<tr class="${cls || ""}"><td>${esc(action)}${cls ? " <small>(已拉黑)</small>" : ""}</td><td>${esc(who)}</td><td class="num">${costText}</td></tr>`;
  }).join("");
}

// ---------------- recommendation ----------------

async function renderReco() {
  if (!state.taskId) return;
  const r = await api("GET", `/tasks/${state.taskId}/recommend`);
  $("reco").innerHTML = r.ranked.map((p, i) => `
    <li class="${p.skip ? "skipped" : i === 0 ? "top" : ""}">
      <span class="name">${esc(p.name)} · ${esc(p.action_name || p.action)}</span>
      <span class="exp">期望 <b>${p.expected_cost}</b> · 报价 ${p.price}</span>
      <span class="meta">成功率 ${(p.success_rate * 100).toFixed(0)}% · 历史 ${p.history.successes}/${p.history.attempts}${p.history.last_reason ? " · 上次：" + esc(p.history.last_reason) : ""}</span>
      ${p.skip ? `<span class="skip">跳过：${esc(p.skip)}</span>` : `<span class="meta"><button class="small" data-hire="${esc(p.provider_id)}" data-action="${esc(p.action)}">手动雇佣</button></span>`}
    </li>`).join("");
  return r;
}

// ---------------- attempts / workflow ----------------

const STEPS = [
  ["quote", "询价", "402 报价"],
  ["policy", "策略", "代码检查"],
  ["approve", "人工批准", "超上限时"],
  ["lock", "托管锁定", "扣积分"],
  ["run", "执行", "机器人/人"],
  ["verify", "独立验证", "看证据"],
  ["settle", "结算", "放款/退款"],
];

function stepClasses(a) {
  const s = a.state;
  const order = { PENDING_APPROVAL: 2, LOCKED: 3, RUNNING: 4, VERIFYING: 5, RELEASED: 7, REFUNDED: 7, CANCELLED: 2 };
  const reached = order[s] ?? 0;
  return STEPS.map(([key], i) => {
    if (key === "approve" && a.approved_by !== "human" && s !== "PENDING_APPROVAL") return "skip";
    if (key === "settle" && s === "RELEASED") return "good";
    if (key === "settle" && s === "REFUNDED") return "badstep";
    if (s === "CANCELLED" && key === "approve") return "badstep";
    if (i < reached) return "done";
    if (i === reached && !["RELEASED", "REFUNDED", "CANCELLED"].includes(s)) return "now";
    return "";
  });
}

const STATE_LABEL = {
  PENDING_APPROVAL: "等你批准", LOCKED: "已锁定，等执行", RUNNING: "执行中", VERIFYING: "验证中",
  RELEASED: "已放款", REFUNDED: "已退款", CANCELLED: "已取消",
};

async function renderTask() {
  if (!state.taskId) return;
  const ctx = await api("GET", `/tasks/${state.taskId}`);
  const t = ctx.task;
  $("current-task").innerHTML = `当前任务：<b>${esc(t.description)}</b>（${esc(objLabel(t.object_type))}）· 预算 ${t.budget} · 已占用 ${t.committed} · ${t.status === "done" ? "<b style='color:var(--ok)'>已完成</b>" : "进行中"}`;
  if (!ctx.attempts.length) { $("attempts").innerHTML = `<p class="empty">还没有雇佣</p>`; return ctx; }
  $("attempts").innerHTML = ctx.attempts.map((a, idx) => {
    const cls = stepClasses(a);
    const ev = a.evidence;
    return `<div class="attempt">
      <div class="attempt-head"><span>第 ${idx + 1} 次 · <b>${esc(providerName(a.provider_id))}</b> · ${esc(a.action_name || "")} · ${a.price} 积分</span><span>${esc(STATE_LABEL[a.state] ?? a.state)}</span></div>
      <div class="pipeline">${STEPS.map(([, label, sub], i) => `<div class="step ${cls[i]}">${label}<small>${sub}</small></div>`).join("")}</div>
      ${a.report ? `<div class="evidence">服务方自报：${esc(a.report.status)} · ${esc(a.report.note)}（不作为放款依据）</div>` : ""}
      ${ev ? `<div class="evidence">${ev.image_ref ? `<img src="${esc(ev.image_ref)}" alt="证据">` : ""}<span>验证：<b>${ev.done ? "完成" : "未完成"}</b> · 置信度 ${Math.round(ev.confidence * 100)}% · ${esc(ev.reason)}</span></div>` : ""}
    </div>`;
  }).join("");
  return ctx;
}

// ---------------- approvals ----------------

async function renderApprovals() {
  const { jobs } = await api("GET", "/jobs?state=PENDING_APPROVAL");
  $("approval-card").classList.toggle("active", jobs.length > 0);
  if (!jobs.length) { $("approvals").innerHTML = `<p class="empty">没有待批准的雇佣</p>`; return; }
  const limit = state.session?.policy?.autoApproveLimit;
  $("approvals").innerHTML = jobs.map((j) => `
    <div class="approval">
      <div>雇佣 <b>${esc(providerName(j.provider_id))}</b>，<b>${j.price} 积分</b>（超过自动上限 ${limit}）</div>
      <div class="actions">
        <button class="ok" data-approve="${esc(j.id)}">允许一次</button>
        <button class="bad" data-reject="${esc(j.id)}">拒绝</button>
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
      <div>任务：<b>${esc(context.task.description)}</b>（${esc(objLabel(context.task.object_type))}）· 报酬 <b>${job.price} 积分</b></div>
      ${prior.length ? `<div class="hint">接手前，你能看到之前的尝试：</div>` : ""}
      ${prior.map((a) => `<div class="prior"><b>${esc(providerName(a.provider_id))}</b>：${esc(STATE_LABEL[a.state] ?? a.state)}
        ${a.report ? `<br>自报：${esc(a.report.note)}` : ""}
        ${a.evidence ? `<br>验证：${esc(a.evidence.reason)}${a.evidence.image_ref ? `<br><img src="${esc(a.evidence.image_ref)}" alt="失败证据" style="width:120px;border-radius:6px;margin-top:4px">` : ""}` : ""}</div>`).join("")}
      <div class="hint">用主臂（leader arm）遥操作从臂完成任务，然后报告结果。是否放款仍由验证方决定。</div>
      <div class="human-actions">
        <button class="ok" data-human-done="1">已放好</button>
        <button class="bad" data-human-done="0">没放好 / 拒单</button>
      </div>
    </div>`;
    return;
  }
  const { jobs } = await api("GET", "/jobs?state=LOCKED");
  const mine = jobs.filter((j) => j.provider_id === "provider:human-expert");
  box.innerHTML = mine.length
    ? `<div class="human-task"><div>有 <b>${mine.length}</b> 个任务派给人工，报酬 ${mine[0].price} 积分</div><button class="primary" id="btn-claim">接单</button></div>`
    : `<p class="empty">没有派给人的任务</p>`;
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
  $("stat-ledger").textContent = verify.ok ? `✔ ${verify.entries} 条` : "✘ 被篡改";
  const short = (id) => (id === "system:escrow" ? "托管" : id === "system:mint" ? "发放" : id === state.session?.payer ? "我" : providerName(id));
  $("ledger").innerHTML = entries.slice().reverse().slice(0, 30).map((e) => `
    <li><span>#${e.seq}</span><span>${esc(short(e.from_acct))} → ${esc(short(e.to_acct))} · ${esc(e.reason)}<br><code>${esc(e.hash.slice(0, 16))}…</code></span><b class="num">${e.amount}</b></li>`).join("");
}

// ---------------- timeline ----------------

function describe(e) {
  const d = e.data;
  const who = (id) => esc(providerName(id));
  switch (e.type) {
    case "task.created": return ["", `发布任务「${esc(d.description)}」，预算 ${d.budget}`, ""];
    case "quote.issued": return ["", `询价：${who(d.provider_id)} 报价 ${d.price} 积分（HTTP 402，尚未扣款）`, ""];
    case "hire.denied": return ["deny", `策略拒绝 ${who(d.provider_id)}：${esc((d.reasons || []).join("；"))}`, "0"];
    case "hire.needs_approval": return ["approval", `需要你批准：${who(d.provider_id)} ${d.price} 积分（超过自动上限）`, ""];
    case "hire.rejected": return ["deny", `你拒绝了这次雇佣`, ""];
    case "hire.approval_timeout": return ["deny", `审批超时，已取消`, ""];
    case "escrow.locked": return ["lock", `托管锁定 → ${who(d.provider_id)}${d.approved_by === "human" ? "（已获你批准）" : ""}`, `−${d.amount}`];
    case "job.started": return ["", `${who(d.provider_id)} 开始执行`, ""];
    case "job.reported": return ["", `${who(d.provider_id)} 自报：${d.status === "done" ? "完成" : "失败"}${d.note ? "（" + esc(d.note) + "）" : ""}`, ""];
    case "evidence.received": return ["", `验证方：${d.done ? "完成" : "未完成"}，置信度 ${Math.round(d.confidence * 100)}% — ${esc(d.reason)}`, ""];
    case "evidence.needs_human": return ["approval", `证据不确定，等人工确认`, ""];
    case "escrow.released": return ["release", `托管放款给 ${who(d.provider_id)}（有验证证据）`, `→ ${d.amount}`];
    case "escrow.refunded": return ["refund", `退款给我：${esc(d.reason)}`, `+${d.amount}`];
    case "provider.claim_contradicted": return ["deny", `${who(d.provider_id)} 自称完成但验证不通过，信誉 −2`, ""];
    case "demo.reset": return ["", `演示已重置，发放 ${d.credits} 演示积分`, ""];
    default: return ["", esc(e.type), ""];
  }
}

function addEvent(e) {
  const [cls, text, amt] = describe(e);
  const li = document.createElement("li");
  li.className = cls;
  const t = new Date(e.ts ?? Date.now());
  li.innerHTML = `<time>${t.toLocaleTimeString("zh-CN", { hour12: false })}</time><span>${text}</span><span class="amt">${esc(amt)}</span>`;
  $("timeline").prepend(li);
}

// ---------------- refresh ----------------

let refreshQueued = false;
function refresh() {
  if (refreshQueued) return;
  refreshQueued = true;
  setTimeout(async () => {
    refreshQueued = false;
    try {
      await Promise.all([renderLedger(), renderApprovals(), renderHuman(), renderTask(), renderReco()]);
    } catch (err) { toast(err.message); }
  }, 120);
}

function listen() {
  const es = new EventSource("/events?stream=1");
  es.onmessage = (m) => {
    const e = JSON.parse(m.data);
    if (e.type === "demo.reset") { $("timeline").innerHTML = ""; }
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
      if (task.status === "done") { toast("任务完成"); break; }
      const reco = await renderReco();
      const pick = reco.ranked.find((p) => !p.skip);
      if (!pick) { toast("没有可雇佣的服务方：预算不足或都已失败，Agent 停下来向你报告"); break; }
      toast(`Agent 选择 ${pick.name} · ${pick.action_name}（期望花费 ${pick.expected_cost}）`);
      const hired = await api("POST", "/demo/hire", { task_id: state.taskId, provider_id: pick.provider_id, action: pick.action });
      if (hired.job.state === "PENDING_APPROVAL") toast("超过自动付款上限，等你在右侧批准");
      const final = await waitForFinal(hired.job.id);
      if (final.state === "RELEASED") { toast("验证通过，已放款，任务完成"); break; }
      if (final.state === "CANCELLED") { toast("雇佣被拒绝，Agent 停止"); break; }
      await sleep(800);
    }
  } catch (err) {
    toast(`Agent：${err.message}`);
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
    if (el.dataset.approve) { await api("POST", `/demo/approve/${el.dataset.approve}`); toast("已批准，积分进入托管"); }
    else if (el.dataset.reject) { await api("POST", `/jobs/${el.dataset.reject}/reject`); }
    else if (el.dataset.hire) {
      const r = await api("POST", "/demo/hire", { task_id: state.taskId, provider_id: el.dataset.hire, action: el.dataset.action });
      if (r?.job?.state === "PENDING_APPROVAL") toast("超过自动付款上限，等你批准");
    }
    else if (el.id === "btn-claim") { humanClaim = await api("POST", "/demo/human/claim"); }
    else if (el.dataset.humanDone !== undefined) {
      const placed = el.dataset.humanDone === "1";
      await api("POST", `/demo/human/${humanClaim.job.id}/done`, { placed, note: placed ? "teleoperated the arm with the leader arm and placed the object" : "could not complete" });
      humanClaim = null;
    }
    else if (el.id === "btn-agent") { runAgent(); return; }
    else if (el.id === "btn-reset") {
      if (!confirm("清空所有任务、账本和历史记录，重新发放 30 演示积分？")) return;
      await api("POST", "/demo/reset");
      state.taskId = null;
      $("attempts").innerHTML = `<p class="empty">还没有雇佣</p>`;
      $("reco").innerHTML = `<li class="empty">发布任务后显示</li>`;
      $("current-task").textContent = "还没有任务";
      $("btn-agent").disabled = true;
    }
    else if (el.id === "ledger-chip") { const v = await api("GET", "/ledger/verify"); toast(v.ok ? `账本校验通过：${v.entries} 条记录，哈希与余额全部一致` : `账本异常：${v.problems.join("；")}`); }
    refresh();
  } catch (err) { toast(err.message); }
});

$("task-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const f = new FormData(ev.target);
  try {
    const t = await api("POST", "/tasks", { payer: state.session.payer, description: f.get("description"), object_type: f.get("object_type"), budget: Number(f.get("budget")) });
    state.taskId = t.id;
    $("btn-agent").disabled = false;
    refresh();
  } catch (err) { toast(err.message); }
});

(async function init() {
  state.session = await api("GET", "/demo/session").catch(() => ({ enabled: false }));
  if (!state.session.enabled) {
    $("mode").textContent = "只读模式（未开启演示或不在本机）";
  } else {
    state.token = state.session.operatorToken;
    $("mode").textContent = `演示模式 · 仿真机械臂${state.session.simArm ? "开" : "关"} · 仿真验证${state.session.simVerifier ? "开" : "关"}`;
    $("stat-limit").textContent = state.session.policy.autoApproveLimit;
  }
  state.providers = (await api("GET", "/providers")).providers;
  renderPrices();
  const { tasks } = await api("GET", "/tasks");
  if (tasks.length && tasks[0].status === "open") { state.taskId = tasks[0].id; $("btn-agent").disabled = !state.token; }
  const { events } = await api("GET", "/events?after=0");
  events.forEach(addEvent);
  listen();
  refresh();
})();
