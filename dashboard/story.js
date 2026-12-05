// A2R-PaymentProtocol · animated demo.
// Story mode plays a scripted scenario with no backend (the fallback if the hardware fails on stage).
// Live mode drives the same animations from the server's real event stream.
"use strict";

// ---------------------------------------------------------------- i18n
const I18N = {
  zh: {
    compare: "成本对比 →",
    evHead: "真实证据 · 松果 CAM + MiniCPM-V", evBefore: "动作前：识别到泡沫块，路径通畅", evDone: "竖起来了：完成 → 放款", evRefund: "仍平躺：未完成 → 退款", evNote: "现场真实照片；②③中木块由人手摆放，代替机械臂动作。",
    tagline: "Agent 雇机器人做物理任务：先看环境，先派最省钱的动作；失败升级，最后交给人；积分托管，有证据才付款",
    modeStory: "剧本动画", modeLive: "实时联动", console: "控制台 →",
    agentSub: "你的个人 Agent", agentModel: "DeepSeek · 插件", wallet: "钱包（演示积分）",
    policy: "策略", policySub: "预算 · 上限 · 黑名单", escrow: "托管", credits: "积分",
    camSub: "看环境 · 判完成", ladder: "动作阶梯 · 由便宜到贵",
    e1Title: "① 机械臂 · 简单抓取", e1Sub: "直线路径，最快最省", e2Title: "② 机械臂 · 精细抓取",
    e2Sub: "慢速接近 · 柔性夹持 · 绕障", e3Title: "③ 人工 · 主从臂遥操作", e3Sub: "人扳主臂，从臂照做",
    sceneTitle: "桌面（松果 CAM 视角）", box: "盒子", ledger: "账本 · 每条记录带上一条的哈希",
    approvalHead: "OpenClaw · 需要你批准", allowOnce: "允许一次", deny: "拒绝",
    sQuote: "报价 402", sApprove: "人工批准", sLocked: "托管锁定", sRunning: "执行", sVerifying: "独立验证", sReleased: "放款", sRefunded: "退款",
    play: "▶ 播放", pause: "⏸ 暂停", next: "下一步", restart: "↺ 重播", speed: "速度", scenario: "场景",
    scBall: "软球：逐级升级到人工", scObstacle: "小龙虾 + 障碍物：先绕障",
    objBall: "软球", objCrawfish: "小龙虾玩偶", objCube: "方块", obstacle: "桌上有障碍物",
    liveStart: "开始实时演示", humanDone: "人工完成（主从臂）",
    budgetHead: "本任务的钱", budget: "预算", lockedNow: "托管中", paid: "已支付", refunded: "已退回",
    planHead: "派单计划 · 期望花费", thAction: "动作", thPrice: "报价", thRate: "成功率", thExp: "期望",
    planHint: "期望花费 = 报价 + (1 − 成功率) × 人工报价。成功率来自服务方声明 + 同类物体的历史。",
    stepOf: "第 {n} / {m} 步", walletLbl: "钱包",
    st_idle: "待命", st_pick: "已选中", st_run: "执行中", st_fail: "失败·已退款", st_ok: "完成·收款 +{n}", st_skip: "跳过", st_wait: "等批准",
    rate: "成功率 {r}%", quote: "402 报价 {n} 积分", ok: "✓ 完成 {s}", no: "✗ 未完成 {s}",
    polOk: "{p} ≤ 上限 {l} ✓", polAsk: "{p} > 上限 {l} → 问你", selfDone: "自报：完成（不算数）",
    sceneClear: "软球 · 路径通畅", sceneBlocked: "杯子挡路 → 需绕障", sceneNoteBall: "软而圆，简单抓取可能打滑", sceneNoteCup: "直线路径被杯子挡住",
    handoff: "已看过 ①② 的失败证据",
    // narration
    n_intro_t: "A2R：让 Agent 为物理任务付费", n_intro_b: "未来每个人都会有好几台机器人，就像今天有好几个 Agent。派谁、用什么动作、花多少钱、怎么确认真的做完了，就变得重要。你的 OpenClaw 要在真实世界办一件事。它会先看环境，再从最便宜的动作开始雇机器人；失败就升级，最后交给人。钱先进托管，只有松果 CAM 判定完成才付款。",
    n_task_t: "1 · 你下达任务", n_task_b: "在聊天里告诉 OpenClaw：把桌上的软球放进盒子，预算 8 积分。",
    n_scene_t: "2 · 松果 CAM 先看环境", n_scene_b: "任务开始前，摄像头扫描桌面：目标是软球，路径通畅；但软球又软又圆，简单抓取可能打滑。",
    n_plan_t: "3 · 按期望花费排序", n_plan_b: "简单抓取 1 积分、成功率 40%，期望 3.4；精细抓取期望 3.6；人工期望 4。先派性价比最高的：① 简单抓取。",
    n_quote_t: "4 · 询价：HTTP 402", n_quote_b: "机械臂先返回 402 报价：1 积分。这只是报价，还没有扣钱。",
    n_pol1_t: "5 · 策略检查（在代码里）", n_pol1_b: "1 积分 ≤ 自动付款上限 2，在预算内，不在黑名单：直接放行。模型改不了这些规则。",
    n_lock1_t: "6 · 托管锁定", n_lock1_b: "1 积分从钱包进入托管。机器人还拿不到这笔钱。",
    n_run1_t: "7 · 机械臂执行简单抓取", n_run1_b: "机械臂直线下抓……软球在提起时滑落。机械臂自报“完成”，但服务方的自报不算数。",
    n_ver1_t: "8 · 松果 CAM 独立验证", n_ver1_b: "摄像头拍照，MiniCPM-V 判定：球不在盒子里（完成度 0.15）。",
    n_ref1_t: "9 · 退款，记住失败", n_ref1_b: "托管自动退回 1 积分。失败被记下：这个动作对软球不行。",
    n_up2_t: "10 · 升级到更复杂的动作", n_up2_b: "改派 ② 精细抓取：慢速接近、柔性夹持。报价 2 积分，仍在自动上限内，锁定 2 积分。",
    n_run2_t: "11 · 精细抓取也失败", n_run2_b: "这次把球带到了盒边，但在盒沿滑落。验证不通过，再退回 2 积分。",
    n_up3_t: "12 · 升级到人工，需要你批准", n_up3_b: "人工遥操作报价 4 积分，超过自动上限 2。OpenClaw 在聊天里弹出官方审批按钮——由 Gateway 处理，模型无法替你点。",
    n_lock3_t: "13 · 你点了“允许一次”", n_lock3_b: "4 积分进入托管。",
    n_run3_t: "14 · 人用主臂接手，带着完整现场", n_run3_b: "接手的人先看到 ①② 的失败照片和原因，再扳动主臂，让从臂把球稳稳放进盒子。",
    n_ver3_t: "15 · 验证通过，放款", n_ver3_b: "松果 CAM 判定完成（0.95）。托管把 4 积分付给接手的人。没有证据，就不会有这一步。",
    n_sum_t: "结果", n_sum_b: "尝试 3 次：支付 4，退回 3，账本每条哈希都可校验。下次再遇到软球，Agent 会直接派人工，少走两次弯路。",
    n_ob_task_b: "在聊天里告诉 OpenClaw：把小龙虾玩偶放进盒子，预算 6 积分。",
    n_ob_scene_b: "摄像头发现一个杯子挡在直线路径上。简单抓取会撞上去，必须绕障。",
    n_ob_plan_b: "① 简单抓取因障碍物被排除（还没花一分钱）。② 精细抓取会绕开杯子，期望 3.0，低于人工的 4。",
    n_ob_run_b: "精细抓取从杯子上方绕过去，把小龙虾放进了盒子。",
    n_ob_ver_b: "松果 CAM 判定完成（0.92），托管把 2 积分付给机械臂服务方。",
    n_ob_sum_b: "先看环境，就避免了一次注定失败的尝试：只花 2 积分，一次成功。",
    live_idle: "实时模式：动画由服务端真实事件驱动。需要在本机启动服务（演示模式）。",
    live_off: "未连接到服务或不在本机：请先启动服务，再刷新页面。",
    live_run: "实时运行中……", live_done: "任务完成。", live_need_human: "人工遥操作已锁定：完成后点“人工完成”。",
  },
  en: {
    compare: "Cost comparison →",
    evHead: "Real evidence · PineaCAM + MiniCPM-V", evBefore: "Before: foam block found, path clear", evDone: "Standing upright: done → released", evRefund: "Still lying flat: not done → refunded", evNote: "Real photos from the venue; in 2 and 3 the block was placed by hand, standing in for the arm.",
    tagline: "Agents hire robots for physical tasks: look first, send the cheapest action; escalate on failure, then hand to a human; credits in escrow, paid only on evidence",
    modeStory: "Story", modeLive: "Live", console: "Console →",
    agentSub: "your personal agent", agentModel: "DeepSeek · plugin", wallet: "wallet (demo credits)",
    policy: "Policy", policySub: "budget · limit · blocklist", escrow: "Escrow", credits: "credits",
    camSub: "sees scene · judges done", ladder: "ACTION LADDER · CHEAP TO COSTLY",
    e1Title: "① Arm · simple grasp", e1Sub: "straight path, fastest, cheapest", e2Title: "② Arm · careful grasp",
    e2Sub: "slow · soft grip · avoids obstacles", e3Title: "③ Human · teleop", e3Sub: "a person moves the leader arm",
    sceneTitle: "Table (PineaCAM view)", box: "box", ledger: "LEDGER · each entry carries the previous hash",
    approvalHead: "OpenClaw · your approval needed", allowOnce: "Allow once", deny: "Deny",
    sQuote: "Quote 402", sApprove: "Human approval", sLocked: "Escrow locked", sRunning: "Running", sVerifying: "Verifying", sReleased: "Released", sRefunded: "Refunded",
    play: "▶ Play", pause: "⏸ Pause", next: "Next", restart: "↺ Restart", speed: "Speed", scenario: "Scenario",
    scBall: "Soft ball: escalate to a human", scObstacle: "Crawfish + obstacle: plan around it",
    objBall: "soft ball", objCrawfish: "crawfish toy", objCube: "cube", obstacle: "obstacle on the table",
    liveStart: "Start live run", humanDone: "Human done (leader arm)",
    budgetHead: "Money for this task", budget: "budget", lockedNow: "in escrow", paid: "paid", refunded: "refunded",
    planHead: "Dispatch plan · expected cost", thAction: "Action", thPrice: "Price", thRate: "Success", thExp: "Expected",
    planHint: "Expected cost = price + (1 − success rate) × human price. Success rate = provider claim + history on this kind of object.",
    stepOf: "Step {n} / {m}", walletLbl: "wallet",
    st_idle: "idle", st_pick: "selected", st_run: "running", st_fail: "failed · refunded", st_ok: "done · paid +{n}", st_skip: "skipped", st_wait: "awaiting approval",
    rate: "success {r}%", quote: "402 quote {n} credits", ok: "✓ done {s}", no: "✗ not done {s}",
    polOk: "{p} ≤ limit {l} ✓", polAsk: "{p} > limit {l} → ask you", selfDone: "self-report: done (not trusted)",
    sceneClear: "soft ball · path clear", sceneBlocked: "cup in the way → go around", sceneNoteBall: "soft and round: a simple grasp may slip", sceneNoteCup: "the straight path is blocked by a cup",
    handoff: "saw ① ② failure evidence",
    n_intro_t: "A2R: agents paying for physical work", n_intro_b: "Soon everyone will have several robots, the way we already run several agents. Which one to send, with which motion, for what price, and how to know it really got done, starts to matter. Your OpenClaw has a job in the real world. It looks at the scene, hires the cheapest robot action first, escalates on failure, and finally hands over to a human. Credits sit in escrow and are paid only when PineaCAM confirms the job is done.",
    n_task_t: "1 · You give the task", n_task_b: "In chat you tell OpenClaw: put the soft ball on the table into the box, budget 8 credits.",
    n_scene_t: "2 · PineaCAM looks first", n_scene_b: "Before anything is paid, the camera scans the table: the target is a soft ball, the path is clear, but a soft, round ball may slip out of a simple grasp.",
    n_plan_t: "3 · Rank by expected cost", n_plan_b: "Simple grasp: 1 credit, 40% success, expected 3.4. Careful grasp: expected 3.6. Human: expected 4. Best value first: ① simple grasp.",
    n_quote_t: "4 · Quote: HTTP 402", n_quote_b: "The arm answers with a 402 quote: 1 credit. A quote only; nothing is paid yet.",
    n_pol1_t: "5 · Policy check (in code)", n_pol1_b: "1 credit ≤ auto-approve limit 2, within budget, not blocked: allowed. The model cannot change these rules.",
    n_lock1_t: "6 · Escrow lock", n_lock1_b: "1 credit moves from the wallet into escrow. The robot cannot touch it yet.",
    n_run1_t: "7 · The arm tries a simple grasp", n_run1_b: "Straight down… the soft ball slips out on the lift. The arm reports “done”, but a provider's own report never counts.",
    n_ver1_t: "8 · PineaCAM verifies independently", n_ver1_b: "The camera takes a photo; MiniCPM-V says: the ball is not in the box (score 0.15).",
    n_ref1_t: "9 · Refund, and remember", n_ref1_b: "Escrow refunds 1 credit automatically. The failure is recorded: this action does not work for soft balls.",
    n_up2_t: "10 · Escalate to a harder action", n_up2_b: "Next: ② careful grasp, slow approach and soft grip. 2 credits, still within the auto limit: 2 credits locked.",
    n_run2_t: "11 · The careful grasp fails too", n_run2_b: "This time the ball reaches the box but slips off the rim. Verification fails; 2 credits refunded.",
    n_up3_t: "12 · Escalate to a human: you approve", n_up3_b: "Teleoperation costs 4 credits, above the auto limit of 2. OpenClaw shows its official approval buttons in chat; the Gateway handles them and the model cannot press them for you.",
    n_lock3_t: "13 · You pressed “Allow once”", n_lock3_b: "4 credits move into escrow.",
    n_run3_t: "14 · A person takes over, with full context", n_run3_b: "The operator first sees the photos and reasons of attempts ① and ②, then moves the leader arm so the follower arm places the ball in the box.",
    n_ver3_t: "15 · Verified: release", n_ver3_b: "PineaCAM confirms (0.95). Escrow pays 4 credits to the operator. Without evidence, this step never happens.",
    n_sum_t: "Result", n_sum_b: "3 attempts: 4 paid, 3 refunded, every ledger hash verifiable. Next time a soft ball comes up, the agent goes straight to the human and skips two wasted tries.",
    n_ob_task_b: "In chat you tell OpenClaw: put the crawfish toy into the box, budget 6 credits.",
    n_ob_scene_b: "The camera sees a cup standing on the straight path. A simple grasp would hit it; the arm must go around.",
    n_ob_plan_b: "① Simple grasp is ruled out by the obstacle before a single credit is spent. ② Careful grasp goes around the cup: expected 3.0, below the human's 4.",
    n_ob_run_b: "The careful grasp lifts over the cup and puts the crawfish into the box.",
    n_ob_ver_b: "PineaCAM confirms (0.92); escrow pays 2 credits to the arm's owner.",
    n_ob_sum_b: "Looking first avoided an attempt that was bound to fail: 2 credits, first try.",
    live_idle: "Live mode: animations follow the server's real events. Start the server (demo mode) on this computer.",
    live_off: "Not connected to the server, or not on this computer. Start the server, then reload.",
    live_run: "Running live…", live_done: "Task complete.", live_need_human: "Teleoperation locked: press “Human done” when finished.",
  },
};

let lang = "zh";
try { lang = localStorage.getItem("a2r.lang") || (navigator.language.startsWith("zh") ? "zh" : "en"); } catch { /* storage blocked */ }
const urlArgs = new URLSearchParams(location.search);
if (urlArgs.get("lang") === "en" || urlArgs.get("lang") === "zh") lang = urlArgs.get("lang");

function t(key, vars = {}) {
  const s = (I18N[lang] && I18N[lang][key]) ?? I18N.zh[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ""));
}

function applyI18n() {
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll("[data-lang]").forEach((b) => b.classList.toggle("on", b.dataset.lang === lang));
  $("btn-play").textContent = player.playing ? t("pause") : t("play");
  renderPlan(view.plan);
  refreshLabels();
  if (view.narr) narrate(view.narr.key, view.narr.n, view.narr.m, true);
}

// ---------------------------------------------------------------- helpers
const $ = (id) => document.getElementById(id);
const SVGNS = "http://www.w3.org/2000/svg";
let speed = 1;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms / speed));
const shortHash = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, "0")).join("");

// Time-based animation. Uses requestAnimationFrame when the page is visible and falls back to timers
// when it is hidden (browsers pause animation frames in background tabs), so a run never stalls.
function tween(ms, step) {
  return new Promise((resolve) => {
    const dur = ms / speed;
    const start = performance.now();
    const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
    function tick() {
      const k = Math.min(1, (performance.now() - start) / dur);
      step(ease(k));
      if (k >= 1) { resolve(); return; }
      if (document.hidden) setTimeout(tick, 16); else requestAnimationFrame(tick);
    }
    tick();
  });
}

// ---------------------------------------------------------------- view state
const view = {
  wallet: 30, escrow: 0, budget: 8, paid: 0, refunded: 0, ledger: [],
  plan: [], narr: null, labels: {}, execState: { e1: ["idle"], e2: ["idle"], e3: ["idle"] },
};

function setWallet(v) { view.wallet = v; $("t-wallet").textContent = v; }
function setEscrow(v) { view.escrow = v; $("t-escrow").textContent = v; updateMeter(); }
function updateMeter() {
  const b = Math.max(view.budget, 1);
  $("m-paid").style.width = `${(view.paid / b) * 100}%`;
  $("m-locked").style.width = `${(view.escrow / b) * 100}%`;
  $("v-budget").textContent = view.budget; $("v-locked").textContent = view.escrow;
  $("v-paid").textContent = view.paid; $("v-refunded").textContent = view.refunded;
}

function active(id, on = true) { $(id).classList.toggle("active", on); }
function nodeClass(id, cls, on = true) { $(id).classList.toggle(cls, on); }

const flows = new Set();
function flow(ids, tone = "") {
  const list = Array.isArray(ids) ? ids : [ids];
  for (const id of list) { const p = $(id); p.classList.add("flow"); if (tone) p.classList.add(tone); flows.add(id); }
}
function clearFlows() {
  for (const id of flows) { const p = $(id); p.classList.remove("flow", "ok", "bad", "warn"); }
  flows.clear();
}

// labels stored as {key, vars, tone} so they re-render on language switch
function label(id, key, vars = {}, tone = "") { view.labels[id] = { key, vars, tone }; refreshLabels(); }
function clearLabel(id) { delete view.labels[id]; const el = $(id); if (el) { el.textContent = ""; } }
function refreshLabels() {
  for (const [id, l] of Object.entries(view.labels)) {
    const el = $(id); if (!el) continue;
    if (el.dataset.base === undefined) el.dataset.base = el.getAttribute("class") || "";
    el.textContent = l.key ? t(l.key, l.vars) : "";
    el.setAttribute("class", `${el.dataset.base} ${l.tone || ""}`.trim());
  }
  for (const e of ["e1", "e2", "e3"]) {
    const [st, n] = view.execState[e];
    const el = $(`t-${e}-state`);
    el.textContent = t(`st_${st}`, { n });
    el.setAttribute("class", `estate ${{ ok: "ok", fail: "bad", run: "run", wait: "run", skip: "skip", pick: "run" }[st] || ""}`);
  }
}
function execState(e, st, n) {
  view.execState[e] = [st, n];
  ["pick", "ok", "bad", "dim"].forEach((c) => nodeClass(`n-${e}`, c, false));
  if (st === "pick" || st === "run" || st === "wait") nodeClass(`n-${e}`, "pick");
  if (st === "ok") nodeClass(`n-${e}`, "ok");
  if (st === "fail") nodeClass(`n-${e}`, "bad");
  if (st === "skip") nodeClass(`n-${e}`, "dim");
  refreshLabels();
}

function fsm(state) {
  document.querySelectorAll("#fsm span").forEach((s) => s.classList.toggle("on", s.dataset.s === state));
}

function narrate(key, n, m, silent) {
  view.narr = { key, n, m };
  $("stepno").textContent = n ? t("stepOf", { n, m }) : "";
  $("n-title").textContent = t(`${key}_t`);
  $("n-body").textContent = t(`${key}_b`);
  void silent;
}

function bubble(lineKey, sub) {
  view.bubble = { lineKey, sub };
  $("t-bubble1").textContent = lineKey ? t(lineKey) : "";
  $("t-bubble2").textContent = sub || "";
  $("bubble").setAttribute("opacity", lineKey ? "1" : "0");
}

// ---------------------------------------------------------------- coins
async function coin(pathId, amount, tone = "", reverse = false, ms = 1100) {
  const path = $(pathId);
  const len = path.getTotalLength();
  const g = document.createElementNS(SVGNS, "g");
  g.setAttribute("class", `coin ${tone}`);
  g.innerHTML = `<circle r="14"></circle><text>${amount}</text>`;
  $("coins").appendChild(g);
  await tween(ms, (k) => {
    const p = path.getPointAtLength((reverse ? 1 - k : k) * len);
    g.setAttribute("transform", `translate(${p.x},${p.y})`);
  });
  g.remove();
}

// ---------------------------------------------------------------- table scene
const HOME = { gx: 1046, gy: 214, bx: 1046, by: 332 };
const scene = { gx: HOME.gx, gy: HOME.gy, bx: HOME.bx, by: HOME.by, human: false };
function drawScene() {
  $("gripper").setAttribute("transform", `translate(${scene.gx},${scene.gy})`);
  $("ball").setAttribute("cx", scene.bx); $("ball").setAttribute("cy", scene.by);
  document.querySelectorAll("#gripper .arm").forEach((a) => a.style.stroke = scene.human ? "var(--accent2)" : "");
}
function resetScene(obstacle = false) {
  Object.assign(scene, HOME, { human: false });
  $("cup").setAttribute("opacity", obstacle ? "1" : "0");
  drawScene();
}
async function moveGripper(x, y, ms, carry = false) {
  const g0 = { x: scene.gx, y: scene.gy };
  await tween(ms, (k) => {
    scene.gx = g0.x + (x - g0.x) * k; scene.gy = g0.y + (y - g0.y) * k;
    if (carry) { scene.bx = scene.gx; scene.by = scene.gy + 22; }
    drawScene();
  });
}
async function dropBall(x, y, ms = 420) {
  const b0 = { x: scene.bx, y: scene.by };
  await tween(ms, (k) => { scene.bx = b0.x + (x - b0.x) * k; scene.by = b0.y + (y - b0.y) * k * k; drawScene(); });
}
async function armAttempt(kind) {
  // kind: drop (slips on lift) | rim (slips at the box edge) | place | over (around the cup, then place)
  await moveGripper(HOME.bx, 300, 600);
  await sleep(150);
  await moveGripper(HOME.bx, 262, 450, true);
  if (kind === "drop") { await moveGripper(1080, 250, 450, true); await dropBall(1072, 332); await moveGripper(HOME.gx, HOME.gy, 500); return; }
  if (kind === "rim") { await moveGripper(1112, 268, 650, true); await dropBall(1098, 332); await moveGripper(HOME.gx, HOME.gy, 500); return; }
  if (kind === "over") { await moveGripper(1086, 224, 520, true); }
  await moveGripper(1138, 268, 650, true);
  await dropBall(1138, 326, 380);
  await moveGripper(HOME.gx, HOME.gy, 500);
}
async function liftAttempt() {
  await moveGripper(HOME.bx, 300, 600);
  await sleep(150);
  await moveGripper(HOME.bx, 262, 450, true);
}
async function finishAttempt(done, obstacle) {
  if (!done) { await moveGripper(1080, 250, 450, true); await dropBall(1072, 332); await moveGripper(HOME.gx, HOME.gy, 500); return; }
  if (obstacle) await moveGripper(1086, 224, 520, true);
  await moveGripper(1138, 268, 650, true);
  await dropBall(1138, 326, 380);
  await moveGripper(HOME.gx, HOME.gy, 500);
}

async function scan() {
  const s = $("scanline");
  s.setAttribute("opacity", "1");
  await tween(1300, (k) => s.setAttribute("y", 198 + k * 150));
  s.setAttribute("opacity", "0");
}

// ---------------------------------------------------------------- approval popup
let approvalResolver = null;
function showApproval(price, limit) {
  $("t-approval").textContent = lang === "zh" ? `雇佣人工遥操作 ${price} 积分（上限 ${limit}）` : `Hire teleoperation for ${price} credits (limit ${limit})`;
  $("approval").setAttribute("opacity", "1");
  $("approval").setAttribute("pointer-events", "all");
  return new Promise((resolve) => { approvalResolver = resolve; });
}
function hideApproval() { $("approval").setAttribute("opacity", "0"); $("approval").setAttribute("pointer-events", "none"); }
async function pressAllow() {
  $("btn-allow").classList.add("pressed");
  await sleep(350);
  $("btn-allow").classList.remove("pressed");
  hideApproval();
  if (approvalResolver) { const r = approvalResolver; approvalResolver = null; r(true); }
}

// ---------------------------------------------------------------- ledger chain
function ledgerReset(first) {
  view.ledger = [];
  $("ledger").querySelectorAll(".block, .link").forEach((n) => n.remove());
  if (first) ledgerAdd(first.kind, first.amount, first.text);
}
function ledgerAdd(kind, amount, text) {
  const i = view.ledger.length;
  view.ledger.push({ kind, amount, text });
  const x = 40 + (i % 10) * 114;
  const y = 600;
  if (i % 10 > 0) {
    const l = document.createElementNS(SVGNS, "line");
    l.setAttribute("class", "link");
    l.setAttribute("x1", x - 14); l.setAttribute("y1", y + 17); l.setAttribute("x2", x); l.setAttribute("y2", y + 17);
    $("ledger").appendChild(l);
  }
  const g = document.createElementNS(SVGNS, "g");
  g.setAttribute("class", `block ${kind}`);
  g.innerHTML = `<rect x="${x}" y="${y}" width="100" height="34" rx="6"></rect>
    <text x="${x + 50}" y="${y + 15}">#${i + 1} ${text}</text>
    <text x="${x + 50}" y="${y + 28}" class="h">${shortHash()}…</text>`;
  $("ledger").appendChild(g);
}

// ---------------------------------------------------------------- plan table
function renderPlan(rows) {
  view.plan = rows || [];
  $("plan-body").innerHTML = view.plan.map((r) => `
    <tr class="${r.status || ""}">
      <td>${t(r.label)}</td><td class="num">${r.price}</td>
      <td class="num">${r.rate == null ? "–" : Math.round(r.rate * 100) + "%"}</td>
      <td class="num">${r.status === "skip" ? t("st_skip") : r.exp == null ? "–" : r.exp.toFixed(1)}</td>
    </tr>`).join("");
}
const planRow = (key, price, rate, status) => ({
  key, label: `${key}Title`, price, rate, status,
  exp: rate == null ? null : key === "e3" ? price : price + (1 - rate) * 4,
});

// ---------------------------------------------------------------- reset
function resetStage(budget = 8, obstacle = false) {
  clearFlows(); hideApproval();
  view.labels = {};
  ["lbl-quote", "lbl-verdict", "lbl-scene", "t-policy", "t-cam", "t-scene", "t-e1-rate", "t-e2-rate", "t-e3-rate"].forEach((id) => { const el = $(id); if (el) el.textContent = ""; });
  $("t-policy").textContent = t("policySub"); $("t-policy").style.fill = ""; $("t-cam").textContent = t("camSub");
  ["n-agent", "n-policy", "n-escrow", "n-cam", "n-e1", "n-e2", "n-e3"].forEach((id) => ["active", "ok", "bad", "pick", "dim"].forEach((c) => nodeClass(id, c, false)));
  view.execState = { e1: ["idle"], e2: ["idle"], e3: ["idle"] };
  view.budget = budget; view.paid = 0; view.refunded = 0;
  setWallet(30); setEscrow(0); updateMeter();
  bubble(null); fsm(null); resetScene(obstacle);
  ledgerReset({ kind: "", amount: 30, text: lang === "zh" ? "发放 30" : "issue 30" });
  renderPlan([]);
  refreshLabels();
}

// ---------------------------------------------------------------- story scripts
const L = 2; // auto-approve limit

async function lockCoin(e, amount) {
  flow("p-wallet", "warn");
  await coin("p-wallet", amount, "", false);
  setWallet(view.wallet - amount); setEscrow(view.escrow + amount);
  ledgerAdd("lock", amount, lang === "zh" ? `锁定 −${amount}` : `lock −${amount}`);
  fsm("LOCKED"); clearFlows();
  void e;
}
async function refundCoin(e, amount) {
  flow("p-wallet", "bad");
  await coin("p-wallet", amount, "bad", true);
  setEscrow(view.escrow - amount); setWallet(view.wallet + amount);
  view.refunded += amount; updateMeter();
  ledgerAdd("refund", amount, lang === "zh" ? `退款 +${amount}` : `refund +${amount}`);
  fsm("REFUNDED"); execState(e, "fail"); clearFlows();
}
async function releaseCoin(e, amount) {
  flow(`p-${e}`, "ok");
  await coin(`p-${e}`, amount, "ok", false);
  setEscrow(view.escrow - amount); view.paid += amount; updateMeter();
  ledgerAdd("release", amount, lang === "zh" ? `放款 ${amount}` : `release ${amount}`);
  fsm("RELEASED"); execState(e, "ok", amount); clearFlows();
}
async function quoteAndPolicy(e, price) {
  clearLabel("lbl-verdict");
  flow(["p-task", "p-pol", `p-${e}`], "");
  label("lbl-quote", "quote", { n: price }, "info");
  fsm("QUOTE"); active("n-agent"); await sleep(1100); active("n-agent", false);
  active("n-policy");
  const ok = price <= L;
  label("t-policy", ok ? "polOk" : "polAsk", { p: price, l: L }, "");
  $("t-policy").style.fill = ok ? "var(--ok)" : "var(--warn)";
  await sleep(1100);
  active("n-policy", false); clearFlows();
  return ok;
}
async function verify(e, done, score) {
  clearLabel("lbl-quote");
  active("n-cam"); flow("p-watch", "");
  await scan();
  flow("p-verdict", done ? "ok" : "bad");
  label("lbl-verdict", done ? "ok" : "no", { s: score.toFixed(2) }, done ? "ok" : "bad");
  fsm("VERIFYING");
  await sleep(1200);
  active("n-cam", false); clearFlows();
  void e;
}

const STORIES = {
  ball: [
    async () => { resetStage(8, false); narrate("n_intro", 0, 0); },
    async (n, m) => { narrate("n_task", n, m); bubble("objBall", lang === "zh" ? "把桌上的软球放进盒子 · 预算 8" : "put the soft ball into the box · budget 8"); $("t-bubble1").textContent = lang === "zh" ? "“把软球放进盒子”" : "“Put the soft ball in the box”"; active("n-agent"); await sleep(900); active("n-agent", false); },
    async (n, m) => {
      narrate("n_scene", n, m); active("n-cam"); flow("p-watch"); await scan();
      label("t-scene", "sceneNoteBall"); flow("p-scene", "ok"); label("lbl-scene", "sceneClear", {}, "ok");
      await sleep(1100); active("n-cam", false); clearFlows();
      renderPlan([planRow("e1", 1, 0.4), planRow("e2", 2, 0.6), planRow("e3", 4, 0.95)]);
    },
    async (n, m) => {
      narrate("n_plan", n, m);
      renderPlan([planRow("e1", 1, 0.4, "pick"), planRow("e2", 2, 0.6), planRow("e3", 4, 0.95)]);
      execState("e1", "pick"); label("t-e1-rate", "rate", { r: 40 }); label("t-e2-rate", "rate", { r: 60 }); label("t-e3-rate", "rate", { r: 95 });
      await sleep(800);
    },
    async (n, m) => { narrate("n_quote", n, m); flow(["p-task", "p-pol", "p-e1"]); label("lbl-quote", "quote", { n: 1 }, "info"); fsm("QUOTE"); await sleep(1300); clearFlows(); },
    async (n, m) => { narrate("n_pol1", n, m); active("n-policy"); label("t-policy", "polOk", { p: 1, l: L }); $("t-policy").style.fill = "var(--ok)"; await sleep(1300); active("n-policy", false); },
    async (n, m) => { narrate("n_lock1", n, m); await lockCoin("e1", 1); },
    async (n, m) => { narrate("n_run1", n, m); execState("e1", "run"); fsm("RUNNING"); await armAttempt("drop"); label("lbl-quote", "selfDone", {}, "warn"); await sleep(600); },
    async (n, m) => { narrate("n_ver1", n, m); await verify("e1", false, 0.15); },
    async (n, m) => {
      narrate("n_ref1", n, m); await refundCoin("e1", 1); resetScene(false);
      renderPlan([planRow("e1", 1, 0.2, "skip"), planRow("e2", 2, 0.6, "pick"), planRow("e3", 4, 0.95)]); label("t-e1-rate", "rate", { r: 20 });
    },
    async (n, m) => { narrate("n_up2", n, m); execState("e2", "pick"); await quoteAndPolicy("e2", 2); await lockCoin("e2", 2); },
    async (n, m) => {
      narrate("n_run2", n, m); execState("e2", "run"); fsm("RUNNING"); await armAttempt("rim");
      await verify("e2", false, 0.4); await refundCoin("e2", 2); resetScene(false);
      renderPlan([planRow("e1", 1, 0.2, "skip"), planRow("e2", 2, 0.3, "skip"), planRow("e3", 4, 0.95, "pick")]); label("t-e2-rate", "rate", { r: 30 });
    },
    async (n, m) => {
      narrate("n_up3", n, m); execState("e3", "wait");
      await quoteAndPolicy("e3", 4); fsm("APPROVE");
      const wait = showApproval(4, L);
      if (player.playing) setTimeout(() => pressAllow(), 2200 / speed);
      await wait;
    },
    async (n, m) => { narrate("n_lock3", n, m); await lockCoin("e3", 4); },
    async (n, m) => {
      narrate("n_run3", n, m); execState("e3", "run"); fsm("RUNNING"); label("t-e3-rate", "handoff", {}, "");
      scene.human = true; await armAttempt("place");
    },
    async (n, m) => { narrate("n_ver3", n, m); await verify("e3", true, 0.95); await releaseCoin("e3", 4); },
    async (n, m) => {
      narrate("n_sum", n, m);
      renderPlan([planRow("e1", 1, 0.2), planRow("e2", 2, 0.3), planRow("e3", 4, 0.97, "done")]);
    },
  ],
  obstacle: [
    async () => { resetStage(6, true); narrate("n_intro", 0, 0); },
    async (n, m) => { narrate("n_task", n, m); $("n-body").textContent = t("n_ob_task_b"); bubble("objCrawfish"); $("t-bubble1").textContent = lang === "zh" ? "“把小龙虾放进盒子”" : "“Put the crawfish in the box”"; $("t-bubble2").textContent = lang === "zh" ? "预算 6" : "budget 6"; await sleep(900); },
    async (n, m) => {
      narrate("n_scene", n, m); $("n-body").textContent = t("n_ob_scene_b");
      active("n-cam"); flow("p-watch"); await scan(); label("t-scene", "sceneNoteCup");
      flow("p-scene", "warn"); label("lbl-scene", "sceneBlocked", {}, "warn"); await sleep(1200); active("n-cam", false); clearFlows();
    },
    async (n, m) => {
      narrate("n_plan", n, m); $("n-body").textContent = t("n_ob_plan_b");
      renderPlan([planRow("e1", 1, 0.45, "skip"), planRow("e2", 2, 0.75, "pick"), planRow("e3", 4, 0.95)]);
      execState("e1", "skip"); execState("e2", "pick"); label("t-e2-rate", "rate", { r: 75 }); await sleep(900);
    },
    async (n, m) => { narrate("n_quote", n, m); await quoteAndPolicy("e2", 2); await lockCoin("e2", 2); },
    async (n, m) => { narrate("n_run2", n, m); $("n-title").textContent = t("e2Title"); $("n-body").textContent = t("n_ob_run_b"); execState("e2", "run"); fsm("RUNNING"); await armAttempt("over"); },
    async (n, m) => { narrate("n_ver3", n, m); $("n-body").textContent = t("n_ob_ver_b"); await verify("e2", true, 0.92); await releaseCoin("e2", 2); },
    async (n, m) => { narrate("n_sum", n, m); $("n-body").textContent = t("n_ob_sum_b"); renderPlan([planRow("e1", 1, 0.45, "skip"), planRow("e2", 2, 0.8, "done"), planRow("e3", 4, 0.95)]); },
  ],
};

// ---------------------------------------------------------------- player
const player = {
  scenario: "ball", i: 0, playing: false, busy: false,
  steps() { return STORIES[this.scenario]; },
  async runStep() {
    if (this.busy) return;
    const steps = this.steps();
    if (this.i >= steps.length) { this.playing = false; $("btn-play").textContent = t("play"); return; }
    this.busy = true;
    try { await steps[this.i](this.i, steps.length - 1); } finally { this.busy = false; }
    this.i++;
  },
  async loop() {
    while (this.playing && this.i < this.steps().length) {
      await this.runStep();
      if (this.playing) await sleep(700);
    }
    if (this.i >= this.steps().length) { this.playing = false; $("btn-play").textContent = t("play"); }
  },
  restart() { this.playing = false; this.i = 0; $("btn-play").textContent = t("play"); this.runStep(); },
};

$("btn-play").addEventListener("click", () => {
  if (mode !== "story") return;
  player.playing = !player.playing;
  $("btn-play").textContent = player.playing ? t("pause") : t("play");
  if (player.i >= player.steps().length) player.i = 0;
  if (player.playing) player.loop();
});
$("btn-next").addEventListener("click", () => { if (mode === "story" && !player.playing) player.runStep(); });
$("btn-restart").addEventListener("click", () => { if (mode === "story") player.restart(); });
$("speed").addEventListener("change", (e) => { speed = Number(e.target.value); });
$("scenario").addEventListener("change", (e) => { player.scenario = e.target.value; player.restart(); });
$("btn-allow").addEventListener("click", () => { if (mode === "story") pressAllow(); else liveApprove(true); });
$("btn-deny").addEventListener("click", () => { if (mode === "live") liveApprove(false); else { hideApproval(); } });
document.querySelectorAll("[data-lang]").forEach((b) => b.addEventListener("click", () => {
  lang = b.dataset.lang;
  try { localStorage.setItem("a2r.lang", lang); } catch { /* ignore */ }
  applyI18n();
}));

// ---------------------------------------------------------------- live mode
let mode = "story";
const live = { token: null, session: null, taskId: null, queue: [], running: false, es: null, jobNode: {}, pendingJob: null, humanJob: null, anim: null };
const ACTION_NODE = { "simple-grasp": "e1", "careful-grasp": "e2", teleop: "e3", default: "e1" };

async function api(method, path, body) {
  const headers = { "content-type": "application/json" };
  if (live.token) headers.authorization = `Bearer ${live.token}`;
  const res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok && res.status !== 402) throw new Error(data.message || data.error || res.statusText);
  return data;
}

async function enterLive() {
  $("controls-story").hidden = true; $("controls-live").hidden = false;
  player.playing = false; resetStage(8, false); narrate("n_intro", 0, 0);
  try {
    live.session = await api("GET", "/demo/session");
    if (!live.session.enabled) throw new Error("off");
    live.token = live.session.operatorToken;
    $("live-status").textContent = t("live_idle");
    $("btn-live-start").disabled = false;
    await syncAccounts();
    if (!live.es) {
      live.es = new EventSource("/events?stream=1&after=" + (await lastSeq()));
      live.es.onmessage = (m) => { if (mode === "live") { live.queue.push(JSON.parse(m.data)); pump(); } };
    }
  } catch {
    $("live-status").textContent = t("live_off");
    $("btn-live-start").disabled = true;
  }
}
async function lastSeq() { const { events } = await api("GET", "/events?after=0"); return events.length ? events[events.length - 1].seq : 0; }
async function syncAccounts() {
  const { accounts } = await api("GET", "/accounts");
  const bal = Object.fromEntries(accounts.map((a) => [a.id, a.balance]));
  setWallet(bal[live.session.payer] ?? 0); setEscrow(bal["system:escrow"] ?? 0);
}
async function livePlan() {
  if (!live.taskId) return;
  const r = await api("GET", `/tasks/${live.taskId}/recommend`);
  const rows = [];
  for (const key of ["e1", "e2", "e3"]) {
    const o = r.ranked.find((x) => ACTION_NODE[x.action] === key && x.provider_id !== "provider:shady-arm");
    if (!o) continue;
    rows.push({ key, label: `${key}Title`, price: o.price, rate: o.success_rate, exp: o.expected_cost, status: o.skip ? "skip" : "" });
  }
  const pick = r.ranked.find((x) => !x.skip);
  if (pick) { const row = rows.find((x) => x.key === ACTION_NODE[pick.action]); if (row) row.status = "pick"; }
  renderPlan(rows);
  return r;
}

async function pump() {
  if (live.running) return;
  live.running = true;
  while (live.queue.length) {
    const e = live.queue.shift();
    try { await onEvent(e); } catch (err) { console.warn(err); }
  }
  live.running = false;
}

async function onEvent(e) {
  const d = e.data || {};
  if (d.task_id && live.taskId && d.task_id !== live.taskId) return;
  if (d.action && d.job_id) live.jobNode[d.job_id] = ACTION_NODE[d.action];
  const node = (d.action && ACTION_NODE[d.action]) || live.jobNode[d.job_id] || "e1";
  const obstacle = $("cup").getAttribute("opacity") === "1";
  switch (e.type) {
    case "task.created":
      bubble("objBall"); $("t-bubble1").textContent = `“${d.description}”`; $("t-bubble2").textContent = `${t("budget")} ${d.budget}`;
      view.budget = d.budget; updateMeter(); break;
    case "scene.analyzed":
      $("cup").setAttribute("opacity", d.path_clear === false ? "1" : "0");
      active("n-cam"); flow("p-watch"); await scan(); $("t-scene").textContent = (d.notes || "").slice(0, 34) + ((d.notes || "").length > 34 ? "…" : "");
      flow("p-scene", d.path_clear === false ? "warn" : "ok"); label("lbl-scene", d.path_clear === false ? "sceneBlocked" : "sceneClear", {}, d.path_clear === false ? "warn" : "ok");
      await sleep(900); active("n-cam", false); clearFlows(); await livePlan(); break;
    case "quote.issued":
      clearLabel("lbl-verdict");
      execState(node, "pick"); flow(["p-task", "p-pol", `p-${node}`]); label("lbl-quote", "quote", { n: d.price }, "info"); fsm("QUOTE");
      await sleep(900); clearFlows(); break;
    case "hire.needs_approval":
      live.jobNode[d.job_id] = node;
      execState(node, "wait"); active("n-policy"); label("t-policy", "polAsk", { p: d.price, l: live.session.policy.autoApproveLimit }); $("t-policy").style.fill = "var(--warn)";
      fsm("APPROVE"); live.pendingJob = d.job_id; showApproval(d.price, live.session.policy.autoApproveLimit); active("n-policy", false); break;
    case "hire.denied":
      label("t-policy", "polAsk", { p: d.price, l: live.session.policy.autoApproveLimit }); break;
    case "escrow.locked":
      hideApproval();
      if (d.approved_by !== "human") { active("n-policy"); label("t-policy", "polOk", { p: d.amount, l: live.session.policy.autoApproveLimit }); $("t-policy").style.fill = "var(--ok)"; await sleep(600); active("n-policy", false); }
      flow("p-wallet", "warn"); await coin("p-wallet", d.amount); clearFlows();
      ledgerAdd("lock", d.amount, lang === "zh" ? `锁定 −${d.amount}` : `lock −${d.amount}`); fsm("LOCKED"); await syncAccounts();
      if (node === "e3") { live.humanJob = d.job_id; $("btn-live-human").disabled = false; $("live-status").textContent = t("live_need_human"); }
      break;
    case "job.started":
      execState(node, "run"); fsm("RUNNING"); scene.human = node === "e3";
      if (node === "e3") label("t-e3-rate", "handoff");
      live.anim = liftAttempt(); break;
    case "job.reported":
      if (live.anim) await live.anim; live.anim = null;
      if (node !== "e3") label("lbl-quote", "selfDone", {}, "warn"); break;
    case "evidence.received":
      if (live.anim) await live.anim; live.anim = null;
      if (scene.by < 300) await finishAttempt(d.done, obstacle);  // ball still held: finish the motion to match the verdict
      await verify(node, d.done, d.confidence); break;
    case "escrow.refunded":
      flow("p-wallet", "bad"); await coin("p-wallet", d.amount, "bad", true); clearFlows();
      view.refunded += d.amount; ledgerAdd("refund", d.amount, lang === "zh" ? `退款 +${d.amount}` : `refund +${d.amount}`);
      fsm("REFUNDED"); execState(node, "fail"); await syncAccounts(); resetScene(obstacle); await livePlan(); break;
    case "escrow.released":
      flow(`p-${node}`, "ok"); await coin(`p-${node}`, d.amount, "ok"); clearFlows();
      view.paid += d.amount; ledgerAdd("release", d.amount, lang === "zh" ? `放款 ${d.amount}` : `release ${d.amount}`);
      fsm("RELEASED"); execState(node, "ok", d.amount); await syncAccounts(); $("live-status").textContent = t("live_done"); break;
    default: break;
  }
  updateMeter();
}

async function liveApprove(allow) {
  hideApproval();
  if (!live.pendingJob) return;
  const id = live.pendingJob; live.pendingJob = null;
  await api("POST", allow ? `/demo/approve/${id}` : `/jobs/${id}/reject`);
}

async function waitFinal(jobId) {
  for (;;) {
    const j = await api("GET", `/jobs/${jobId}`);
    if (["RELEASED", "REFUNDED", "CANCELLED"].includes(j.state)) return j;
    await new Promise((r) => setTimeout(r, 600));
  }
}

async function liveRun() {
  $("btn-live-start").disabled = true;
  $("live-status").textContent = t("live_run");
  resetStage(8, $("live-obstacle").checked);
  await syncAccounts();
  ledgerReset({ kind: "", amount: view.wallet, text: `${t("walletLbl")} ${view.wallet}` });
  try {
    const obj = $("live-object").value;
    const desc = lang === "zh" ? `把${({ "soft ball": "软球", crawfish: "小龙虾玩偶", cube: "方块" })[obj]}放进盒子` : `put the ${obj} into the box`;
    const task = await api("POST", "/tasks", { payer: live.session.payer, description: desc, object_type: obj, budget: 8 });
    live.taskId = task.id;
    await new Promise((r) => setTimeout(r, 600));
    await api("POST", `/demo/scene/${task.id}`, { obstacle: $("live-obstacle").checked });
    await new Promise((r) => setTimeout(r, 2600));
    for (let round = 0; round < 5; round++) {
      const ctx = await api("GET", `/tasks/${task.id}`);
      if (ctx.task.status === "done") break;
      const r = await api("GET", `/tasks/${task.id}/recommend`);
      const pick = r.ranked.find((x) => !x.skip);
      if (!pick) break;
      const hired = await api("POST", "/demo/hire", { task_id: task.id, provider_id: pick.provider_id, action: pick.action });
      const final = await waitFinal(hired.job.id);
      await new Promise((res) => setTimeout(res, 1500));
      if (final.state !== "REFUNDED") break;
    }
  } catch (err) {
    $("live-status").textContent = String(err.message || err);
  } finally {
    $("btn-live-start").disabled = false;
  }
}

$("btn-live-start").addEventListener("click", liveRun);
$("btn-live-human").addEventListener("click", async () => {
  $("btn-live-human").disabled = true;
  try {
    await api("POST", "/demo/human/claim");
    await new Promise((r) => setTimeout(r, 2600));
    if (live.humanJob) await api("POST", `/demo/human/${live.humanJob}/done`, { placed: true, note: "teleoperated the arm with the leader arm and placed the object" });
    live.humanJob = null;
  } catch (err) { $("live-status").textContent = String(err.message || err); }
});

document.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => {
  mode = b.dataset.mode;
  document.querySelectorAll("[data-mode]").forEach((x) => x.classList.toggle("on", x === b));
  if (mode === "live") enterLive();
  else { $("controls-story").hidden = false; $("controls-live").hidden = true; player.restart(); }
}));

// ---------------------------------------------------------------- start
// ?lang=en|zh picks the language; ?scenario=obstacle picks the story; ?play=1 starts playing (for recording)
applyI18n();
if (urlArgs.get("scenario") === "obstacle") { player.scenario = "obstacle"; $("scenario").value = "obstacle"; }
player.restart();
if (urlArgs.get("play") === "1") $("btn-play").click();
