/* A&A Client Book — Supabase edition */
const cfg = window.AA_CONFIG || {};
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ls = { get(k) { try { return localStorage.getItem(k) } catch (e) { return null } }, set(k, v) { try { localStorage.setItem(k, v) } catch (e) { } } };
const STAGES = ["New Lead", "Awaiting Response", "In Conversation", "Quoted", "Sourcing", "Bought", "No Response", "Backed Out"];
const CLOSED = ["Bought", "No Response", "Backed Out"];

if (!cfg.SUPABASE_URL || cfg.SUPABASE_URL.includes("YOUR-")) {
  document.body.innerHTML = '<p style="padding:24px;font:16px Inter,sans-serif">Setup not finished: add the Supabase URL and anon key to config.js.</p>';
  throw new Error("config");
}
const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });

let clients = [], tl = new Map(), shop = new Map(), shopList = [], hideClosed = false, onlyFollow = false, me = null, cur = "card";

function toast(t) { const e = $("#toast"); e.textContent = t; e.style.display = "block"; clearTimeout(toast.t); toast.t = setTimeout(() => e.style.display = "none", 3200) }

/* ---------- logos, theme ---------- */
const mq = matchMedia("(prefers-color-scheme: dark)");
function hdrLogo() { $("#hlogo").src = mq.matches ? "img/logo-cream.png" : "img/logo-green.png" }
hdrLogo(); mq.addEventListener("change", hdrLogo);
$("#clogo").src = "img/logo-cream.png"; $("#photo1").src = "img/me.jpg";
{ const h = $("#head2"); h.style.backgroundImage = 'url("img/me.jpg")'; h.style.backgroundPosition = "50% 20%"; h.querySelector("span").style.display = "none" }

/* ---------- card ---------- */
const VCARD = ["BEGIN:VCARD", "VERSION:3.0", "N:Beseiso;Alexander;;;", "FN:Alexander Beseiso", "ORG:A&A Time Trading", "TITLE:Co-Founder", "TEL;TYPE=CELL:+18018211225", "EMAIL;TYPE=WORK:alexander@aatimetrading.com", "item1.URL:https://aatimetrading.com", "item1.X-ABLabel:Website", "item2.URL:https://www.instagram.com/xander.beseiso", "item2.X-ABLabel:Instagram", "item3.URL:https://www.tiktok.com/@xander.beseiso", "item3.X-ABLabel:TikTok", "END:VCARD"].join("\r\n");
const VCF_URL = new URL("alexander-beseiso.vcf?v=5", location.href).href;
const QRS = { contact: [VCF_URL, "They scan, tap the link, then Create New Contact. Includes your photo."], offline: [VCARD, "Works with no signal. Fills in your contact instantly, without the photo."], quote: ["https://aatimetrading.com/?utm_source=business_card", "Opens aatimetrading.com to request a quote."], ig: ["https://www.instagram.com/xander.beseiso", "Opens @xander.beseiso on Instagram."], tt: ["https://www.tiktok.com/@xander.beseiso", "Opens @xander.beseiso on TikTok."] };
function drawQR(k) { const [d, h] = QRS[k]; $("#qrHint").textContent = h; const q = qrcode(0, "L"); q.addData(d); q.make(); $("#qr").innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }) }
$("#seg").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; $$("#seg button").forEach(x => x.classList.toggle("on", x === b)); drawQR(b.dataset.k) });
drawQR("contact");
const REVS = [["Great and easy experience! This is my first Rolex and couldn't be happier with the process and the watch.", "Sea-Dweller 126600 · Jul 2026"], ["Excellent communication, fast shipping and watch was exactly as described.", "Submariner Date 16610 · Sep 2026"], ["Good purchase. Extremely pleased with watch. Seller was accommodating!", "Submariner \"Bluesy\" 126613LB · Oct 2026"], ["Another good transaction. Easy negotiations and seamless delivery.", "GMT-Master II \"Pepsi\" 126710BLRO · Sep 2026"], ["Very fast and accurately represented in listing. Thank you.", "GMT-Master II \"Batman\" 116710BLNR · Feb 2026"], ["Great transaction, 1st of 3! Thanks to the seller for getting this done.", "Datejust 41 126334 · Sep 2026"], ["Smooth transaction. Watch is as advertised.", "GMT-Master II 116713 · Aug 2025"], ["Watch was better than described.", "Air-King 126900 · Aug 2024"]];
$("#cardRev").innerHTML = [["Easy process. Wears his Wimbledon every day.", "Hunter · Trustpilot · Nov 2026"], ...REVS.slice(0, 5)].map(([t, c]) => `<blockquote><span class="stars">★★★★★</span>${esc(t)}<cite>${esc(c.includes("Trustpilot") ? c : c + " · Grailzee buyer")}</cite></blockquote>`).join("");
$("#rev").innerHTML = REVS.map(([t, c]) => `<blockquote>“${esc(t)}”<cite>${esc(c)} · Verified Grailzee buyer</cite></blockquote>`).join("");

/* ---------- helpers ---------- */
const num = v => { const m = String(v ?? "").replace(/,/g, "").match(/\d+(\.\d+)?/); return m ? parseFloat(m[0]) : 0 };
const money = n => n ? "$" + Math.round(n).toLocaleString("en-US") : "—";
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10) };
const dval = s => { if (!s) return null; const t = Date.parse(s.length === 10 ? s + "T12:00:00" : s); return isNaN(t) ? null : t };
const name = c => (`${c.first_name || ""} ${c.last_name || ""}`).trim() || c.email || "Unnamed";
const tlOf = c => tl.get(c.id) || [];
function lastTouch(c) { const ts = [dval(c.last_emailed), dval(c.last_reply), ...tlOf(c).map(x => dval(x.happened_on))]; const m = String(c.notes || "").match(/Submitted ([A-Z][a-z]{2} \d{1,2}, \d{4})/); if (m) ts.push(dval(m[1])); const f = ts.filter(Boolean); return f.length ? Math.max(...f) : dval(c.created_at) }
const needsFollow = c => !CLOSED.includes(c.status) && (Date.now() - (lastTouch(c) || 0)) > 7 * 864e5;
function value(c) { const v = num(c.deal_value); if (v) return { v, est: false }; const b = num(c.budget); return { v: b, est: !!b } }
function ago(t) { if (!t) return "No contact logged"; const d = Math.floor((Date.now() - t) / 864e5); return d <= 0 ? "Today" : d === 1 ? "Yesterday" : d + " days ago" }
const shopFor = c => { const e = String(c.email || "").toLowerCase().trim(); return e ? shop.get(e) : null };
function mailChip(c) { const s = shopFor(c); if (!s) return shopList.length && c.email ? '<span class="chip">Not in Shopify</span>' : ""; return s.marketing_state === "SUBSCRIBED" ? '<span class="chip mail">On email list</span>' : '<span class="chip">Not subscribed</span>' }
function banner(t, bad) { $("#connMsg").innerHTML = t ? `<div class="banner ${bad ? "bad" : ""}">${esc(t)}</div>` : "" }

/* ---------- auth ---------- */
async function startAuth() {
  const { data } = await sb.auth.getSession();
  if (data.session) return enter(data.session);
  $("#login").hidden = false;
}
let creating = false;
$("#lnew").onclick = () => { creating = !creating; $("#lgo").textContent = creating ? "Create password" : "Sign in"; $("#lnew").textContent = creating ? "Already set up? Sign in" : "First time? Create your password"; $("#lmsg").textContent = "" };
$("#loginForm").addEventListener("submit", async e => {
  e.preventDefault(); const email = $("#le").value.trim(), password = $("#lp").value; const b = $("#lgo"); b.disabled = true; $("#lmsg").textContent = creating ? "Creating your login…" : "Signing in…";
  const r = creating ? await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } }) : await sb.auth.signInWithPassword({ email, password });
  b.disabled = false;
  if (r.error) { $("#lmsg").textContent = r.error.message; return }
  if (!r.data.session) { $("#lmsg").textContent = "Check your email to confirm, then come back and sign in."; return }
  enter(r.data.session);
});
$("#outBtn").onclick = async () => { await sb.auth.signOut(); location.reload() };
async function enter(session) {
  me = session.user; $("#login").hidden = true; $("#app").hidden = false;
  const { data: mem } = await sb.from("members").select("display_name").ilike("email", me.email).maybeSingle();
  if (!mem) { $("#app").hidden = true; $("#login").hidden = false; $("#lmsg").textContent = "This email isn't on the A&A team list."; await sb.auth.signOut(); return }
  me.display = mem.display_name; $("#m7").value = me.display;
  loadCache(); await loadAll(); subscribe();
}

/* ---------- data ---------- */
function loadCache() { try { const c = JSON.parse(ls.get("aa_cache") || "null"); if (c) { clients = c.clients; tl = new Map(c.tl); shopList = c.shop; shop = new Map(shopList.filter(s => s.email).map(s => [s.email.toLowerCase(), s])); renderAll() } } catch (e) { } }
function saveCache() { ls.set("aa_cache", JSON.stringify({ clients, tl: [...tl], shop: shopList })) }
async function loadAll() {
  const [c, t, s] = await Promise.all([
    sb.from("clients").select("*").order("created_at", { ascending: false }),
    sb.from("timeline").select("*").order("happened_on", { ascending: true }),
    sb.from("shopify_customers").select("*"),
  ]);
  if (c.error) { banner(navigator.onLine ? "Couldn't load clients: " + c.error.message : "You're offline. Showing your last saved copy.", true); return }
  clients = c.data; tl = new Map(); (t.data || []).forEach(x => { if (!tl.has(x.client_id)) tl.set(x.client_id, []); tl.get(x.client_id).push(x) });
  shopList = s.data || []; shop = new Map(shopList.filter(x => x.email).map(x => [x.email.toLowerCase(), x]));
  banner(""); saveCache(); renderAll(); if (openId) refreshOpen(); loadSourcing();
}
let reloadT;
function subscribe() { sb.channel("book").on("postgres_changes", { event: "*", schema: "public", table: "clients" }, () => { clearTimeout(reloadT); reloadT = setTimeout(loadAll, 400) }).on("postgres_changes", { event: "*", schema: "public", table: "sourcing" }, () => loadSourcing()).on("postgres_changes", { event: "*", schema: "public", table: "timeline" }, () => { clearTimeout(reloadT); reloadT = setTimeout(loadAll, 400) }).subscribe() }
addEventListener("online", loadAll);
document.addEventListener("visibilitychange", () => { if (!document.hidden && me) loadAll() });

/* ---------- render ---------- */
function renderAll() { renderBoard(); renderList(); if (typeof renderSource === "function") renderSource(); renderEmail(); renderProfile(); $("#fcount").textContent = clients.filter(needsFollow).length }
function filtered() { const o = $("#ownF").value; return clients.filter(c => (!o || c.owner === o) && (!onlyFollow || needsFollow(c))) }
function card(c) { const v = value(c), f = needsFollow(c); return `<div class="cc" draggable="true" data-id="${c.id}"><div class="n">${esc(name(c))}</div><div class="w">${esc(c.watch_requested || "No watch named")}</div><div class="m"><button class="chip st" data-move="${c.id}">${esc(c.status)} ▾</button>${v.v ? `<span class="chip s">${money(v.v)}${v.est ? " est" : ""}</span>` : ""}${f ? '<span class="chip f">Follow up</span>' : ""}<span class="chip">${esc(c.owner)}</span>${mailChip(c)}</div></div>` }
function renderBoard() {
  const list = filtered(); let tot = 0;
  $("#board").innerHTML = STAGES.filter(s => !(hideClosed && CLOSED.includes(s))).map(s => { const rs = list.filter(c => c.status === s); const sum = rs.reduce((a, c) => a + value(c).v, 0); if (!CLOSED.includes(s)) tot += sum; return `<div class="col" data-s="${esc(s)}"><div class="colh"><b>${esc(s)} · ${rs.length}</b><span class="s">${sum ? money(sum) : ""}</span></div>${rs.length ? rs.map(card).join("") : '<div class="empty small">Nobody here</div>'}</div>` }).join("");
  $("#pipeTot").innerHTML = clients.length ? `Open pipeline <b class="s">${money(tot)}</b> (deal value, or budget when there's no deal value)` : "";
}
function renderList() {
  const q = $("#q").value.toLowerCase().trim(), s = $("#stF").value;
  const list = filtered().filter(c => (!s || c.status === s) && (!q || Object.values(c).join(" ").toLowerCase().includes(q))).sort((a, b) => (lastTouch(b) || 0) - (lastTouch(a) || 0));
  $("#tbl tbody").innerHTML = list.length ? list.map(c => { const v = value(c); return `<tr class="click" data-id="${c.id}"><td><b>${esc(name(c))}</b>${needsFollow(c) ? ' <span class="chip f">Follow up</span>' : ""}</td><td>${esc(c.status)}</td><td>${esc(c.watch_requested || "—")}</td><td class="num s">${v.v ? money(v.v) + (v.est ? " est" : "") : "—"}</td><td>${ago(lastTouch(c))}</td><td>${mailChip(c) || '<span class="muted">—</span>'}</td></tr>` }).join("") : `<tr><td colspan="6" class="empty">${clients.length ? "No clients match." : "No clients yet."}</td></tr>`;
}
function renderEmail() {
  const k = $("#ekv"), tb = $("#etbl tbody");
  if (!shopList.length) { k.innerHTML = ""; tb.innerHTML = '<tr><td colspan="6" class="empty">No Shopify data yet. Tap Sync Shopify.</td></tr>'; return }
  const subs = shopList.filter(s => s.marketing_state === "SUBSCRIBED"), emails = new Set(clients.map(c => String(c.email).toLowerCase()).filter(Boolean));
  const notOn = clients.filter(c => c.email && !(shopFor(c) && shopFor(c).marketing_state === "SUBSCRIBED")).length;
  const last = shopList.reduce((a, s) => s.synced_at > a ? s.synced_at : a, "");
  k.innerHTML = `<div><b>${subs.length}</b><span>subscribed in Shopify</span></div><div><b>${shopList.length}</b><span>Shopify customers</span></div><div><b>${notOn}</b><span>clients with an email who aren't subscribed</span></div><div><b>${last ? ago(Date.parse(last)) : "—"}</b><span>last synced</span></div>`;
  const q = $("#eq").value.toLowerCase().trim(); const list = shopList.filter(s => !q || (s.name + " " + s.email + " " + (s.tags || []).join(" ")).toLowerCase().includes(q)).sort((a, b) => (b.marketing_state === "SUBSCRIBED") - (a.marketing_state === "SUBSCRIBED"));
  tb.innerHTML = list.map(s => `<tr><td>${esc(s.name)}</td><td class="s">${esc(s.email)}</td><td>${s.marketing_state === "SUBSCRIBED" ? '<span class="chip mail">Subscribed</span>' : esc((s.marketing_state || "—").replace(/_/g, " ").toLowerCase())}</td><td class="num">${s.orders}</td><td class="num s">${money(+s.spent)}</td><td>${emails.has(String(s.email).toLowerCase()) ? "Yes" : '<span class="muted">No</span>'}</td></tr>`).join("") || '<tr><td colspan="6" class="empty">No customers match.</td></tr>';
}
const MODELS = [["Submariner", /submariner|\bsub\b|12406|12661|11661|1661|bluesy|starbucks/], ["Datejust", /datejust|date just|wimbledon|12633|12630|116334|16334/], ["Oyster Perpetual", /oyster perpetual|\bop\b|124300|124270|1601/], ["Daytona", /daytona|11650|12650/], ["GMT-Master II", /gmt|bruce wayne|12671|11671|batman|pepsi/], ["Yacht-Master", /yacht/], ["Sky-Dweller", /sky ?dweller/], ["Sea-Dweller", /sea[- ]?dweller|126600/], ["Explorer", /explorer|22657|16570/], ["Air-King", /air ?king|126900/], ["Omega", /omega|speedmaster|seamaster/], ["Cartier", /cartier|santos|tank/], ["Patek Philippe", /patek/]];
function renderProfile() {
  const bought = clients.filter(c => c.status === "Bought"); const rev = bought.reduce((a, c) => a + value(c).v, 0); const est = bought.some(c => value(c).est);
  $("#stats").innerHTML = `<div class="stat"><b>${121 + bought.length}</b><span>watches sold · 121 on Grailzee + ${bought.length} through your client book</span></div><div class="stat"><b class="s">${money(rev)}</b><span>client-book revenue${est ? " (some estimated from budget)" : ""}</span></div><div class="stat"><b>${clients.length}</b><span>clients in your book</span></div>`;
  const cnt = MODELS.map(([n, re]) => [n, clients.filter(c => re.test(String(c.watch_requested).toLowerCase())).length]).filter(x => x[1]).sort((a, b) => b[1] - a[1]).slice(0, 8); const mx = cnt.length ? cnt[0][1] : 1;
  $("#bars").innerHTML = cnt.length ? cnt.map(([n, c]) => `<div class="bar"><span>${esc(n)}</span><i style="width:${Math.max(4, c / mx * 100)}%"></i><em>${c}</em></div>`).join("") : '<p class="empty">No requests yet.</p>';
}

/* ---------- client sheet ---------- */
let openId = null, draft = null, dirty = false;
const F = (k, l, type = "text", opts) => ({ k, l, type, opts });
const GROUPS = [["Contact", [F("first_name", "First name"), F("last_name", "Last name"), F("phone", "Phone", "tel"), F("email", "Email", "email"), F("location", "Location"), F("instagram", "Instagram"), F("tiktok", "TikTok"), F("linkedin", "LinkedIn")]],
["Deal", [F("status", "Stage", "select", STAGES), F("owner", "Owner", "select", ["Alexander", "Arturo"]), F("watch_requested", "Watch requested", "area"), F("deal_value", "Deal value ($)", "number"), F("budget", "Budget"), F("set_includes", "Set includes"), F("source", "Source"), F("last_emailed", "Last emailed", "date"), F("last_reply", "Last reply", "date"), F("previous_purchases", "Previous purchases")]],
["Preferences", [F("pref_brands", "Brands"), F("pref_models", "Models / references"), F("dial_color", "Dial color"), F("case_size", "Case size"), F("wrist_size", "Wrist size"), F("new_or_vintage", "New or vintage", "select", ["", "New", "Vintage", "Either"]), F("birthday", "Birthday"), F("anniversary", "Anniversary")]],
["About them", [F("notes", "Client notes", "area")]]];
const SENS = ["phone", "email", "deal_value", "budget"];
function field(f, c) {
  const v = c[f.k] ?? "", id = "f_" + f.k, s = SENS.includes(f.k) ? " s" : "";
  if (f.type === "select") { const o = f.opts.includes(v) ? f.opts : [v, ...f.opts]; return `<div><label for="${id}">${f.l}</label><select id="${id}" data-k="${f.k}">${o.map(x => `<option ${x === v ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></div>` }
  if (f.type === "area") return `<div style="grid-column:1/-1"><label for="${id}">${f.l}</label><textarea id="${id}" data-k="${f.k}" class="${s}">${esc(v)}</textarea></div>`;
  return `<div><label for="${id}">${f.l}</label><input id="${id}" data-k="${f.k}" type="${f.type}" value="${esc(v)}" class="${s}"></div>`;
}
const digits = p => String(p || "").replace(/[^\d+]/g, "");
function openClient(c) {
  openId = c.id; draft = { ...c }; dirty = false; const s = shopFor(c), items = tlOf(c).slice().reverse();
  $("#sheetBd").innerHTML = `<div class="row"><button class="btn ghost" id="closeS">Close</button><span style="flex:1"></span><button class="btn" id="saveS">Save</button></div>
  <h1 style="margin:14px 0 2px">${esc(name(c))}</h1><p class="muted" style="margin:0">${esc(c.status)} · ${ago(lastTouch(c))}${needsFollow(c) ? ' · <span class="chip f">Follow up</span>' : ""}</p>
  <div class="row" style="margin-top:10px">${c.phone ? `<a class="btn ghost" href="sms:${esc(digits(c.phone))}">Text</a><a class="btn ghost" href="tel:${esc(digits(c.phone))}">Call</a>` : ""}${c.email ? `<a class="btn ghost" href="mailto:${esc(c.email)}">Email</a>` : ""}</div>
  <div class="sec"><h3>Shopify</h3>${s ? `<div class="kv"><div><b>${s.marketing_state === "SUBSCRIBED" ? "Yes" : "No"}</b><span>on email list</span></div><div><b>${s.orders}</b><span>orders</span></div><div><b class="s">${money(+s.spent)}</b><span>total spent</span></div></div>${(s.tags || []).length ? `<p class="small" style="margin:8px 0 0">${s.tags.map(t => `<span class="chip">${esc(t)}</span>`).join(" ")}</p>` : ""}` : `<p class="muted small">${c.email ? (shopList.length ? "No Shopify customer with this email." : "Sync Shopify from the Email list tab.") : "Add an email to match them in Shopify."}</p>`}</div>
  <div class="sec"><h3>Timeline</h3><div class="grid2"><div><label for="tlT">Type</label><select id="tlT"><option>Call</option><option>Text</option><option>Email</option><option>Met in person</option><option>Quote sent</option><option>Note</option></select></div><div><label for="tlD">Date</label><input id="tlD" type="date" value="${today()}"></div></div><label for="tlX">What happened</label><textarea id="tlX" style="min-height:60px"></textarea><div class="row" style="margin-top:8px"><button class="btn ghost" id="tlAdd">Add to timeline</button></div>
  <ul class="tl" id="tlList">${items.map(x => `<li><div class="d">${esc(x.happened_on)} · ${esc(x.kind)}${x.created_by ? " · " + esc(String(x.created_by).split("@")[0]) : ""}</div>${esc(x.body)}</li>`).join("") || '<li class="muted">No entries yet.</li>'}</ul></div>
  ${GROUPS.map(([g, fs]) => `<div class="sec"><h3>${g}</h3><div class="grid2">${fs.map(f => field(f, c)).join("")}</div></div>`).join("")}
  <div class="sec"><button class="btn ghost" id="delC" style="color:var(--bad)">Delete client</button></div>
  <p class="small muted" id="saveMsg" style="margin-top:14px"></p>`;
  $("#sheet").classList.add("on");
  $("#sheetBd").oninput = e => { const k = e.target.dataset.k; if (k) { draft[k] = e.target.value; dirty = true } };
  $("#sheetBd").onclick = null;
  $("#closeS").onclick = closeSheet; $("#saveS").onclick = saveClient;
  $("#tlAdd").onclick = async () => { const t = $("#tlX").value.trim(); if (!t) return; const b = $("#tlAdd"); b.disabled = true; const { error } = await sb.from("timeline").insert({ client_id: c.id, happened_on: $("#tlD").value || today(), kind: $("#tlT").value, body: t }); b.disabled = false; if (error) { toast("Couldn't add: " + error.message); return } $("#tlX").value = ""; toast("Added to timeline"); await loadAll() };
  $("#delC").onclick = () => { const b = $("#delC"); if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = "Tap again to delete permanently"; return } sb.from("clients").delete().eq("id", c.id).then(({ error }) => { if (error) toast(error.message); else { $("#sheet").classList.remove("on"); openId = null; toast("Client deleted"); loadAll() } }) };
}
function refreshOpen() { const c = clients.find(x => x.id === openId); if (c && !dirty && $("#sheet").classList.contains("on") && $("#sheetBd #saveS")) openClient(c) }
function closeSheet() { if (dirty && !$("#sheet").dataset.warned) { $("#sheet").dataset.warned = 1; $("#saveMsg").textContent = "You have unsaved changes. Tap Close again to discard them."; return } delete $("#sheet").dataset.warned; $("#sheet").classList.remove("on"); openId = null; dirty = false }
async function saveClient() {
  const b = $("#saveS"); b.disabled = true; $("#saveMsg").textContent = "Saving…";
  const patch = {}; GROUPS.forEach(([, fs]) => fs.forEach(f => { let v = draft[f.k]; if (f.type === "date" || f.k === "deal_value") v = v === "" || v == null ? null : v; patch[f.k] = v ?? "" }));
  const before = clients.find(x => x.id === openId);
  const { error } = await sb.from("clients").update(patch).eq("id", openId);
  b.disabled = false;
  if (error) { $("#saveMsg").textContent = "Couldn't save: " + error.message; return }
  if (before && before.status !== patch.status) await sb.from("timeline").insert({ client_id: openId, kind: "Stage", body: "Moved to " + patch.status });
  dirty = false; $("#saveMsg").textContent = "Saved."; toast("Saved"); loadAll();
}
async function moveStage(id, stage) {
  const c = clients.find(x => x.id === id); if (!c || c.status === stage) return; const prev = c.status; c.status = stage; renderAll();
  const { error } = await sb.from("clients").update({ status: stage }).eq("id", id);
  if (error) { c.status = prev; renderAll(); toast("Couldn't move: " + error.message); return }
  await sb.from("timeline").insert({ client_id: id, kind: "Stage", body: "Moved to " + stage }); toast(`${name(c)} → ${stage}`);
}
function stagePicker(id) {
  const c = clients.find(x => x.id === id);
  $("#sheetBd").innerHTML = `<h2>Move ${esc(name(c))}</h2><div style="display:grid;gap:8px;margin-top:14px">${STAGES.map(s => `<button class="btn ${s === c.status ? "" : "ghost"}" data-to="${esc(s)}">${esc(s)}</button>`).join("")}<button class="btn ghost" id="closeS">Cancel</button></div>`;
  $("#sheet").classList.add("on"); $("#sheetBd").oninput = null;
  $("#sheetBd").onclick = e => { if (e.target.id === "closeS") { $("#sheet").classList.remove("on"); return } const b = e.target.closest("[data-to]"); if (b) { $("#sheet").classList.remove("on"); moveStage(id, b.dataset.to) } };
}

/* ---------- events ---------- */
const byId = id => clients.find(x => x.id === id);
$("#board").addEventListener("click", e => { const m = e.target.closest("[data-move]"); if (m) { e.stopPropagation(); stagePicker(m.dataset.move); return } const c = e.target.closest(".cc"); if (c) openClient(byId(c.dataset.id)) });
$("#board").addEventListener("dragstart", e => { const c = e.target.closest(".cc"); if (c) e.dataTransfer.setData("text/plain", c.dataset.id) });
$("#board").addEventListener("dragover", e => { const col = e.target.closest(".col"); if (col) { e.preventDefault(); $$(".col.drop").forEach(x => x !== col && x.classList.remove("drop")); col.classList.add("drop") } });
$("#board").addEventListener("drop", e => { const col = e.target.closest(".col"); $$(".col.drop").forEach(x => x.classList.remove("drop")); if (!col) return; e.preventDefault(); moveStage(e.dataTransfer.getData("text/plain"), col.dataset.s) });
$("#tbl").addEventListener("click", e => { const t = e.target.closest("tr[data-id]"); if (t) openClient(byId(t.dataset.id)) });
$("#stF").innerHTML = '<option value="">All stages</option>' + STAGES.map(s => `<option>${s}</option>`).join("");
["#q", "#stF"].forEach(s => $(s).addEventListener("input", renderList)); $("#eq").addEventListener("input", renderEmail);
$("#ownF").addEventListener("change", renderAll);
$("#hideClosed").onclick = e => { hideClosed = !hideClosed; e.currentTarget.classList.toggle("on", hideClosed); renderBoard() };
$("#followBtn").onclick = e => { onlyFollow = !onlyFollow; e.currentTarget.classList.toggle("on", onlyFollow); renderAll(); if (onlyFollow && !["pipeline", "clients"].includes(cur)) location.hash = "clients" };
function setPriv(on) { document.body.classList.toggle("priv", on); $("#privBtn").classList.toggle("on", on); $("#privBtn").setAttribute("aria-pressed", on); ls.set("aa_priv", on ? "1" : "") }
setPriv(ls.get("aa_priv") === "1"); $("#privBtn").onclick = () => setPriv(!document.body.classList.contains("priv"));
$("#sheetBg").onclick = () => { if ($("#sheetBd #saveS")) closeSheet(); else $("#sheet").classList.remove("on") };
document.addEventListener("click", e => { const b = e.target.closest("[data-copy]"); if (b) navigator.clipboard.writeText(b.dataset.copy).then(() => toast("Link copied"), () => toast(b.dataset.copy)) });
$("#addBtn").onclick = () => { location.hash = "card"; setTimeout(() => $("#m1").focus(), 50) };
$("#metForm").addEventListener("submit", async e => {
  e.preventDefault(); const g = i => $("#m" + i).value.trim(); if (!g(1)) { $("#metMsg").textContent = "Add at least a first name."; return }
  const b = $("#metGo"); b.disabled = true; $("#metMsg").textContent = "Adding…";
  const { data, error } = await sb.from("clients").insert({ first_name: g(1), last_name: g(2), phone: g(3), email: g(4), watch_requested: g(5), budget: g(6), owner: g(7), status: "New Lead", source: "Business card", notes: g(8) }).select("id").single();
  if (!error) await sb.from("timeline").insert({ client_id: data.id, kind: "Met in person", body: g(8) || "Scanned business card" });
  b.disabled = false;
  if (error) { $("#metMsg").textContent = "Couldn't add: " + error.message; return }
  $("#metForm").reset(); $("#m7").value = me.display; $("#metMsg").textContent = `${g(1) || "They"} added as a New Lead.`; toast("Added to your client book"); loadAll();
});
$("#syncShop").onclick = async () => {
  const b = $("#syncShop"); b.disabled = true; $("#syncMsg").textContent = "Syncing…";
  const { data, error } = await sb.functions.invoke("shopify-sync");
  b.disabled = false;
  if (error || data?.error) { const code = data?.error || error.message; $("#syncMsg").textContent = code === "shopify_not_configured" ? "Shopify keys not added yet." : "Sync failed: " + code; return }
  $("#syncMsg").textContent = `Synced ${data.synced} customers.`; loadAll();
};
$("#exportBtn").onclick = () => {
  const cols = ["first_name", "last_name", "status", "owner", "phone", "email", "location", "watch_requested", "budget", "deal_value", "set_includes", "source", "instagram", "tiktok", "linkedin", "previous_purchases", "notes", "pref_brands", "pref_models", "dial_color", "case_size", "wrist_size", "new_or_vintage", "birthday", "anniversary", "last_emailed", "last_reply", "created_at"];
  const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv = [cols.join(","), ...clients.map(c => cols.map(k => q(c[k])).join(","))].join("\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = `aa-clients-${today()}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};

/* ---------- routing, stacked tables, offline ---------- */
function route() { const v = (location.hash || "#card").slice(1); cur = ["card", "pipeline", "source", "clients", "email", "profile"].includes(v) ? v : "card"; $$(".view").forEach(x => x.classList.toggle("on", x.id === "v-" + cur)); $$("#tabs a").forEach(a => a.classList.toggle("on", a.dataset.v === cur)); scrollTo(0, 0) }
addEventListener("hashchange", route); route();
new MutationObserver(() => { for (const c of document.querySelectorAll(".stack td:not([data-l])")) { let i = 0, p = c; while (p = p.previousElementSibling) i += p.colSpan; c.dataset.l = c.closest("table").rows[0].cells[i]?.textContent || "" } }).observe(document.body, { childList: true, subtree: true });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").then(r => r.update()).catch(() => { });
sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT") { $("#app").hidden = true; $("#login").hidden = false } });

/* ---------- source board ---------- */
let sourcing = new Map(), photoUrls = new Map();
const STEPS = [["found", "Watch located"], ["photos", "Photos & video sent to client"], ["price", "Price agreed with supplier"], ["paid", "Client payment cleared"], ["bought", "Purchased from supplier"], ["auth", "Authenticated"], ["shipped", "Shipped to client"], ["delivered", "Delivered"]];
const refOf = t => (String(t || "").match(/\b(?:m)?\d{5,6}[A-Z]{0,6}(?:-\d{4})?\b/i) || [""])[0].toUpperCase();
function looks(t) {
  t = String(t || "").toLowerCase();
  const pick = (pairs, d) => { for (const [re, v] of pairs) if (re.test(t)) return v; return d };
  const named = (t.match(/\b(black|white|blue|green|chocolate|brown|silver|grey|gray|slate|champagne|turquoise|mint green|meteorite|mother.of.pearl)\s+(?:sunburst\s+)?dial/) || [])[1];
  if (named) t = named + " dial " + t.replace(/green crystal/g, "");
  const dial = pick([[/chocolate|brown|root ?beer/, "#4A2E1F"], [/turquoise|tiffany/, "#3FBFB4"], [/green|hulk|kermit|starbucks/, "#1F5A3A"], [/blue|bluesy|smurf/, "#1D3F8F"], [/mother.of.pearl|mop/, "#EDE8E2"], [/white|polar|panda/, "#F2F0EA"], [/silver|grey|gray|slate|wimbledon/, "#B9BEC2"], [/champagne|gold dial|gold face/, "#D9C08A"], [/meteorite/, "#8E8E8E"]], "#141414");
  const bezel = pick([[/pepsi|blro/, ["#B3242B", "#1D3F8F"]], [/batman|blnr/, ["#1D3F8F", "#141414"]], [/sprite|vtnr/, ["#2E7D3A", "#141414"]], [/bruce wayne|grnr/, ["#3A3A3A", "#141414"]], [/root ?beer|chnr/, ["#4A2E1F", "#141414"]], [/starbucks|\blv\b|kermit|126610lv/, ["#1F6B3A", "#1F6B3A"]], [/hulk|\blb\b|bluesy|126613|116613|126619|116619|116610lv|smurf/, null], [/datejust|day.date|wimbledon|fluted|president/, ["#D9C08A", "#D9C08A"]], [/explorer ii|226570|polar/, ["#C9CDD1", "#C9CDD1"]], [/explorer|oyster perpetual|\bop\b|124300|124270|air.?king|1601|milgauss|116400|16570|226570/, ["#C9CDD1", "#C9CDD1"]], [/daytona|panda/, ["#141414", "#141414"]]], ["#141414", "#141414"]);
  const b = bezel || (/hulk/.test(t) ? ["#1F6B3A", "#1F6B3A"] : ["#1D3F8F", "#1D3F8F"]);
  const ref = (t.match(/\b(\d{5,6})/) || [])[1] || "";
  const gold = (/two.?tone|rolesor|yellow gold|gold\b|18k|tt\b/.test(t) && !/white gold/.test(t)) || /^(1283|2283|1268|2283|1166|1265|1286|2265)/.test(ref) || /^126613|^116613|^1266[0-9]3$|^1263[0-9]3$/.test(ref);
  const fluted = /datejust|day.date|wimbledon|fluted|president/.test(t) || /^(1282|1283|2282|2283|2283|1263[0-9]4|1263[0-9]3|1262[0-9]4|116234|116233|1270)/.test(ref);
  const chrono = /daytona|chrono|speedmaster/.test(t);
  return { dial, b: fluted && !bezel ? ["#D9C08A", "#D9C08A"] : (fluted ? ["#D9C08A","#D9C08A"] : b), gold, chrono, fluted };
}
function watchSVG(t) {
  const L = looks(t), steel = "#D5D8DB", gold = "#C9A452", metal = L.gold ? gold : steel;
  const light = ["#F2F0EA", "#EDE8E2", "#B9BEC2", "#D9C08A", "#3FBFB4"].includes(L.dial), mark = light ? "#1A1A1A" : "#F4F1E8";
  let ticks = ""; for (let i = 0; i < 12; i++) { const a = i * 30 * Math.PI / 180, r1 = i % 3 ? 52 : 50, r2 = 60, x1 = 100 + r1 * Math.sin(a), y1 = 100 - r1 * Math.cos(a), x2 = 100 + r2 * Math.sin(a), y2 = 100 - r2 * Math.cos(a); ticks += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${i % 3 ? mark : (L.gold ? gold : "#E8E8E8")}" stroke-width="${i % 3 ? 3 : 5}" stroke-linecap="round"/>` }
  const bez = L.fluted ? `<circle cx="100" cy="100" r="80" fill="${L.b[0]}"/>${Array.from({ length: 48 }, (_, i) => { const a = i * 7.5 * Math.PI / 180; return `<line x1="${(100 + 70 * Math.sin(a)).toFixed(1)}" y1="${(100 - 70 * Math.cos(a)).toFixed(1)}" x2="${(100 + 80 * Math.sin(a)).toFixed(1)}" y2="${(100 - 80 * Math.cos(a)).toFixed(1)}" stroke="rgba(0,0,0,.18)" stroke-width="1.4"/>` }).join("")}`
    : `<path d="M100 20a80 80 0 0 1 0 160" fill="${L.b[1]}"/><path d="M100 180a80 80 0 0 1 0-160" fill="${L.b[0]}"/><circle cx="100" cy="27" r="3" fill="${metal}"/>`;
  const subs = L.chrono ? [[-28, 8], [28, 8], [0, 30]].map(([x, y]) => `<circle cx="${100 + x}" cy="${100 + y}" r="11" fill="none" stroke="${mark}" stroke-width="1.4" opacity=".7"/>`).join("") : "";
  return `<svg viewBox="0 0 200 300" aria-hidden="true"><rect x="62" y="0" width="76" height="70" rx="10" fill="${metal}"/><rect x="62" y="230" width="76" height="70" rx="10" fill="${metal}"/><rect x="62" y="0" width="76" height="300" fill="none"/><g transform="translate(0,50)"><circle cx="100" cy="100" r="90" fill="${metal}"/><rect x="186" y="92" width="10" height="16" rx="3" fill="${metal}"/>${bez}<circle cx="100" cy="100" r="64" fill="${L.dial}"/>${ticks}${subs}<line x1="100" y1="100" x2="100" y2="62" stroke="${mark}" stroke-width="5" stroke-linecap="round"/><line x1="100" y1="100" x2="132" y2="118" stroke="${mark}" stroke-width="4" stroke-linecap="round"/><line x1="100" y1="112" x2="100" y2="46" stroke="#C8102E" stroke-width="1.6"/><circle cx="100" cy="100" r="4" fill="${mark}"/><circle cx="100" cy="100" r="80" fill="url(#g)" opacity=".18"/></g><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient></defs></svg>`;
}
async function loadSourcing() {
  const { data, error } = await sb.from("sourcing").select("*");
  if (error) return;
  sourcing = new Map(data.map(r => [r.client_id, r]));
  const need = data.filter(r => r.photo_path && !photoUrls.has(r.photo_path)).map(r => r.photo_path);
  if (need.length) { const { data: urls } = await sb.storage.from("watch-photos").createSignedUrls(need, 3600); (urls || []).forEach(u => u.signedUrl && photoUrls.set(u.path, u.signedUrl)) }
  renderSource();
}
function sourceRows() { const o = $("#sOwn").value, q = $("#sq").value.toLowerCase().trim(); return clients.filter(c => c.status === "Sourcing" && (!o || c.owner === o) && (!q || [name(c), c.watch_requested, c.pref_models].join(" ").toLowerCase().includes(q))) }
function renderSource() {
  if (!$("#sgrid")) return;
  const rows = sourceRows(); const tot = rows.reduce((a, c) => a + value(c).v, 0);
  $("#sTot").innerHTML = rows.length ? `${rows.length} to source · <b class="s">${money(tot)}</b>` : "";
  $("#sgrid").innerHTML = rows.length ? rows.map(c => {
    const s = sourcing.get(c.id) || { steps: {} }, done = STEPS.filter(([k]) => s.steps[k]).length, ref = refOf(c.watch_requested || c.pref_models), started = s.started_at ? Date.parse(s.started_at) : null, v = value(c);
    const img = s.photo_path && photoUrls.get(s.photo_path) ? `<img src="${esc(photoUrls.get(s.photo_path))}" alt="">` : watchSVG([c.watch_requested, c.pref_models, c.dial_color].join(" "));
    return `<div class="sc" data-sid="${c.id}"><div class="sc-img">${img}${ref ? `<span class="tag">${esc(ref)}</span>` : ""}</div><div class="sc-b"><div class="who">${esc(name(c))}</div><div class="what">${esc(c.watch_requested || "Watch not specified")}</div><div class="m row" style="gap:6px">${v.v ? `<span class="chip s">${money(v.v)}${v.est ? " est" : ""}</span>` : ""}${c.set_includes ? `<span class="chip">${esc(c.set_includes)}</span>` : ""}<span class="chip">${esc(c.owner)}</span><span class="chip">${started ? "Sourcing " + ago(started).toLowerCase() : "Sourcing"}</span></div><div class="prog" title="${done} of ${STEPS.length} steps"><i style="width:${done / STEPS.length * 100}%"></i></div><div class="small muted">${done ? `Next: ${esc((STEPS.find(([k]) => !s.steps[k]) || ["", "All done"])[1])}` : "Next: Watch located"}</div></div></div>`;
  }).join("") : '<div class="empty">Nobody is in Sourcing right now. Move a client to Sourcing and they appear here.</div>';
}
function openSource(c) {
  const s = sourcing.get(c.id) || { client_id: c.id, steps: {} }, draftS = { steps: { ...s.steps }, supplier: s.supplier || "", buy_price: s.buy_price ?? "", notes: s.notes || "" }, v = value(c);
  const img = s.photo_path && photoUrls.get(s.photo_path) ? `<img src="${esc(photoUrls.get(s.photo_path))}" alt="" style="width:100%;display:block">` : `<div class="sc-img">${watchSVG([c.watch_requested, c.pref_models, c.dial_color].join(" "))}</div>`;
  $("#sheetBd").innerHTML = `<div class="row"><button class="btn ghost" id="closeS2">Close</button><span style="flex:1"></span><button class="btn" id="saveSrc">Save</button></div>
  <h1 style="margin:14px 0 2px">${esc(c.watch_requested || "Watch not specified")}</h1><p class="muted" style="margin:0">For ${esc(name(c))}${refOf(c.watch_requested) ? " · ref. " + esc(refOf(c.watch_requested)) : ""}</p>
  <div class="shero">${img}</div>
  <div class="row" style="margin-top:10px"><label class="btn ghost" style="display:inline-flex;align-items:center;margin:0;color:var(--ink)">${s.photo_path ? "Replace photo" : "Add photo of the actual watch"}<input type="file" accept="image/*" id="srcPhoto" hidden></label><span class="small muted" id="photoMsg"></span></div>
  <div class="sec"><h3>What they want</h3><div class="kv"><div><b class="s">${v.v ? money(v.v) : "—"}</b><span>${v.est ? "budget" : "deal value"}</span></div><div><b>${esc(c.set_includes || "—")}</b><span>set</span></div><div><b>${esc(c.dial_color || "—")}</b><span>dial</span></div><div><b>${esc(c.new_or_vintage || "—")}</b><span>new or vintage</span></div></div>${c.notes ? `<p class="small" style="margin:10px 0 0">${esc(c.notes)}</p>` : ""}</div>
  <div class="sec"><h3>Progress</h3><div class="steps">${STEPS.map(([k, l]) => `<label><input type="checkbox" data-step="${k}" ${draftS.steps[k] ? "checked" : ""}>${esc(l)}<span class="when">${draftS.steps[k] ? esc(String(draftS.steps[k]).slice(0, 10)) : ""}</span></label>`).join("")}</div></div>
  <div class="sec"><h3>Deal</h3><div class="grid2"><div><label for="sSup">Supplier / dealer</label><input id="sSup" value="${esc(draftS.supplier)}"></div><div><label for="sBuy">Our buy price ($)</label><input id="sBuy" type="number" inputmode="decimal" class="s" value="${esc(draftS.buy_price)}"></div></div>
  <p class="small" id="margin" style="margin:8px 0 0"></p><label for="sNotes">Sourcing notes</label><textarea id="sNotes">${esc(draftS.notes)}</textarea></div>
  <div class="row" style="margin-top:14px"><button class="btn ghost" id="openClient">Open client</button><button class="btn ghost" id="markBought">Mark client as Bought</button></div>
  <p class="small muted" id="srcMsg" style="margin-top:12px"></p>`;
  $("#sheet").classList.add("on");
  const showMargin = () => { const buy = num($("#sBuy").value), sell = num(c.deal_value); $("#margin").innerHTML = buy && sell ? `Margin: <b class="s">${money(sell - buy)}</b> (${Math.round((sell - buy) / sell * 100)}%)` : sell ? "" : '<span class="muted">Add a deal value on the client to see your margin.</span>' };
  showMargin();
  $("#sheetBd").oninput = e => { if (e.target.id === "sBuy") showMargin() };
  $("#sheetBd").onclick = null;
  $$(".steps input").forEach(i => i.onchange = () => { draftS.steps[i.dataset.step] = i.checked ? today() : undefined; i.parentElement.querySelector(".when").textContent = i.checked ? today() : "" });
  $("#closeS2").onclick = () => { $("#sheet").classList.remove("on") };
  $("#openClient").onclick = () => openClient(c);
  $("#markBought").onclick = async () => { await saveSrc(); await moveStage(c.id, "Bought"); $("#sheet").classList.remove("on"); loadAll() };
  async function saveSrc() {
    const steps = Object.fromEntries(Object.entries(draftS.steps).filter(([, v]) => v));
    const row = { client_id: c.id, steps, supplier: $("#sSup").value.trim(), buy_price: $("#sBuy").value === "" ? null : num($("#sBuy").value), notes: $("#sNotes").value };
    const { error } = await sb.from("sourcing").upsert(row);
    $("#srcMsg").textContent = error ? "Couldn't save: " + error.message : "Saved."; if (!error) { toast("Saved"); loadSourcing() }
  }
  $("#saveSrc").onclick = saveSrc;
  $("#srcPhoto").onchange = async e => {
    const f = e.target.files[0]; if (!f) return; $("#photoMsg").textContent = "Uploading…";
    const blob = await shrink(f), path = `${c.id}/${Date.now()}.jpg`;
    const up = await sb.storage.from("watch-photos").upload(path, blob, { contentType: "image/jpeg" });
    if (up.error) { $("#photoMsg").textContent = "Upload failed: " + up.error.message; return }
    const { error } = await sb.from("sourcing").upsert({ client_id: c.id, photo_path: path });
    if (error) { $("#photoMsg").textContent = "Saved photo but couldn't link it: " + error.message; return }
    if (s.photo_path) sb.storage.from("watch-photos").remove([s.photo_path]);
    $("#photoMsg").textContent = "Photo added."; await loadSourcing(); openSource(c);
  };
}
function shrink(f) { return new Promise(res => { const img = new Image(); img.onload = () => { const m = 1600, k = Math.min(1, m / Math.max(img.width, img.height)), cv = document.createElement("canvas"); cv.width = img.width * k; cv.height = img.height * k; cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height); cv.toBlob(b => res(b || f), "image/jpeg", .85); URL.revokeObjectURL(img.src) }; img.onerror = () => res(f); img.src = URL.createObjectURL(f) }) }
$("#sgrid").addEventListener("click", e => { const c = e.target.closest("[data-sid]"); if (c) openSource(clients.find(x => x.id === c.dataset.sid)) });
["#sq", "#sOwn"].forEach(s => $(s).addEventListener("input", renderSource));

startAuth();
