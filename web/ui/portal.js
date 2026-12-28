// SearchHub client portal: people sign in with their own SearchHub key to see
// their limits, usage and setup instructions. Plain JS, no build step.
"use strict";

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmtN = (n) => (n ?? 0).toLocaleString();
const TITLES = { tavily: "Tavily", exa: "Exa", parallel: "Parallel", keenable: "Keenable", brave: "Brave", firecrawl: "Firecrawl", jina: "Jina", jina_local: "本地 Jina" };
const AUTH = { tavily: "Authorization: Bearer", exa: "x-api-key", firecrawl: "Authorization: Bearer", parallel: "x-api-key", keenable: "X-API-Key", brave: "X-Subscription-Token", jina: "Authorization: Bearer", jina_local: "Authorization: Bearer" };
const P = { me: null, tab: "claude", newKey: null };

async function api(method, path, body) {
  const opt = { method, headers: { "X-Requested-With": "searchhub" }, credentials: "same-origin" };
  if (body !== undefined) { opt.headers["Content-Type"] = "application/json"; opt.body = JSON.stringify(body); }
  const r = await fetch(path, opt);
  let data = null;
  try { data = await r.json(); } catch { /* empty */ }
  if (!r.ok) throw Object.assign(new Error((data && data.error) || r.statusText), { status: r.status });
  return data;
}

function toast(msg, kind = "") {
  const el = document.createElement("div");
  el.className = "toast " + kind;
  el.textContent = msg;
  $("#toasts").appendChild(el);
  setTimeout(() => el.remove(), kind === "err" ? 6000 : 3200);
}

const copyBtn = (text, label = "复制") => `<button data-copy="${esc(text)}">${label}</button>`;

function meter(used, limit) {
  if (!limit) return `<div class="stat"><b>${fmtN(used)}</b><span class="muted small"> 不限</span></div>`;
  const p = Math.min(100, Math.round((used / limit) * 100));
  return `<div><div><b style="font-size:22px">${fmtN(used)}</b> <span class="muted">/ ${fmtN(limit)}</span></div>
    <div class="meter ${p >= 100 ? "bad" : p >= 80 ? "warn" : ""}" style="margin-top:6px"><i style="width:${p}%"></i></div></div>`;
}

function snippets(c) {
  const o = location.origin, tok = P.newKey || "<YOUR_SEARCHHUB_KEY>";
  const out = {};
  if (c.allow_mcp) {
    out.claude = { label: "Claude Code", text: `claude mcp add --transport http searchhub ${o}/mcp \\\n  --header "Authorization: Bearer ${tok}"` };
    out.skill = { label: "Agent Skill", text: `# 安装一份 SKILL.md 与辅助脚本，任何支持 skill 的 Agent 都能用\n# （默认目录 ~/.claude/skills，也可以指定别的目录，比如 ~/.codex/skills）\ncurl -fsSL ${o}/skill/install.sh | sh\nexport SEARCHHUB_API_KEY=${tok}\n\n# 或者直接调用搜索 API：\ncurl -s ${o}/v1/search -H "Authorization: Bearer ${tok}" \\\n  -H "Content-Type: application/json" -d '{"query": "latest Go release", "max_results": 5}'` };
    out.json = { label: "MCP JSON", text: JSON.stringify({ mcpServers: { searchhub: { type: "http", url: o + "/mcp", headers: { Authorization: `Bearer ${tok}` } } } }, null, 2) };
  }
  if (c.allow_proxy) {
    out.curl = { label: "REST (curl)", text: `curl ${o}/tavily/search \\\n  -H "Authorization: Bearer ${tok}" -H "Content-Type: application/json" \\\n  -d '{"query": "latest Go release", "max_results": 3}'\n\ncurl ${o}/exa/search \\\n  -H "x-api-key: ${tok}" -H "Content-Type: application/json" \\\n  -d '{"query": "latest Go release", "numResults": 3}'` };
    out.python = { label: "Python SDKs", text: `KEY = "${tok}"\n\nfrom tavily import TavilyClient\ntavily = TavilyClient(api_key=KEY, api_base_url="${o}/tavily")\n\nfrom exa_py import Exa\nexa = Exa(api_key=KEY, base_url="${o}/exa")\n\nfrom firecrawl import Firecrawl\nfirecrawl = Firecrawl(api_key=KEY, api_url="${o}/firecrawl")\n\nfrom parallel import Parallel\nparallel = Parallel(api_key=KEY, base_url="${o}/parallel")` };
  }
  return out;
}

function renderLogin() {
  return `<div class="login"><form class="card" id="login">
    <div class="brand" style="padding:0"><div class="logo"><svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2"><circle cx="11" cy="11" r="6"/><path d="M16 16l5 5"/></svg></div><div>SearchHub<small>我的访问</small></div></div>
    <label class="field">你的 SearchHub Key <span class="hint">以 <code>shub_</code> 开头。没有的话找管理员要一把。</span><input type="password" id="k" autocomplete="current-password" autofocus></label>
    <button class="primary" type="submit" style="justify-content:center">登录</button></form></div>`;
}

function renderMe() {
  const m = P.me, c = m.client;
  const exp = c.expires_at && !c.expires_at.startsWith("0001") ? c.expires_at.slice(0, 10) : "";
  const days = [];
  for (let i = 29; i >= 0; i--) { const d = new Date(Date.now() - i * 864e5); days.push(d.toISOString().slice(0, 10)); }
  const vals = days.map((d) => m.daily[d] || 0), top = Math.max(1, ...vals);
  const sn = snippets(c);
  if (!sn[P.tab]) P.tab = Object.keys(sn)[0];
  const cur = sn[P.tab];
  let status = `<span class="pill s-active">正常</span>`;
  if (c.disabled) status = `<span class="pill s-disabled">已被管理员停用</span>`;
  else if (exp && new Date(c.expires_at) < new Date()) status = `<span class="pill s-invalid">已过期</span>`;
  const o = location.origin;
  return `<div class="portal">
  <div class="top"><div class="brand" style="padding:0"><div class="logo"><svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2"><circle cx="11" cy="11" r="6"/><path d="M16 16l5 5"/></svg></div><div>SearchHub<small>已登录：${esc(c.name)}</small></div></div>
    <div class="row"><button class="ghost sm" id="theme">主题</button><button class="ghost sm" id="out">退出登录</button></div></div>
  ${P.newKey ? `<div class="card" style="margin-bottom:16px"><div class="notice warn small">这是你的新 Key。请立刻复制：它不会再显示，旧 Key 也已经失效。</div>
    <div class="copybox" style="margin-top:10px"><code>${esc(P.newKey)}</code>${copyBtn(P.newKey)}</div></div>` : ""}
  <div class="grid g3" style="margin-bottom:16px">
    <div class="card"><h2>状态</h2>${status}<p class="small muted" style="margin-bottom:0">Key <code>${esc(c.token_hint)}</code>${exp ? `<br>有效期至 ${esc(exp)}` : ""}</p></div>
    <div class="card"><h2>今日</h2>${meter(m.today, c.daily_limit)}</div>
    <div class="card"><h2>本月</h2>${meter(m.month, c.monthly_limit)}</div>
  </div>
  <div class="grid g2" style="margin-bottom:16px">
    <div class="card"><h2>你的限额</h2>
      <table class="kv-table"><tbody>
        <tr><td class="muted small">速率限制</td><td>${c.rpm_limit ? "每分钟 " + fmtN(c.rpm_limit) + " 次请求" : "不限"}</td></tr>
        <tr><td class="muted small">每日配额</td><td>${c.daily_limit ? fmtN(c.daily_limit) + " 次请求" : "不限"}</td></tr>
        <tr><td class="muted small">每月配额</td><td>${c.monthly_limit ? fmtN(c.monthly_limit) + " 次请求" : "不限"}</td></tr>
        <tr><td class="muted small">可用能力</td><td>${[c.allow_mcp ? "MCP、搜索 API、Agent Skill" : "", c.allow_proxy ? "Provider 兼容 API" : ""].filter(Boolean).join("、")}</td></tr>
        <tr><td class="muted small">Provider</td><td>${m.providers.map((p) => TITLES[p] || p).join("、")}</td></tr>
      </tbody></table>
      <p class="small muted" style="margin-bottom:0">达到限额后，请求会返回 HTTP 429，并带上 <code>Retry-After</code> 响应头。</p></div>
    <div class="card"><h2>近 30 天</h2>
      <div class="bars">${vals.map((v, i) => `<i class="${v ? "" : "zero"}" style="height:${Math.max(2, (v / top) * 100)}%" title="${days[i]}：${v} 次请求"></i>`).join("")}</div>
      <div class="row small muted" style="justify-content:space-between;margin-top:4px"><span>${days[0]}</span><span>今天</span></div></div>
  </div>
  <div class="card" style="margin-bottom:16px"><h2>接入地址</h2>
    <table class="kv-table"><tbody>
      ${c.allow_mcp ? `<tr><td class="muted small">MCP</td><td><div class="copybox"><code>${esc(o)}/mcp</code>${copyBtn(o + "/mcp")}</div></td></tr>
        <tr><td class="muted small">搜索 API</td><td><div class="copybox"><code>${esc(o)}/v1/search</code>${copyBtn(o + "/v1/search")}</div></td><td class="small muted" style="padding-left:8px;white-space:nowrap">Key 放在 <code>Authorization: Bearer</code></td></tr>` : ""}
      ${c.allow_proxy ? m.providers.map((p) => `<tr><td class="muted small">${TITLES[p] || p}</td><td><div class="copybox"><code>${esc(o)}/${p}</code>${copyBtn(o + "/" + p)}</div></td><td class="small muted" style="padding-left:8px;white-space:nowrap">Key 放在 <code>${AUTH[p]}</code></td></tr>`).join("") : ""}
    </tbody></table>
    ${c.allow_proxy ? `<p class="small muted" style="margin-bottom:0">用法和官方 API 完全一致：路径、请求体、响应都一样。把你的 SearchHub Key 填在原本放 Provider Key 的位置即可。</p>` : ""}</div>
  <div class="card"><div class="row" style="justify-content:space-between;margin-bottom:10px;gap:8px"><h2 style="margin:0">接入配置</h2>
    <div class="seg">${Object.entries(sn).map(([k, v]) => `<button class="${P.tab === k ? "on" : ""}" data-tab="${k}">${v.label}</button>`).join("")}</div></div>
    <div class="copybox"><pre class="mono">${esc(cur.text)}</pre>${copyBtn(cur.text)}</div>
    <div class="row" style="justify-content:space-between;margin-top:16px"><span class="small muted">Key 泄露或误发了？可以自己签发一把新的。</span><button id="rotate">签发新 Key</button></div></div>
  </div>`;
}

function render() {
  $("#root").innerHTML = P.me ? renderMe() : renderLogin();
}

async function load() {
  try { P.me = await api("GET", "/api/portal/me"); }
  catch (e) { P.me = null; if (e.status !== 401) toast(e.message, "err"); }
  render();
}

document.addEventListener("submit", async (e) => {
  e.preventDefault();
  try { await api("POST", "/api/portal/login", { token: $("#k").value.trim() }); P.newKey = null; await load(); }
  catch (err) { toast(err.message, "err"); }
});

document.addEventListener("click", async (e) => {
  const t = e.target.closest("button");
  if (!t) return;
  try {
    if (t.dataset.copy != null) { await navigator.clipboard.writeText(t.dataset.copy); toast("已复制", "ok"); }
    else if (t.dataset.tab) { P.tab = t.dataset.tab; render(); }
    else if (t.id === "out") { await api("POST", "/api/portal/logout"); P.me = null; P.newKey = null; render(); }
    else if (t.id === "theme") { const th = document.documentElement.dataset.theme === "dark" ? "light" : "dark"; document.documentElement.dataset.theme = th; localStorage.setItem("theme", th); }
    else if (t.id === "rotate") {
      if (!confirm("签发新 Key？当前这把会立即失效，记得把用到它的地方都更新一遍。")) return;
      const r = await api("POST", "/api/portal/rotate");
      P.newKey = r.token; await load(); scrollTo(0, 0);
    }
  } catch (err) { toast(err.message, "err"); }
});

(function boot() {
  document.documentElement.dataset.theme = localStorage.getItem("theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  load();
})();
