"use strict";
// SearchHub admin UI — plain JS, no build step.

// ---------- utilities ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmtN = (n) => (n ?? 0).toLocaleString();
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const ORIGIN = () => S.me?.public_url || location.origin;
const PROVIDERS = ["tavily", "exa", "parallel", "keenable", "brave", "firecrawl", "jina", "jina_local"];
const TITLES = { tavily: "Tavily", exa: "Exa", parallel: "Parallel", keenable: "Keenable", brave: "Brave", firecrawl: "Firecrawl", jina: "Jina", jina_local: "本地 Jina" };
// Only known names reach CSS: provider names in logs can come from requests.
const color = (p) => (PROVIDERS.includes(p) ? `var(--c-${p}, var(--accent))` : "var(--accent)");
const STATUS_LABEL = { active: "正常", rate_limited: "限流中", exhausted: "额度用尽", invalid: "无效", disabled: "已停用", daily_cap: "达每日上限", monthly_cap: "达每月上限" };
const STATUS_COLOR = { active: "var(--ok)", rate_limited: "var(--warn)", exhausted: "#ea580c", invalid: "var(--bad)", disabled: "var(--text-3)", daily_cap: "#ca8a04", monthly_cap: "#a16207" };

function ago(t) {
  if (!t || t.startsWith("0001")) return "从未使用";
  const s = Math.round((Date.now() - new Date(t)) / 1000);
  if (s < 5) return "刚刚";
  if (s < 60) return s + " 秒前";
  if (s < 3600) return Math.floor(s / 60) + " 分钟前";
  if (s < 86400) return Math.floor(s / 3600) + " 小时前";
  return Math.floor(s / 86400) + " 天前";
}
function dur(sec) {
  if (sec <= 0) return "";
  if (sec < 60) return sec + " 秒";
  if (sec < 3600) return Math.round(sec / 60) + " 分钟";
  if (sec < 86400) return (sec / 3600).toFixed(1).replace(/\.0$/, "") + " 小时";
  return (sec / 86400).toFixed(1).replace(/\.0$/, "") + " 天";
}
function time(t) {
  const d = new Date(t);
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
function cost(v, unit) {
  if (!v) return "—";
  if (unit === "USD") return "$" + v.toFixed(v < 1 ? 3 : 2);
  return fmtN(Math.round(v * 10) / 10) + " " + unit;
}
const icon = (name) => {
  const p = {
    dash: '<path d="M3 13h8V3H3zm10 8h8V11h-8zM3 21h8v-6H3zm10-18v6h8V3z"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9m-3 3l3 3m-6 0l2 2"/>',
    route: '<circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h7a3 3 0 000-6H9a3 3 0 010-6h7"/>',
    play: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    plug: '<path d="M9 2v6m6-6v6M6 8h12v3a6 6 0 01-12 0zm6 9v5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    refresh: '<path d="M21 12a9 9 0 11-3-6.7L21 8M21 3v5h-5"/>',
    test: '<path d="M9 12l2 2 4-4"/><circle cx="12" cy="12" r="9"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2m-9 0l1 14h8l1-14"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 010 10h-3"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 012-2h8"/>',
    up: '<path d="M18 15l-6-6-6 6"/>', down: '<path d="M6 9l6 6 6-6"/>',
    moon: '<path d="M21 13A9 9 0 1111 3a7 7 0 0010 10z"/>', x: '<path d="M18 6L6 18M6 6l12 12"/>',
    out: '<path d="M15 3h4a2 2 0 012 2v14a2 2 0 01-2 2h-4M10 17l5-5-5-5M15 12H3"/>',
  }[name];
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
};

// ---------- API ----------
async function api(method, path, body) {
  const opt = { method, headers: { "X-Requested-With": "searchhub" }, credentials: "same-origin" };
  if (body !== undefined) { opt.headers["Content-Type"] = "application/json"; opt.body = JSON.stringify(body); }
  const r = await fetch(path, opt);
  let data = null;
  try { data = await r.json(); } catch { /* empty */ }
  if (r.status === 401 && path !== "/api/login") { S.authed = false; render(); throw new Error("请先登录"); }
  if (!r.ok) throw new Error((data && data.error) || r.statusText);
  return data;
}

function toast(msg, kind = "") {
  const el = document.createElement("div");
  el.className = "toast " + kind;
  el.textContent = msg;
  $("#toasts").appendChild(el);
  setTimeout(() => el.remove(), kind === "err" ? 6000 : 3200);
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast("已复制", "ok"); }
  catch { toast("复制失败，请手动选中后复制", "err"); }
}

// ---------- state ----------
const S = {
  authed: null, me: null, overview: null, keys: [], settings: null, draft: null, dirty: false,
  keyTab: "all", keyFilter: "", keyStatus: "", usage: [], requests: [], reqQuery: "", expanded: new Set(),
  play: { tab: "search", strategy: "", providers: [], depth: "", topic: "", time_range: "", max_results: 8, include_answer: false, no_cache: true, agentView: false, busy: false, out: null, ext: null },
  clients: [], snippet: "claude",
};

// ---------- modal ----------
function modal({ title, body, foot, onMount, wide }) {
  closeModal();
  const ov = document.createElement("div");
  ov.className = "overlay";
  ov.id = "modal";
  ov.innerHTML = `<div class="modal" style="${wide ? "width:min(760px,100%)" : ""}"><div class="modal-head"><h2>${esc(title)}</h2><button class="ghost" data-act="close-modal">${icon("x")}</button></div>
    <div class="modal-body">${body}</div>${foot ? `<div class="modal-foot">${foot}</div>` : ""}</div>`;
  ov.addEventListener("mousedown", (e) => { if (e.target === ov) closeModal(); });
  document.body.appendChild(ov);
  onMount && onMount(ov);
  const f = $("input,textarea,select", ov);
  f && f.focus();
}
function closeModal() { $("#modal")?.remove(); }
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });

function confirmBox(title, text, okLabel, danger) {
  return new Promise((res) => {
    modal({ title, body: `<p style="margin:0">${text}</p>`,
      foot: `<button data-act="close-modal">取消</button><button class="${danger ? "danger" : "primary"}" id="cf-ok">${esc(okLabel)}</button>`,
      onMount: (ov) => { $("#cf-ok", ov).onclick = () => { closeModal(); res(true); }; } });
  });
}

// ---------- layout ----------
const NAV = [
  ["dashboard", "概览", "dash"], ["keys", "API Key", "key"], ["routing", "路由", "route"],
  ["playground", "调试台", "play"], ["activity", "活动记录", "list"], ["agents", "客户端与访问", "plug"],
];
const page = () => (location.hash.replace(/^#\/?/, "").split("?")[0] || "dashboard");

function shell(content) {
  const cur = page();
  return `<div class="app">
  <aside class="side">
    <div class="brand"><div class="logo">${icon("play").replace('stroke="currentColor"', 'stroke="white"')}</div><div>SearchHub<small>v${esc(S.me?.version || "")}</small></div></div>
    <nav class="nav">${NAV.map(([id, label, ic]) => `<a href="#/${id}" class="${cur === id ? "active" : ""}">${icon(ic)}${label}</a>`).join("")}</nav>
    <div class="spacer"></div>
    <div class="foot">
      <button class="ghost sm" data-act="theme">${icon("moon")} 主题</button>
      <button class="ghost sm" data-act="logout">${icon("out")} 退出登录</button>
    </div>
  </aside>
  <main class="main" id="page">${content}</main></div>`;
}

// ---------- pages ----------
function statusPill(s, extra) {
  return `<span class="pill s-${esc(s)}">${esc(STATUS_LABEL[s] || s)}${extra ? ` · ${esc(extra)}` : ""}</span>`;
}

const isLocalProv = (n) => !!S.overview?.providers.find((x) => x.name === n)?.requires_base_url;

function provHealth(p) {
  if (p.settings.disabled) return ["已停用", "disabled"];
  if (p.requires_base_url && !(p.settings?.base_url || "").trim()) return ["未配置地址", "disabled"];
  if (!p.keys) return p.extract_keyless || p.search_keyless ? ["免 Key 可用", "skipped"] : ["未配置 Key", "disabled"];
  if (Object.keys(p.breaker_secs || {}).length) return ["已暂停", "error"];
  if (p.usable === 0) return ["不可用", "error"];
  if (p.usable < p.keys) return ["部分可用", "rate_limited"];
  return ["正常", "active"];
}

function keyBar(p) {
  if (!p.keys) return `<div class="keybar"></div>`;
  return `<div class="keybar">${Object.entries(p.by_status).map(([s, n]) => `<i style="width:${(n / p.keys) * 100}%;background:${STATUS_COLOR[s] || "var(--text-3)"}" title="${esc(STATUS_LABEL[s] || s)}: ${n}"></i>`).join("")}</div>`;
}

function renderDashboard() {
  const o = S.overview;
  if (!o) return `<div class="empty"><span class="spin"></span></div>`;
  const ps = o.providers;
  const tot = ps.reduce((a, p) => ({ keys: a.keys + p.keys, usable: a.usable + p.usable, calls: a.calls + p.today.calls, ok: a.ok + p.today.ok, lat: a.lat + p.today.avg_latency_ms * p.today.calls }), { keys: 0, usable: 0, calls: 0, ok: 0, lat: 0 });
  const mcpURL = ORIGIN() + "/mcp";
  const noKeys = tot.keys === 0;
  return `
  <div class="page-head"><div><h1>概览</h1><p>MCP 接入地址 <code>${esc(mcpURL)}</code> <button class="ghost sm" data-act="copy" data-text="${esc(mcpURL)}">${icon("copy")}</button></p></div>
    <div class="row"><button data-act="refresh-quota">${icon("refresh")} 刷新额度</button><button class="primary" data-act="add-keys">${icon("plus")} 添加 Key</button></div></div>
  ${noKeys ? `<div class="card" style="margin-bottom:16px"><div class="empty"><b>先添加你的第一批 API Key</b>可以粘贴一个或多个 Tavily、Exa、Parallel 的 Key，SearchHub 会自动轮换并在失败时切换。<div style="margin-top:14px"><button class="primary" data-act="add-keys">${icon("plus")} 添加 Key</button></div></div></div>` : ""}
  <div class="grid g4" style="margin-bottom:16px">
    <div class="card stat"><div class="label">可用 Key</div><div class="value">${tot.usable}<span class="muted" style="font-size:16px"> / ${tot.keys}</span></div><div class="sub">${tot.keys - tot.usable ? `${tot.keys - tot.usable} 个已停用或冷却中` : "所有 Key 状态正常"}</div></div>
    <div class="card stat"><div class="label">今日 Provider 调用</div><div class="value">${fmtN(tot.calls)}</div><div class="sub">近 7 天共 ${fmtN(ps.reduce((a, p) => a + p.week.calls, 0))} 次</div></div>
    <div class="card stat"><div class="label">今日成功率</div><div class="value">${tot.calls ? pct(tot.ok, tot.calls) + "%" : "—"}</div><div class="sub">失败 ${fmtN(tot.calls - tot.ok)} 次</div></div>
    <div class="card stat"><div class="label">Provider 平均延迟</div><div class="value">${tot.calls ? (tot.lat / tot.calls / 1000).toFixed(2) + "s" : "—"}</div><div class="sub">策略：${esc(o.settings.search.strategy)} · ${esc(o.settings.search.rotation)}</div></div>
  </div>
  <div class="grid g3" style="margin-bottom:16px">${ps.map(provCard).join("")}</div>
  <div class="grid g2">
    <div class="card"><div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">Provider 调用量 · 近 14 天</h2>
      <div class="legend">${PROVIDERS.map((p) => `<span><i class="dot" style="background:${color(p)}"></i>${TITLES[p]}</span>`).join("")}</div></div>
      <div id="chart">${chartSVG(S.usage)}</div></div>
    <div class="card flush"><div class="card-head"><h2>最近请求</h2><a href="#/activity">查看全部 →</a></div>${reqTable(o.recent || [], true)}</div>
  </div>`;
}

function provCard(p) {
  const [h, hs] = provHealth(p);
  const caps = [p.search && "search", p.extract && "extract"].filter(Boolean).join(" · ");
  const q = p.quota_limit > 0 ? `<div><div class="row small" style="justify-content:space-between"><span class="muted">已用额度（支持查询额度的 Key）</span><span>${fmtN(Math.round(p.quota_used))} / ${fmtN(Math.round(p.quota_limit))}</span></div>
    <div class="meter ${pct(p.quota_used, p.quota_limit) > 90 ? "bad" : pct(p.quota_used, p.quota_limit) > 70 ? "warn" : ""}"><i style="width:${Math.min(100, pct(p.quota_used, p.quota_limit))}%"></i></div></div>` : "";
  const brk = Object.entries(p.breaker_secs || {}).map(([op, s]) => `<div class="notice warn small">${esc(op)} 连续出错，已暂停 ${dur(s)}</div>`).join("");
  return `<div class="card prov">
    <div class="prov-top"><div class="prov-icon" style="background:${color(p.name)}">${esc(p.title[0])}</div>
      <div class="grow"><div class="prov-name">${esc(p.title)}</div><div class="prov-caps">${caps}${p.search_rank >= 0 ? ` · 搜索顺序第 ${p.search_rank + 1} 位` : ""}</div></div>
      <span class="pill s-${hs}">${h}</span></div>
    <div>${p.requires_base_url ? `<div class="mono muted small trunc" title="${esc(p.settings?.base_url || "")}">${(p.settings?.base_url || "").trim() ? esc(p.settings.base_url) : "尚未配置服务地址"}</div>` : `${keyBar(p)}<div class="legend" style="margin-top:6px">${p.keys ? Object.entries(p.by_status).map(([s, n]) => `<span><i class="dot" style="background:${STATUS_COLOR[s]}"></i>${n} ${esc((STATUS_LABEL[s] || s).toLowerCase())}</span>`).join("") : `<span>尚未添加 Key</span>`}</div>`}</div>
    <div class="prov-stats"><div><b>${fmtN(p.today.calls)}</b><span>今日调用</span></div><div><b>${p.today.calls ? pct(p.today.ok, p.today.calls) + "%" : "—"}</b><span>成功率</span></div><div><b>${p.today.calls ? (p.today.avg_latency_ms / 1000).toFixed(1) + "s" : "—"}</b><span>平均延迟</span></div></div>
    ${q}${brk}
    <div class="row small muted"><span>近 7 天花费：${cost(p.week.cost, p.cost_unit)}</span><span class="grow"></span>
      ${p.requires_base_url ? `<button class="sm" data-act="config-url" data-p="${p.name}">${icon("edit")} 配置地址</button>` : `<button class="sm" data-act="goto-keys" data-p="${p.name}">${icon("key")} 管理 Key</button>`}
      ${p.keys ? `<button class="sm" data-act="test-provider" data-p="${p.name}">${icon("test")} 测试</button>` : ""}
      ${p.keys && p.usable < p.keys ? `<button class="sm" data-act="reset-provider" data-p="${p.name}">${icon("undo")} 重置</button>` : ""}</div>
  </div>`;
}

function chartSVG(rows) {
  const days = [];
  for (let i = 13; i >= 0; i--) { const d = new Date(Date.now() - i * 864e5); days.push(d.toISOString().slice(0, 10)); }
  // Usage rows use local dates; build them the same way.
  const local = (d) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
  const dayKeys = days.map((_, i) => local(Date.now() - (13 - i) * 864e5));
  const by = {};
  for (const r of rows) { by[r.day] ??= {}; by[r.day][r.provider] = (by[r.day][r.provider] || 0) + r.calls; }
  const totals = dayKeys.map((d) => PROVIDERS.reduce((a, p) => a + (by[d]?.[p] || 0), 0));
  const maxV = Math.max(4, ...totals);
  const W = 640, H = 220, L = 34, B = 24, T = 8, bw = (W - L) / 14;
  const y = (v) => H - B - (v / maxV) * (H - B - T);
  let g = `<g class="grid">`;
  for (let i = 0; i <= 4; i++) { const v = Math.round((maxV / 4) * i); g += `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`; }
  g += `</g>`;
  let bars = "";
  dayKeys.forEach((d, i) => {
    let acc = 0;
    const x = L + i * bw + bw * 0.18, w = bw * 0.64;
    const tip = PROVIDERS.filter((p) => by[d]?.[p]).map((p) => `${TITLES[p]}: ${by[d][p]}`).join(" · ") || "无调用";
    bars += `<g data-tip="${esc(d + " — " + tip)}"><rect x="${L + i * bw}" y="${T}" width="${bw}" height="${H - B - T}" fill="transparent"/>`;
    for (const p of PROVIDERS) {
      const v = by[d]?.[p] || 0;
      if (!v) continue;
      const y0 = y(acc), y1 = y(acc + v);
      bars += `<rect x="${x}" y="${y1}" width="${w}" height="${Math.max(1, y0 - y1)}" rx="2" fill="${color(p)}"/>`;
      acc += v;
    }
    bars += `</g>`;
    if (i % 2 === 1 || i === 13) bars += `<text x="${x + w / 2}" y="${H - 6}" text-anchor="middle">${d.slice(5)}</text>`;
  });
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${g}${bars}</svg>`;
}

function reqTable(rows, compact) {
  if (!rows.length) return `<div class="empty"><b>还没有任何请求</b>去调试台跑一次搜索，或接入一个 Agent。</div>`;
  return `<table><thead><tr><th>时间</th>${compact ? "" : "<th>客户端</th><th>工具</th>"}<th>查询词</th><th>Provider</th><th>状态</th><th class="num">结果数</th><th class="num">耗时</th></tr></thead><tbody>
  ${rows.map((r) => {
    const open = S.expanded.has(r.id);
    let detail = "";
    if (!compact && open) {
      let atts = [];
      try { atts = JSON.parse(r.detail || "[]") || []; } catch { /* ignore */ }
      detail = `<tr><td colspan="8" style="background:var(--panel-2)"><div class="timeline">${atts.length ? atts.map(attemptRow).join("") : '<span class="muted">由缓存返回</span>'}</div></td></tr>`;
    }
    return `<tr ${compact ? "" : `data-act="toggle-req" data-id="${r.id}" style="cursor:pointer"`}>
      <td class="muted small" style="white-space:nowrap">${time(r.ts)}</td>
      ${compact ? "" : `<td class="small">${esc(r.client)}</td><td><span class="tag">${esc(r.tool)}</span></td>`}
      <td class="trunc" title="${esc(r.query)}">${esc(r.query) || '<span class="muted">（未记录）</span>'}</td>
      <td class="small">${r.cached ? '<span class="tag">缓存</span>' : esc(r.providers || "—")}</td>
      <td>${statusPill(r.status)}</td><td class="num">${r.results}</td><td class="num muted">${(r.latency_ms / 1000).toFixed(2)}s</td></tr>${detail}`;
  }).join("")}</tbody></table>`;
}

function attemptRow(a) {
  return `<div class="step"><span class="prov-icon" style="width:22px;height:22px;font-size:11px;border-radius:6px;background:${color(a.provider)}">${esc((a.provider || "?")[0].toUpperCase())}</span>
    <b style="min-width:80px">${esc(TITLES[a.provider] || a.provider)}</b><span class="muted small" style="min-width:110px">${esc(a.key || "")}</span>
    ${statusPill(a.status, a.kind && a.status !== "ok" ? a.kind : "")}<span class="small grow">${a.status === "ok" || a.status === "empty" ? `${a.results || 0} 条结果` : esc(a.message || "")}</span>
    <span class="muted small">${a.latency_ms ? (a.latency_ms / 1000).toFixed(2) + "s" : ""}</span></div>`;
}

// ---------- keys page ----------
function renderKeys() {
  const ks = S.keys || [];
  const keyProvs = PROVIDERS.filter((t) => !isLocalProv(t));
  if (S.keyTab !== "all" && isLocalProv(S.keyTab)) S.keyTab = "all";
  const counts = { all: ks.length };
  for (const k of ks) counts[k.provider] = (counts[k.provider] || 0) + 1;
  let rows = ks.filter((k) => S.keyTab === "all" || k.provider === S.keyTab);
  if (S.keyStatus) rows = rows.filter((k) => k.status === S.keyStatus);
  if (S.keyFilter) { const f = S.keyFilter.toLowerCase(); rows = rows.filter((k) => (k.label + " " + k.masked + " " + k.provider).toLowerCase().includes(f)); }
  const info = S.overview?.providers.find((p) => p.name === S.keyTab);
  return `
  <div class="page-head"><div><h1>API Key</h1><p>Key 会自动轮换：被限流、额度用尽或已失效的 Key 会被临时停用，之后自己恢复。</p></div>
    <div class="row">${S.keyTab !== "all" && counts[S.keyTab] ? `<button data-act="test-provider" data-p="${S.keyTab}">${icon("test")} 全部测试</button>` : ""}<button class="primary" data-act="add-keys" data-p="${S.keyTab === "all" ? "" : S.keyTab}">${icon("plus")} 添加 Key</button></div></div>
  <div class="tabs">${["all", ...keyProvs].map((t) => `<button class="${S.keyTab === t ? "on" : ""}" data-act="key-tab" data-t="${t}">${t === "all" ? "全部" : TITLES[t]} <span class="count">${counts[t] || 0}</span></button>`).join("")}</div>
  ${info ? `<div class="notice small" style="margin-bottom:12px">${esc(info.notes)} <a href="${esc(info.signup_url)}" target="_blank" rel="noopener">获取 Key →</a></div>` : ""}
  <div class="row" style="margin-bottom:12px"><input placeholder="按备注或 Key 筛选…" value="${esc(S.keyFilter)}" data-input="key-filter" style="width:260px">
    <select data-change="key-status"><option value="">全部状态</option>${Object.entries(STATUS_LABEL).map(([s, l]) => `<option value="${s}" ${S.keyStatus === s ? "selected" : ""}>${l}</option>`).join("")}</select>
    <span class="grow"></span><span class="muted small">${rows.length} 个 Key</span></div>
  <div class="card flush">${rows.length ? `<table><thead><tr><th>状态</th><th>Key</th>${S.keyTab === "all" ? "<th>Provider</th>" : ""}<th class="num">今日</th><th class="num">本月</th><th>额度</th><th>最近使用</th><th></th></tr></thead><tbody>
    ${rows.map(keyRow).join("")}</tbody></table>`
    : `<div class="empty"><b>${ks.length ? "没有匹配的 Key" : "还没有任何 Key"}</b>${ks.length ? "换个筛选条件试试。" : "添加 Key 后即可开始搜索。"}</div>`}</div>`;
}

function keyRow(k) {
  const cool = k.cooldown_secs > 0 ? dur(k.cooldown_secs) : "";
  const cap = (n, lim) => `${fmtN(n)}${lim ? `<span class="muted"> / ${fmtN(lim)}</span>` : ""}`;
  let credits = '<span class="muted">—</span>';
  if (k.quota_limit > 0 && k.quota_used != null) {
    const pc = pct(k.quota_used, k.quota_limit);
    credits = `<div style="min-width:110px"><div class="small">${fmtN(Math.round(k.quota_used))} / ${fmtN(Math.round(k.quota_limit))}</div><div class="meter ${pc > 90 ? "bad" : pc > 70 ? "warn" : ""}"><i style="width:${Math.min(100, pc)}%"></i></div></div>`;
  }
  return `<tr>
    <td>${statusPill(k.status, cool)}${k.reason ? `<div class="muted small trunc" style="max-width:220px;margin-top:3px" title="${esc(k.reason)}">${esc(k.reason)}</div>` : ""}</td>
    <td><div style="font-weight:600">${esc(k.label) || '<span class="muted" style="font-weight:400">无备注</span>'}</div><div class="mono muted">${esc(k.masked)} <span class="tag">${esc(k.source)}</span></div></td>
    ${S.keyTab === "all" ? `<td><span class="row" style="gap:6px"><i class="dot" style="width:8px;height:8px;border-radius:99px;background:${color(k.provider)}"></i>${esc(TITLES[k.provider] || k.provider)}</span></td>` : ""}
    <td class="num">${cap(k.today, k.daily_limit)}</td><td class="num">${cap(k.month, k.monthly_limit)}</td>
    <td>${credits}</td>
    <td class="small"><div>${ago(k.last_used_at)}</div>${k.last_error ? `<div class="muted trunc" style="max-width:200px" title="${esc(k.last_error)}">⚠ ${esc(k.last_error)}</div>` : ""}</td>
    <td><div class="actions">
      <label class="switch" title="${k.enabled ? "已启用" : "已停用"}"><input type="checkbox" ${k.enabled ? "checked" : ""} data-change="key-enable" data-id="${k.id}"><span></span></label>
      <button class="ghost sm" title="测试这个 Key" data-act="test-key" data-id="${k.id}">${icon("test")}</button>
      ${k.status !== "active" && k.status !== "disabled" ? `<button class="ghost sm" title="清除冷却" data-act="reset-key" data-id="${k.id}">${icon("undo")}</button>` : ""}
      <button class="ghost sm" title="编辑" data-act="edit-key" data-id="${k.id}">${icon("edit")}</button>
      <button class="ghost sm danger" title="删除" data-act="del-key" data-id="${k.id}">${icon("trash")}</button></div></td></tr>`;
}

function addKeysModal(pre) {
  const provs = S.overview?.providers || [];
  const cur = pre || (S.keyTab !== "all" ? S.keyTab : "tavily");
  const info = (n) => provs.find((p) => p.name === n);
  const hint = (n) => { const i = info(n); return i ? `${esc(i.notes)} Key 格式：<code>${esc(i.key_hint)}</code>。<a href="${esc(i.signup_url)}" target="_blank" rel="noopener">获取 Key →</a>` : ""; };
  modal({
    title: "添加 API Key",
    body: `<label class="field">Provider<select id="ak-p">${PROVIDERS.filter((p) => !isLocalProv(p)).map((p) => `<option value="${p}" ${p === cur ? "selected" : ""}>${TITLES[p]}</option>`).join("")}</select></label>
      <div class="notice small" id="ak-hint">${hint(cur)}</div>
      <label class="field">Key <span class="hint">每行一个，或用逗号分隔；重复的会被忽略。</span><textarea id="ak-k" rows="6" placeholder="tvly-xxxxxxxx&#10;tvly-yyyyyyyy" spellcheck="false" autocomplete="off"></textarea></label>
      <label class="field">备注 <span class="hint">可选，例如账号或使用人；会应用到上面所有的 Key。</span><input id="ak-l" placeholder="个人、team-a、免费额度…"></label>
      <label class="check"><input type="checkbox" id="ak-t" checked> 添加后立即测试（会消耗一次免费或极低成本的调用）</label>`,
    foot: `<button data-act="close-modal">取消</button><button class="primary" id="ak-go">${icon("plus")} 添加 Key</button>`,
    onMount: (ov) => {
      $("#ak-p", ov).onchange = (e) => { $("#ak-hint", ov).innerHTML = hint(e.target.value); };
      $("#ak-go", ov).onclick = async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true; btn.innerHTML = `<span class="spin"></span> 添加中…`;
        try {
          const r = await api("POST", "/api/keys", { provider: $("#ak-p", ov).value, keys: $("#ak-k", ov).value, label: $("#ak-l", ov).value, test: $("#ak-t", ov).checked });
          closeModal();
          const bad = (r.tests || []).filter((t) => !t.ok);
          let msg = `已添加 ${r.added} 个 Key${r.duplicates ? `（其中 ${r.duplicates} 个已存在）` : ""}。`;
          if (r.tests?.length) msg += bad.length ? ` 其中 ${bad.length} 个测试未通过，详见 Key 列表。` : " 全部测试通过。";
          toast(msg, bad.length ? "err" : "ok");
          S.keyTab = $("#ak-p", ov)?.value || S.keyTab;
          await refresh();
        } catch (err) { toast(err.message, "err"); btn.disabled = false; btn.innerHTML = `${icon("plus")} 添加 Key`; }
      };
    },
  });
}

function configURLModal(name) {
  const p = S.overview?.providers.find((x) => x.name === name);
  const title = TITLES[name] || name;
  const curURL = S.settings?.providers?.[name]?.base_url || "";
  const disabled = !!S.settings?.providers?.[name]?.disabled;
  modal({
    title: `配置 ${title} 服务地址`,
    body: `${p?.notes ? `<div class="notice small">${esc(p.notes)}</div>` : ""}
      <label class="field">Base URL <span class="hint">留空则停用该服务（不参与提取）。</span><input id="bu-url" value="${esc(curURL)}" placeholder="http://127.0.0.1:3000" spellcheck="false" autocomplete="off"></label>
      <label class="check"><input type="checkbox" id="bu-en" ${disabled ? "" : "checked"}> 启用 ${esc(title)}</label>`,
    foot: `<button data-act="close-modal">取消</button><button class="primary" id="bu-go">保存</button>`,
    onMount: (ov) => {
      $("#bu-go", ov).onclick = async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        try {
          const next = structuredClone(S.settings);
          next.providers[name] = { ...(next.providers[name] || {}), base_url: $("#bu-url", ov).value.trim(), disabled: !$("#bu-en", ov).checked };
          S.settings = await api("PUT", "/api/settings", next);
          if (S.draft && !S.dirty) S.draft = structuredClone(S.settings);
          closeModal();
          toast(`${title} 地址已保存`, "ok");
          await refresh();
        } catch (err) {
          toast(err.message, "err");
          btn.disabled = false;
        }
      };
    },
  });
}

function editKeyModal(k) {
  modal({
    title: `编辑 ${TITLES[k.provider]} Key ${k.masked}`,
    body: `<label class="field">备注<input id="ek-l" value="${esc(k.label)}"></label>
      <div class="grid g2"><label class="field">每日请求上限 <span class="hint">0 = 用 Provider 默认值（${fmtN(S.settings?.providers?.[k.provider]?.daily_limit || 0) || "不限"}）</span><input id="ek-d" type="number" min="0" value="${k.key_daily_limit}"></label>
      <label class="field">每月请求上限 <span class="hint">0 = 用 Provider 默认值（${fmtN(S.settings?.providers?.[k.provider]?.monthly_limit || 0) || "不限"}）</span><input id="ek-m" type="number" min="0" value="${k.key_monthly_limit}"></label></div>
      <label class="check"><input type="checkbox" id="ek-e" ${k.enabled ? "checked" : ""}> 启用</label>
      <div class="small muted">指纹 <code>${esc(k.fingerprint)}</code> · 添加于 ${ago(k.created_at)} · 来源 ${esc(k.source)}</div>`,
    foot: `<button data-act="close-modal">取消</button><button class="primary" id="ek-go">保存</button>`,
    onMount: (ov) => {
      $("#ek-go", ov).onclick = async () => {
        try {
          await api("PATCH", `/api/keys/${k.id}`, { label: $("#ek-l", ov).value, enabled: $("#ek-e", ov).checked, daily_limit: +$("#ek-d", ov).value || 0, monthly_limit: +$("#ek-m", ov).value || 0 });
          closeModal(); toast("已保存", "ok"); await refresh();
        } catch (e) { toast(e.message, "err"); }
      };
    },
  });
}

// ---------- routing page ----------
function renderRouting() {
  const d = S.draft;
  if (!d) return `<div class="empty"><span class="spin"></span></div>`;
  const provs = S.overview?.providers || [];
  const pinfo = (n) => provs.find((p) => p.name === n) || { keys: 0, title: TITLES[n] };
  const seg = (path, opts) => `<div class="seg">${opts.map(([v, l]) => `<button class="${get(d, path) === v ? "on" : ""}" data-act="set" data-path="${path}" data-v="${v}">${l}</button>`).join("")}</div>`;
  const num = (path, label, hint, attrs = "") => `<label class="field">${label}${hint ? ` <span class="hint">${hint}</span>` : ""}<input type="number" ${attrs} value="${esc(get(d, path))}" data-set="${path}" data-type="num"></label>`;
  const txt = (path, label, hint, ph = "") => `<label class="field">${label}${hint ? ` <span class="hint">${hint}</span>` : ""}<input value="${esc(get(d, path))}" placeholder="${esc(ph)}" data-set="${path}"></label>`;
  const orderList = (key, op) => {
    const list = get(d, key);
    const rest = PROVIDERS.filter((p) => !list.includes(p) && pinfo(p)[op]);
    return `<div class="order">${list.map((n, i) => {
      const p = pinfo(n);
      const off = d.providers[n]?.disabled;
      return `<div class="item ${off ? "off" : ""}"><span class="rank">${i + 1}</span><span class="prov-icon" style="width:24px;height:24px;font-size:12px;border-radius:6px;background:${color(n)}">${esc(p.title[0])}</span>
        <b class="grow">${esc(p.title)}</b><span class="muted small">${p.requires_base_url && !(d.providers?.[n]?.base_url || "").trim() ? "未配置地址" : (p.keys ? `${p.usable}/${p.keys} 个 Key` : (p[op + "_keyless"] ? "免 Key 可用" : "未配置 Key"))}</span>
        <button class="ghost sm" data-act="order-move" data-key="${key}" data-i="${i}" data-d="-1" ${i === 0 ? "disabled" : ""}>${icon("up")}</button>
        <button class="ghost sm" data-act="order-move" data-key="${key}" data-i="${i}" data-d="1" ${i === list.length - 1 ? "disabled" : ""}>${icon("down")}</button>
        <button class="ghost sm" title="从列表中移除" data-act="order-remove" data-key="${key}" data-i="${i}">${icon("x")}</button></div>`;
    }).join("")}</div>${rest.length ? `<div class="row small" style="margin-top:8px"><span class="muted">添加：</span>${rest.map((n) => `<button class="sm" data-act="order-add" data-key="${key}" data-n="${n}">${icon("plus")} ${TITLES[n]}</button>`).join("")}</div>` : ""}`;
  };
  return `
  <div class="page-head"><div><h1>路由</h1><p>搜索如何分配到各个 Provider 和 Key。保存后立即对新请求生效。</p></div>
    <div class="row"><button data-act="reset-settings">${icon("undo")} 恢复配置文件默认值</button><button data-act="clear-cache">清空缓存</button></div></div>
  ${S.dirty ? `<div class="card row" style="position:sticky;top:10px;z-index:5;margin-bottom:16px;border-color:var(--accent)"><b class="grow">有未保存的修改</b><button data-act="discard">放弃</button><button class="primary" data-act="save-settings">保存修改</button></div>` : ""}
  <div class="grid g2" style="margin-bottom:16px">
    <div class="card"><h2>搜索策略</h2>
      <div class="row" style="margin-bottom:6px">${seg("search.strategy", [["fallback", "回退模式"], ["fanout", "并发聚合"]])}</div>
      <p class="muted small" style="margin:0 0 14px">${d.search.strategy === "fanout" ? "并行查询多个 Provider 并合并结果（相互排名融合、共识加权、URL 去重）。召回更全，但更费额度。" : "按顺序尝试 Provider，命中第一个有结果的即返回，最省额度。Agent 仍可在单次调用时要求并发聚合。"}</p>
      <h3>从哪个 Provider 开始</h3>
      <div class="row" style="margin-bottom:6px">${seg("search.rotation", [["priority", "优先级"], ["round_robin", "轮询"], ["weighted", "加权"]])}</div>
      <p class="muted small" style="margin:0 0 14px">${{ priority: "始终从下面顺序的第 1 位开始，其余作为备选。", round_robin: "每次请求都换一个 Provider 打头，让花费更均匀。", weighted: "按「Provider 权重 × 可用 Key 数」加权随机选起始 Provider。Key 用光的 Provider 会自动被避开。" }[d.search.rotation]}</p>
      <div class="kv">${num("search.fanout_count", "并发 Provider 数", "", 'min="1" max="6"')}${num("search.max_results", "默认结果数", "", 'min="1" max="30"')}${num("search.snippet_chars", "摘要字数", "每条结果")}${num("search.max_key_attempts", "Key 尝试次数", "每个 Provider")}${txt("search.total_timeout", "总超时", "", "45s")}${txt("search.cache_ttl", "缓存有效期", "0 = 关闭", "10m")}</div>
    </div>
    <div class="card"><h2>搜索顺序</h2>${orderList("search.order", "search")}
      <h2 style="margin-top:20px">正文提取（读页面）顺序</h2>${orderList("extract.order", "extract")}
      <div class="kv" style="margin-top:12px">${num("extract.max_chars", "单页最大字符数", "默认")}${txt("extract.cache_ttl", "页面缓存有效期", "", "30m")}</div></div>
  </div>
  <div class="card flush" style="margin-bottom:16px"><div class="card-head"><h2>Provider</h2><span class="muted small">每个 Key 的上限默认适用于该 Provider 下的所有 Key，除非单独设置过。</span></div>
    <table><thead><tr><th>Provider</th><th>启用</th><th>Key 轮换方式</th><th>默认深度</th><th>超时</th><th>每 Key 每日上限</th><th>每 Key 每月上限</th><th>权重</th><th>Base URL</th></tr></thead><tbody>
    ${PROVIDERS.map((n) => { const ps = d.providers[n] || {}; const b = `providers.${n}`; return `<tr>
      <td style="white-space:nowrap"><span class="row" style="gap:8px;flex-wrap:nowrap"><span class="prov-icon" style="width:24px;height:24px;font-size:12px;border-radius:6px;background:${color(n)}">${TITLES[n][0]}</span><b>${TITLES[n]}</b></span></td>
      <td><label class="switch"><input type="checkbox" ${ps.disabled ? "" : "checked"} data-set="${b}.disabled" data-type="notbool"><span></span></label></td>
      <td><select data-set="${b}.key_strategy">${[["round_robin", "轮询"], ["fill_first", "先用满第一个"], ["least_used", "今日用得最少"]].map(([v, l]) => `<option value="${v}" ${ps.key_strategy === v ? "selected" : ""}>${l}</option>`).join("")}</select></td>
      <td><select data-set="${b}.default_depth">${["fast", "basic", "advanced"].map((v) => `<option ${ps.default_depth === v ? "selected" : ""}>${v}</option>`).join("")}</select></td>
      <td><input style="width:70px" value="${esc(ps.timeout)}" data-set="${b}.timeout"></td>
      <td><input style="width:90px" type="number" min="0" value="${ps.daily_limit || 0}" data-set="${b}.daily_limit" data-type="num"></td>
      <td><input style="width:90px" type="number" min="0" value="${ps.monthly_limit || 0}" data-set="${b}.monthly_limit" data-type="num"></td>
      <td><input style="width:64px" type="number" step="0.1" min="0" value="${ps.weight}" data-set="${b}.weight" data-type="num"></td>
      <td><input style="width:170px" value="${esc(ps.base_url || "")}" placeholder="默认" data-set="${b}.base_url"></td></tr>`; }).join("")}
    </tbody></table></div>
  <div class="grid g2">
    <div class="card"><h2>Key 冷却时间</h2><p class="muted small" style="margin-top:-6px">各类失败后 Key 会被临时停用多久。若 Provider 返回的 Retry-After 更长，则以它为准；连续被限流会指数级延长冷却。</p>
      <div class="kv">${txt("key_policy.rate_limit_cooldown", "被限流（429）", "", "60s")}${txt("key_policy.quota_cooldown", "额度用尽", "多久后重新检查", "24h")}${txt("key_policy.invalid_cooldown", "Key 失效（401）", "", "168h")}${num("key_policy.breaker_threshold", "连续多少次临时错误后暂停 Provider", "")}${txt("key_policy.breaker_cooldown", "暂停时长", "", "2m")}</div></div>
    <div class="card"><h2>日志</h2>
      <label class="check" style="margin-bottom:12px"><input type="checkbox" ${d.log_queries ? "checked" : ""} data-set="log_queries" data-type="bool"> 在活动记录中保存查询词</label>
      <div class="kv">${num("log_retention_days", "活动记录保留时长", "天")}</div></div>
  </div>`;
}

function get(o, path) { return path.split(".").reduce((a, k) => (a == null ? a : a[k]), o); }
function set(o, path, v) { const ks = path.split("."); const last = ks.pop(); const t = ks.reduce((a, k) => (a[k] ??= {}), o); t[last] = v; }

// ---------- playground ----------
function renderPlayground() {
  const P = S.play;
  const chips = (sel, list) => `<div class="chips">${list.map((n) => `<span class="chip ${sel.includes(n) ? "on" : ""}" data-act="play-chip" data-n="${n}">${TITLES[n]}</span>`).join("")}</div>`;
  const sel = (k, opts) => `<select data-play="${k}">${opts.map(([v, l]) => `<option value="${v}" ${P[k] === v ? "selected" : ""}>${l}</option>`).join("")}</select>`;
  let outHTML = "";
  if (P.busy) outHTML = `<div class="empty"><span class="spin"></span><div style="margin-top:8px">搜索中…</div></div>`;
  else if (P.tab === "search" && P.out) {
    const o = P.out.outcome;
    const res = o?.results || [];
    outHTML = `<div class="grid g2" style="grid-template-columns:3fr 2fr">
      <div class="card"><div class="row" style="justify-content:space-between;margin-bottom:10px"><h2 style="margin:0">${res.length} 条结果 ${o?.cached ? '<span class="tag">缓存</span>' : ""}</h2>
        <div class="seg"><button class="${P.agentView ? "" : "on"}" data-act="agent-view" data-v="0">结果</button><button class="${P.agentView ? "on" : ""}" data-act="agent-view" data-v="1">Agent 看到的内容</button></div></div>
        ${P.agentView ? `<pre class="agent">${esc(P.out.text || "")}</pre>` : `${o?.answer ? `<div class="notice" style="margin-bottom:10px"><b>答案（${esc(o.answer_from)}）：</b> ${esc(o.answer)}</div>` : ""}
        <div class="results">${res.map((r, i) => `<div class="result"><div class="t">${i + 1}. <a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.title || r.url)}</a></div><div class="u">${esc(r.url)}</div>
          <div class="row small" style="margin-top:4px">${(r.providers || []).map((p) => `<span class="tag" style="border-color:${color(p)};color:${color(p)}">${TITLES[p] || p}</span>`).join("")}${r.published ? `<span class="muted">${esc(r.published)}</span>` : ""}</div>
          <div class="s">${esc(r.snippet)}</div></div>`).join("") || `<div class="empty">${esc(P.out.error || "没有结果")}</div>`}</div>`}</div>
      <div class="card"><h2>路由轨迹 · ${((o?.elapsed_ms || 0) / 1000).toFixed(2)}s</h2><div class="timeline">${(o?.attempts || []).map(attemptRow).join("") || '<span class="muted">由缓存返回</span>'}</div>
        ${P.out.error ? `<div class="notice warn" style="margin-top:10px">${esc(P.out.error)}</div>` : ""}</div></div>`;
  } else if (P.tab === "extract" && P.ext) {
    const o = P.ext.outcome;
    outHTML = `<div class="grid g2" style="grid-template-columns:3fr 2fr"><div class="card"><h2>Agent 视图</h2><pre class="agent">${esc(P.ext.text || P.ext.error || "")}</pre></div>
      <div class="card"><h2>路由轨迹 · ${((o?.elapsed_ms || 0) / 1000).toFixed(2)}s</h2><div class="timeline">${(o?.attempts || []).map(attemptRow).join("") || '<span class="muted">由缓存返回</span>'}</div></div></div>`;
  }
  const searchForm = `<div class="card" style="margin-bottom:16px">
      <form class="row" data-form="play-search" style="margin-bottom:14px"><input id="pq" class="grow" style="font-size:15px;padding:10px 14px" placeholder="通过你的 Key 池搜索全网…" value="${esc(P.query || "")}" autocomplete="off">
        <button class="primary" type="submit" style="padding:10px 18px" ${P.busy ? "disabled" : ""}>${icon("play")} 搜索</button></form>
      <div class="row" style="gap:16px;align-items:flex-start">
        <label class="field">策略 ${sel("strategy", [["", "默认"], ["fallback", "回退模式"], ["fanout", "并发聚合"]])}</label>
        <label class="field">深度 ${sel("depth", [["", "Provider 默认"], ["fast", "极速"], ["basic", "标准"], ["advanced", "深度"]])}</label>
        <label class="field">主题 ${sel("topic", [["", "通用"], ["news", "新闻"], ["finance", "财经"]])}</label>
        <label class="field">时间范围 ${sel("time_range", [["", "不限"], ["day", "近一天"], ["week", "近一周"], ["month", "近一月"], ["year", "近一年"]])}</label>
        <label class="field">结果数<input type="number" min="1" max="30" value="${P.max_results}" data-play="max_results" style="width:80px"></label>
        <label class="field">Provider <span class="hint">不选 = 使用配置里的顺序</span>${chips(P.providers, PROVIDERS.filter((p) => p !== "jina_local"))}</label>
        <div class="field" style="gap:6px;padding-top:4px"><label class="check"><input type="checkbox" ${P.include_answer ? "checked" : ""} data-play="include_answer"> 生成答案（Tavily）</label>
        <label class="check"><input type="checkbox" ${P.no_cache ? "checked" : ""} data-play="no_cache"> 跳过缓存</label></div>
      </div></div>`;
  const extractForm = `<div class="card" style="margin-bottom:16px"><form data-form="play-extract" class="grid" style="gap:12px">
      <label class="field">URL <span class="hint">每行一个，最多 10 个</span><textarea id="pu" rows="3" placeholder="https://example.com/article">${esc(P.urls || "")}</textarea></label>
      <div class="row" style="align-items:flex-end"><label class="field grow">关注点（可选）<input id="pf" value="${esc(P.focus || "")}" placeholder="想在页面里找什么"></label>
        <label class="field">最大字符数<input id="pm" type="number" value="${P.max_chars || 4000}" style="width:110px"></label>
        <label class="field">Provider ${chips(P.providers, ["tavily", "exa", "parallel", "keenable", "jina_local", "jina", "firecrawl"])}</label>
        <button class="primary" type="submit" ${P.busy ? "disabled" : ""}>${icon("play")} 抓取</button></div></form></div>`;
  return `<div class="page-head"><div><h1>调试台</h1><p>直接运行与 Agent 相同的工具调用，看清每次请求命中的是哪个 Provider 和 Key。</p></div></div>
    <div class="tabs"><button class="${P.tab === "search" ? "on" : ""}" data-act="play-tab" data-t="search">web_search</button><button class="${P.tab === "extract" ? "on" : ""}" data-act="play-tab" data-t="extract">web_extract</button></div>
    ${P.tab === "search" ? searchForm : extractForm}${outHTML}`;
}

// ---------- activity ----------
function renderActivity() {
  return `<div class="page-head"><div><h1>活动记录</h1><p>来自 Agent、CLI 和调试台的每一次工具调用。点击某一行可查看每个 Provider 与 Key 的尝试过程。</p></div>
    <div class="row"><input placeholder="搜索查询词、客户端、Provider…" value="${esc(S.reqQuery)}" data-input="req-q" style="width:280px"><button data-act="reload-req">${icon("refresh")} 刷新</button></div></div>
    <div class="card flush">${reqTable(S.requests, false)}</div>
    ${S.requests.length >= 100 ? `<div class="row" style="justify-content:center;margin-top:12px"><button data-act="more-req">加载更多</button></div>` : ""}`;
}

// ---------- clients & access ----------
const PROXIED = ["tavily", "exa", "firecrawl", "parallel", "keenable", "brave", "jina", "jina_local"];

function snippets(token) {
  const url = ORIGIN() + "/mcp";
  const tok = token || "<YOUR_SEARCHHUB_KEY>";
  const needTok = !S.me?.mcp_open || token;
  const hdr = needTok ? ` \\\n  --header "Authorization: Bearer ${tok}"` : "";
  return {
    claude: { label: "Claude Code", lang: "bash", text: `claude mcp add --transport http searchhub ${url}${hdr}` },
    skill: { label: "Agent Skill", lang: "bash", text: skillSnippet(tok) },
    json: { label: "MCP JSON", lang: "json", text: JSON.stringify({ mcpServers: { searchhub: needTok ? { type: "http", url, headers: { Authorization: `Bearer ${tok}` } } : { type: "http", url } } }, null, 2) },
    codex: { label: "Codex", lang: "toml", text: `# ~/.codex/config.toml\n[mcp_servers.searchhub]\nurl = "${url}"${needTok ? `\nbearer_token_env_var = "SEARCHHUB_TOKEN"   # export SEARCHHUB_TOKEN=${tok}` : ""}` },
    curl: { label: "REST (curl)", lang: "bash", text: apiExamples(tok) },
    python: { label: "Python SDKs", lang: "python", text: sdkExamples(tok) },
  };
}

function skillSnippet(tok) {
  const o = ORIGIN();
  return `# 安装一份 SKILL.md 与辅助脚本，任何支持 skill 的 Agent 都能使用
# （默认目录 ~/.claude/skills，也可以指定别的目录，比如 ~/.codex/skills）
curl -fsSL ${o}/skill/install.sh | sh
export SEARCHHUB_API_KEY=${tok}

# 或者直接调用搜索 API：
curl -s ${o}/v1/search -H "Authorization: Bearer ${tok}" \\
  -H "Content-Type: application/json" -d '{"query": "latest Go release", "max_results": 5}'`;
}

function apiExamples(tok) {
  const o = ORIGIN();
  return `# 请求体与响应和官方 API 完全一致，
# 只有 base URL 和 Key 需要替换。

curl ${o}/tavily/search \\
  -H "Authorization: Bearer ${tok}" -H "Content-Type: application/json" \\
  -d '{"query": "latest Go release", "max_results": 3}'

curl ${o}/exa/search \\
  -H "x-api-key: ${tok}" -H "Content-Type: application/json" \\
  -d '{"query": "latest Go release", "numResults": 3}'

curl ${o}/firecrawl/v2/scrape \\
  -H "Authorization: Bearer ${tok}" -H "Content-Type: application/json" \\
  -d '{"url": "https://go.dev/blog", "formats": ["markdown"]}'

curl ${o}/parallel/v1/search \\
  -H "x-api-key: ${tok}" -H "Content-Type: application/json" \\
  -d '{"objective": "latest Go release", "search_queries": ["Go release"]}'`;
}

function sdkExamples(tok) {
  const o = ORIGIN();
  return `KEY = "${tok}"

from tavily import TavilyClient
tavily = TavilyClient(api_key=KEY, api_base_url="${o}/tavily")

from exa_py import Exa
exa = Exa(api_key=KEY, base_url="${o}/exa")

from firecrawl import Firecrawl
firecrawl = Firecrawl(api_key=KEY, api_url="${o}/firecrawl")

from parallel import Parallel
parallel = Parallel(api_key=KEY, base_url="${o}/parallel")`;
}

function limitText(c) {
  const parts = [];
  if (c.rpm_limit) parts.push(`${fmtN(c.rpm_limit)}/min`);
  if (c.daily_limit) parts.push(`${fmtN(c.daily_limit)}/day`);
  if (c.monthly_limit) parts.push(`${fmtN(c.monthly_limit)}/month`);
  return parts.length ? parts.join(" · ") : '<span class="muted">不限</span>';
}

function usageCell(used, limit) {
  if (!limit) return `<span>${fmtN(used)}</span>`;
  const p = Math.min(100, pct(used, limit));
  const col = p >= 100 ? "var(--bad)" : p >= 80 ? "var(--warn)" : "var(--ok)";
  return `<div style="min-width:90px"><div class="small">${fmtN(used)} / ${fmtN(limit)}</div><div class="meter"><i style="width:${p}%;background:${col}"></i></div></div>`;
}

function clientStatus(c) {
  if (c.disabled) return statusPill("disabled");
  if (c.expires_at && !c.expires_at.startsWith("0001") && new Date(c.expires_at) < new Date()) return `<span class="pill" style="color:var(--bad)">已过期</span>`;
  if (c.daily_limit && c.today >= c.daily_limit) return `<span class="pill" style="color:#ca8a04">已达每日上限</span>`;
  if (c.monthly_limit && c.month >= c.monthly_limit) return `<span class="pill" style="color:#a16207">已达每月上限</span>`;
  return statusPill("active");
}

function renderAgents() {
  const sn = snippets();
  const cur = sn[S.snippet] || sn.claude;
  const o = ORIGIN();
  const open = S.me?.mcp_open;
  const local = !S.me?.public_url && S.me?.listen && /^(127\.|localhost|\[::1\])/.test(S.me.listen) && /^(127\.|localhost|\[::1\])/.test(location.hostname);
  return `<div class="page-head"><div><h1>客户端与访问</h1><p>给每个人或每个 Agent 单独分配一把 SearchHub Key。它既可用于 MCP 接入，也可直接顶替他们自己的 Tavily、Exa、Firecrawl、Parallel Key。你的 Provider Key 始终不会被共享出去。</p></div>
    <button class="primary" data-act="new-client">${icon("plus")} 新建客户端 Key</button></div>
  ${S.me?.public_url ? `<div class="notice small" style="margin-bottom:16px">对外地址：<code>${esc(S.me.public_url)}</code>。已关闭免 Key 访问，所有请求都需要客户端 Key。</div>` : ""}
  ${local ? `<div class="notice small" style="margin-bottom:16px">服务当前监听 <code>${esc(S.me.listen)}</code>，因此只有本机程序能访问。若要让其他人接入，请修改配置中的 <code>listen</code>（例如改成你的 Tailscale 地址）后重启。</div>` : ""}
  <div class="grid g2" style="margin-bottom:16px">
    <div class="card"><h2>接入地址</h2>
      <table class="kv-table"><tbody>
        <tr><td class="small muted">MCP</td><td><div class="copybox"><code>${esc(o)}/mcp</code><button data-act="copy" data-text="${esc(o)}/mcp">${icon("copy")}</button></div></td></tr>
        <tr><td class="small muted">搜索 API</td><td><div class="copybox"><code>${esc(o)}/v1/search</code><button data-act="copy" data-text="${esc(o)}/v1/search">${icon("copy")}</button></div></td></tr>
        <tr><td class="small muted">Agent Skill</td><td><div class="copybox"><code>${esc(o)}/skill/SKILL.md</code><button data-act="copy" data-text="${esc(o)}/skill/SKILL.md">${icon("copy")}</button></div></td></tr>
        ${PROXIED.map((p) => `<tr><td class="small muted">${TITLES[p]} API</td><td><div class="copybox"><code>${esc(o)}/${p}</code><button data-act="copy" data-text="${esc(o)}/${p}">${icon("copy")}</button></div></td></tr>`).join("")}
        <tr><td class="small muted">客户端门户</td><td><div class="copybox"><code>${esc(o)}/portal</code><button data-act="copy" data-text="${esc(o)}/portal">${icon("copy")}</button></div></td></tr>
      </tbody></table>
      <div class="notice ${open ? "warn" : ""} small" style="margin-top:12px">${open ? "开放中：还没有任何客户端 Key，且服务只监听本机，所以本机程序无需 Key 即可连接。一旦创建 Key，就必须带 Key。" : S.me?.public_mcp ? "public_mcp 已开启：Key 为可选项。任何能访问到本服务的人都能用你的 Provider Key。" : "已保护：每个请求都必须携带 SearchHub 客户端 Key。"}</div>
      <p class="small muted" style="margin-bottom:0">兼容各 Provider 的接口可以把客户端 Key 放在原本填 Provider Key 的位置（<code>Authorization: Bearer</code>、<code>x-api-key</code>，或 Tavily 的 <code>api_key</code> 字段）。调用会在你的 Key 池里轮换，遇到限流或额度用尽时自动换下一把。</p></div>
    <div class="card"><div class="row" style="justify-content:space-between;margin-bottom:10px;gap:8px"><h2 style="margin:0">接入代码片段</h2>
      <div class="seg">${Object.entries(sn).map(([k, v]) => `<button class="${S.snippet === k ? "on" : ""}" data-act="snippet" data-k="${k}">${v.label}</button>`).join("")}</div></div>
      <div class="copybox"><pre class="mono">${esc(cur.text)}</pre><button data-act="copy" data-text="${esc(cur.text)}">${icon("copy")}</button></div></div>
  </div>
  <div class="card flush"><div class="card-head"><h2>客户端 Key</h2><span class="muted small">Key 只以哈希形式存储，且仅在创建时显示一次。限额按下表统计：搜索和读取页面计入，状态查询不计入。</span></div>
    ${S.clients.length ? `<table><thead><tr><th>客户端</th><th>Key</th><th>状态</th><th>限额</th><th>今日</th><th>本月</th><th>可用能力</th><th>启用</th><th></th></tr></thead><tbody>
    ${S.clients.map((c) => `<tr><td><b>${esc(c.name)}</b>${c.note ? `<div class="small muted trunc" style="max-width:200px">${esc(c.note)}</div>` : ""}<div class="small muted">${ago(c.last_used_at) === "从未使用" ? "从未使用" : "最近使用：" + ago(c.last_used_at)}</div></td>
      <td class="mono muted small" style="white-space:nowrap">${esc(c.token_hint)}</td>
      <td>${clientStatus(c)}</td>
      <td class="small" style="white-space:nowrap">${limitText(c)}</td>
      <td>${usageCell(c.today, c.daily_limit)}</td>
      <td>${usageCell(c.month, c.monthly_limit)}</td>
      <td class="small" style="white-space:nowrap">${[c.allow_mcp ? "MCP/Skill" : "", c.allow_proxy ? "Provider 兼容 API" : ""].filter(Boolean).join(" + ")}<div class="muted">${c.providers.length ? c.providers.map((p) => TITLES[p]).join(", ") : "全部 Provider"}</div>
        ${c.expires_at && !c.expires_at.startsWith("0001") ? `<div class="muted">有效期至 ${esc(c.expires_at.slice(0, 10))}</div>` : ""}</td>
      <td><label class="switch"><input type="checkbox" ${c.disabled ? "" : "checked"} data-change="client-enable" data-id="${c.id}"><span></span></label></td>
      <td><div class="actions">
        <button class="ghost sm" title="编辑限额" data-act="edit-client" data-id="${c.id}">${icon("edit")}</button>
        <button class="ghost sm" title="签发新 Key" data-act="rotate-client" data-id="${c.id}">${icon("refresh")}</button>
        <button class="ghost sm danger" title="删除" data-act="del-client" data-id="${c.id}">${icon("trash")}</button></div></td></tr>`).join("")}</tbody></table>`
    : `<div class="empty"><b>还没有客户端 Key</b>${open ? "本机程序无需 Key 即可连接。" : "为每个要使用本服务的人或 Agent 各建一把 Key。"}</div>`}</div>`;
}

function clientBody(c) {
  const v = c || { name: "", note: "", rpm_limit: 60, daily_limit: 1000, monthly_limit: 0, providers: [], allow_mcp: true, allow_proxy: true, expires_at: "" };
  const exp = v.expires_at && !v.expires_at.startsWith("0001") ? v.expires_at.slice(0, 10) : "";
  return `<div class="grid g2">
      <label class="field">名称 <span class="hint">人或 Agent，例如 alice、research-bot</span><input id="cf-name" value="${esc(v.name)}"></label>
      <label class="field">备注 <span class="hint">可选，只有你能看到</span><input id="cf-note" value="${esc(v.note)}"></label>
    </div>
    <h3 style="margin:16px 0 6px">限流与配额 <span class="hint small muted" style="font-weight:400">0 = 不限</span></h3>
    <div class="grid g3">
      <label class="field">每分钟请求数<input id="cf-rpm" type="number" min="0" value="${v.rpm_limit}"></label>
      <label class="field">每天请求数<input id="cf-day" type="number" min="0" value="${v.daily_limit}"></label>
      <label class="field">每月请求数<input id="cf-mon" type="number" min="0" value="${v.monthly_limit}"></label>
    </div>
    <h3 style="margin:16px 0 6px">这把 Key 可以使用的功能</h3>
    <div class="row" style="gap:18px;margin-bottom:10px">
      <label class="check"><input type="checkbox" id="cf-mcp" ${v.allow_mcp ? "checked" : ""}> MCP、搜索 API 与 Agent Skill</label>
      <label class="check"><input type="checkbox" id="cf-proxy" ${v.allow_proxy ? "checked" : ""}> Provider 兼容 API</label>
    </div>
    <label class="field">Provider <span class="hint">不选 = 全部 Provider</span>
      <div class="chips" id="cf-provs">${PROVIDERS.map((p) => `<span class="chip ${v.providers.includes(p) ? "on" : ""}" data-n="${p}">${TITLES[p]}</span>`).join("")}</div></label>
    <label class="field" style="margin-top:12px;max-width:240px">到期日 <span class="hint">可选；过了这一天 Key 就失效</span><input id="cf-exp" type="date" value="${exp}"></label>`;
}

function readClientForm(ov, c) {
  return {
    name: $("#cf-name", ov).value.trim(), note: $("#cf-note", ov).value,
    rpm_limit: +$("#cf-rpm", ov).value || 0, daily_limit: +$("#cf-day", ov).value || 0, monthly_limit: +$("#cf-mon", ov).value || 0,
    allow_mcp: $("#cf-mcp", ov).checked, allow_proxy: $("#cf-proxy", ov).checked,
    providers: $$("#cf-provs .chip.on", ov).map((x) => x.dataset.n), expires: $("#cf-exp", ov).value,
    disabled: c ? c.disabled : false,
  };
}

function clientModal(c) {
  modal({
    title: c ? `编辑 ${c.name}` : "新建客户端 Key", wide: true,
    body: clientBody(c),
    foot: `<button data-act="close-modal">取消</button><button class="primary" id="cf-go">${c ? "保存" : "创建 Key"}</button>`,
    onMount: (ov) => {
      $$("#cf-provs .chip", ov).forEach((ch) => (ch.onclick = () => ch.classList.toggle("on")));
      $("#cf-go", ov).onclick = async () => {
        try {
          const body = readClientForm(ov, c);
          if (c) { await api("PATCH", `/api/clients/${c.id}`, body); closeModal(); toast("已保存", "ok"); }
          else { const r = await api("POST", "/api/clients", body); showToken(body.name, r.token, "Key 已创建"); }
          await loadClients(); await loadMe(); render();
        } catch (e) { toast(e.message, "err"); }
      };
    },
  });
}

function showToken(name, token, title) {
  const sn = snippets(token);
  modal({ title: `${title}: ${name}`, wide: true,
    body: `<div class="notice warn small">请立即复制这把 Key，并私下发给 ${esc(name)}。之后不会再显示。</div>
      <div class="copybox"><code>${esc(token)}</code><button data-act="copy" data-text="${esc(token)}">${icon("copy")} 复制</button></div>
      <p class="small muted">对方可以用这把 Key 登录 <code>${esc(ORIGIN())}/portal</code>，查看自己的用量与接入说明。</p>
      ${["claude", "skill", "json", "curl"].map((k) => `<div><h3>${esc(sn[k].label)}</h3><div class="copybox"><pre class="mono">${esc(sn[k].text)}</pre><button data-act="copy" data-text="${esc(sn[k].text)}">${icon("copy")}</button></div></div>`).join("")}`,
    foot: `<button class="primary" data-act="close-modal">完成</button>` });
}

// ---------- login ----------
function renderLogin() {
  return `<div class="login"><form class="card" data-form="login">
    <div class="brand" style="padding:0"><div class="logo">${icon("play").replace('stroke="currentColor"', 'stroke="white"')}</div><div>SearchHub<small>管理后台</small></div></div>
    <label class="field">管理员令牌 <span class="hint">服务首次启动时会打印出来。随时可用 <code>searchhub admin-token</code> 再次查看。</span><input type="password" id="lt" autocomplete="current-password" autofocus></label>
    <button class="primary" type="submit" style="justify-content:center">登录</button></form></div>`;
}

// ---------- data loading ----------
async function loadMe() { S.me = await api("GET", "/api/me"); }
async function loadOverview() { S.overview = await api("GET", "/api/overview"); S.settings = S.overview.settings; }
async function loadKeys() { S.keys = (await api("GET", "/api/keys")) || []; }
async function loadUsage() { S.usage = await api("GET", "/api/usage?days=14"); }
async function loadRequests(more) {
  const before = more && S.requests.length ? S.requests[S.requests.length - 1].id : 0;
  const rows = await api("GET", `/api/requests?limit=100&before=${before}&q=${encodeURIComponent(S.reqQuery)}`);
  S.requests = more ? S.requests.concat(rows) : rows;
}
async function loadClients() { S.clients = await api("GET", "/api/clients"); }

async function refresh() {
  const p = page();
  const jobs = [loadOverview()];
  if (p === "dashboard") jobs.push(loadUsage());
  if (p === "keys") jobs.push(loadKeys());
  if (p === "activity") jobs.push(loadRequests());
  if (p === "agents") jobs.push(loadClients(), loadMe());
  await Promise.all(jobs);
  if (p === "routing" && !S.dirty) S.draft = structuredClone(S.settings);
  render();
}

// ---------- render ----------
function render() {
  const root = $("#root");
  if (S.authed === false) { root.innerHTML = renderLogin(); return; }
  if (S.authed === null) { root.innerHTML = ""; return; }
  const p = page();
  const body = { dashboard: renderDashboard, keys: renderKeys, routing: renderRouting, playground: renderPlayground, activity: renderActivity, agents: renderAgents }[p] || renderDashboard;
  // Keep focus and caret in text inputs across re-renders.
  const ae = document.activeElement;
  const focusSel = ae && ae.dataset && (ae.dataset.input || ae.dataset.set || ae.id) ? (ae.dataset.input ? `[data-input="${ae.dataset.input}"]` : ae.dataset.set ? `[data-set="${ae.dataset.set}"]` : "#" + ae.id) : null;
  const caret = ae && "selectionStart" in ae ? ae.selectionStart : null;
  root.innerHTML = shell(body());
  if (focusSel) { const el = $(focusSel); if (el) { el.focus(); try { caret != null && el.setSelectionRange(caret, caret); } catch { /* ignore */ } } }
}

// ---------- events ----------
const actions = {
  "close-modal": closeModal,
  copy: (el) => copy(el.dataset.text),
  theme: () => { const t = document.documentElement.dataset.theme === "dark" ? "light" : "dark"; document.documentElement.dataset.theme = t; localStorage.setItem("theme", t); },
  logout: async () => { await api("POST", "/api/logout"); S.authed = false; render(); },
  "add-keys": (el) => addKeysModal(el.dataset.p),
  "goto-keys": (el) => { S.keyTab = el.dataset.p; location.hash = "#/keys"; },
  "config-url": (el) => configURLModal(el.dataset.p),
  "key-tab": (el) => { S.keyTab = el.dataset.t; render(); },
  "test-key": async (el) => {
    el.innerHTML = '<span class="spin"></span>';
    try {
      const r = await api("POST", `/api/keys/${el.dataset.id}/test`);
      if (r.ok) toast(`Key 可用${r.note ? " — " + r.note : ""}${r.quota_limit ? `（已用额度 ${Math.round(r.quota_used)}/${Math.round(r.quota_limit)}）` : ""}`, "ok");
      else toast("Key 测试失败：" + r.error, "err");
    } catch (e) { toast(e.message, "err"); }
    await refresh();
  },
  "reset-key": async (el) => { await api("POST", `/api/keys/${el.dataset.id}/reset`); toast("已清除冷却", "ok"); await refresh(); },
  "edit-key": (el) => editKeyModal(S.keys.find((k) => k.id === +el.dataset.id)),
  "del-key": async (el) => {
    const k = S.keys.find((x) => x.id === +el.dataset.id);
    if (!(await confirmBox("删除这把 Key？", `确定删除 ${esc(TITLES[k.provider])} 的 Key <code>${esc(k.masked)}</code>${k.label ? `（${esc(k.label)}）` : ""}吗？删除后无法恢复。${k.source === "config" ? "<br><br>这把 Key 来自配置文件或环境变量，除非你在那里删掉，否则下次重启会再次被加进来。" : ""}`, "删除", true))) return;
    await api("DELETE", `/api/keys/${k.id}`); toast("Key 已删除", "ok"); await refresh();
  },
  "test-provider": async (el) => {
    const p = el.dataset.p;
    el.disabled = true; el.innerHTML = '<span class="spin"></span> 测试中…';
    try {
      const r = (await api("POST", `/api/providers/${p}/test`)) || [];
      const bad = r.filter((x) => !x.ok).length;
      toast(`${TITLES[p]}：${r.length - bad}/${r.length} 个 Key 可用`, bad ? "err" : "ok");
    } catch (e) { toast(e.message, "err"); }
    await refresh();
  },
  "reset-provider": async (el) => { await api("POST", `/api/providers/${el.dataset.p}/reset`); toast("冷却已清除", "ok"); await refresh(); },
  "refresh-quota": async (el) => { el.disabled = true; el.innerHTML = '<span class="spin"></span> 刷新中…'; await api("POST", "/api/quota/refresh"); toast("额度已刷新", "ok"); await refresh(); },
  set: (el) => { set(S.draft, el.dataset.path, el.dataset.v); S.dirty = true; render(); },
  "order-move": (el) => { const l = get(S.draft, el.dataset.key); const i = +el.dataset.i, j = i + +el.dataset.d; [l[i], l[j]] = [l[j], l[i]]; S.dirty = true; render(); },
  "order-remove": (el) => { get(S.draft, el.dataset.key).splice(+el.dataset.i, 1); S.dirty = true; render(); },
  "order-add": (el) => { get(S.draft, el.dataset.key).push(el.dataset.n); S.dirty = true; render(); },
  discard: () => { S.draft = structuredClone(S.settings); S.dirty = false; render(); },
  "save-settings": async () => {
    try { S.settings = await api("PUT", "/api/settings", S.draft); S.draft = structuredClone(S.settings); S.dirty = false; toast("路由已保存", "ok"); await refresh(); }
    catch (e) { toast(e.message, "err"); }
  },
  "reset-settings": async () => {
    if (!(await confirmBox("重置路由？", "会放弃你在本界面做的所有路由修改，恢复成配置文件的默认值，确定继续？", "重置", true))) return;
    S.settings = await api("POST", "/api/settings/reset"); S.draft = structuredClone(S.settings); S.dirty = false; toast("已恢复默认值", "ok"); render();
  },
  "clear-cache": async () => { await api("POST", "/api/cache/clear"); toast("缓存已清空", "ok"); },
  "play-tab": (el) => { S.play.tab = el.dataset.t; render(); },
  "play-chip": (el) => { const l = S.play.providers; const n = el.dataset.n; const i = l.indexOf(n); i >= 0 ? l.splice(i, 1) : l.push(n); render(); },
  "agent-view": (el) => { S.play.agentView = el.dataset.v === "1"; render(); },
  "toggle-req": (el) => { const id = +el.dataset.id; S.expanded.has(id) ? S.expanded.delete(id) : S.expanded.add(id); render(); },
  "reload-req": async () => { await loadRequests(); render(); },
  "more-req": async () => { await loadRequests(true); render(); },
  "new-client": () => clientModal(null),
  "edit-client": (el) => clientModal(S.clients.find((x) => x.id === +el.dataset.id)),
  "rotate-client": async (el) => {
    const c = S.clients.find((x) => x.id === +el.dataset.id);
    if (!(await confirmBox("签发新 Key？", `<b>${esc(c.name)}</b> 当前的 Key 会立即失效。限额与用量历史会保留。`, "签发新 Key", true))) return;
    const r = await api("POST", `/api/clients/${c.id}/rotate`);
    await loadClients(); render(); showToken(c.name, r.token, "新 Key");
  },
  snippet: (el) => { S.snippet = el.dataset.k; render(); },
  "del-client": async (el) => {
    const c = S.clients.find((x) => x.id === +el.dataset.id);
    if (!(await confirmBox("删除客户端？", `确定删除 <b>${esc(c.name)}</b> 吗？其 Key 会立即失效，且无法恢复；若只想暂停访问，请直接关掉那把 Key。`, "删除", true))) return;
    await api("DELETE", `/api/clients/${c.id}`); await loadClients(); await loadMe(); render();
  },
};

document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]");
  if (!el || el.tagName === "INPUT") return;
  const fn = actions[el.dataset.act];
  if (fn) { e.preventDefault(); Promise.resolve(fn(el)).catch((err) => toast(err.message, "err")); }
});

document.addEventListener("change", async (e) => {
  const el = e.target;
  try {
    if (el.dataset.change === "key-enable") {
      const k = S.keys.find((x) => x.id === +el.dataset.id);
      await api("PATCH", `/api/keys/${k.id}`, { label: k.label, enabled: el.checked, daily_limit: k.key_daily_limit, monthly_limit: k.key_monthly_limit });
      toast(el.checked ? "Key 已启用" : "Key 已停用", "ok"); await refresh();
    } else if (el.dataset.change === "key-status") { S.keyStatus = el.value; render(); }
    else if (el.dataset.change === "client-enable") {
      const c = S.clients.find((x) => x.id === +el.dataset.id);
      await api("PATCH", `/api/clients/${c.id}`, { name: c.name, note: c.note, rpm_limit: c.rpm_limit, daily_limit: c.daily_limit, monthly_limit: c.monthly_limit,
        providers: c.providers, allow_mcp: c.allow_mcp, allow_proxy: c.allow_proxy, expires: c.expires_at && !c.expires_at.startsWith("0001") ? c.expires_at.slice(0, 10) : "", disabled: !el.checked });
      toast(el.checked ? "Key 已启用" : "Key 已停用", "ok"); await loadClients(); render();
    }
    else if (el.dataset.set) {
      let v = el.value;
      if (el.dataset.type === "num") v = el.value === "" ? 0 : +el.value;
      if (el.dataset.type === "bool") v = el.checked;
      if (el.dataset.type === "notbool") v = !el.checked;
      set(S.draft, el.dataset.set, v); S.dirty = true; render();
    } else if (el.dataset.play) {
      S.play[el.dataset.play] = el.type === "checkbox" ? el.checked : el.type === "number" ? +el.value : el.value;
    }
  } catch (err) { toast(err.message, "err"); }
});

let filterTimer;
document.addEventListener("input", (e) => {
  const el = e.target;
  if (el.dataset.input === "key-filter") { S.keyFilter = el.value; render(); }
  if (el.dataset.input === "req-q") { S.reqQuery = el.value; clearTimeout(filterTimer); filterTimer = setTimeout(async () => { await loadRequests(); render(); }, 300); }
  if (el.id === "pq") S.play.query = el.value;
  if (el.id === "pu") S.play.urls = el.value;
  if (el.id === "pf") S.play.focus = el.value;
  if (el.id === "pm") S.play.max_chars = +el.value;
});

document.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target.dataset.form;
  if (f === "login") {
    try { await api("POST", "/api/login", { token: $("#lt").value }); S.authed = true; await loadMe(); await refresh(); }
    catch (err) { toast(err.message, "err"); }
  } else if (f === "play-search") {
    const P = S.play;
    P.query = $("#pq").value.trim();
    if (!P.query) return;
    P.busy = true; render();
    try {
      P.out = await api("POST", "/api/playground/search", { query: P.query, strategy: P.strategy, providers: P.providers.filter((p) => p !== "jina_local"), depth: P.depth, topic: P.topic, time_range: P.time_range, max_results: P.max_results, include_answer: P.include_answer, no_cache: P.no_cache });
    } catch (err) { P.out = { error: err.message, outcome: null }; }
    P.busy = false; render(); loadOverview().catch(() => {});
  } else if (f === "play-extract") {
    const P = S.play;
    const urls = $("#pu").value.split(/\s+/).filter(Boolean);
    if (!urls.length) return;
    P.busy = true; render();
    try {
      P.ext = await api("POST", "/api/playground/extract", { urls, query: $("#pf").value, max_chars: +$("#pm").value || 4000, providers: P.providers.filter((p) => p !== "brave"), no_cache: true });
    } catch (err) { P.ext = { error: err.message }; }
    P.busy = false; render();
  }
});

// chart tooltip
document.addEventListener("mousemove", (e) => {
  const g = e.target.closest && e.target.closest("[data-tip]");
  let tip = $("#tip");
  if (!g) { tip?.remove(); return; }
  if (!tip) { tip = document.createElement("div"); tip.id = "tip"; tip.className = "tooltip"; document.body.appendChild(tip); }
  tip.textContent = g.dataset.tip;
  tip.style.left = Math.min(e.clientX + 12, innerWidth - tip.offsetWidth - 8) + "px";
  tip.style.top = e.clientY + 14 + "px";
});

window.addEventListener("hashchange", () => { S.expanded.clear(); refresh().catch(() => {}); });

// auto-refresh live pages
setInterval(() => {
  if (!S.authed || document.hidden || $("#modal") || S.play.busy) return;
  const p = page();
  if (p === "dashboard" || p === "keys" || p === "agents") refresh().catch(() => {});
}, 10000);

// boot
(async function boot() {
  const t = localStorage.getItem("theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  document.documentElement.dataset.theme = t;
  try { await loadMe(); S.authed = true; await refresh(); }
  catch { S.authed = false; render(); }
})();
