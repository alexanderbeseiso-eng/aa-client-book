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

let settings = {}, clients = [], tl = new Map(), shop = new Map(), shopList = [], hideClosed = false, onlyFollow = false, me = null, cur = "card";

function toast(t) { const e = $("#toast"); e.textContent = t; e.style.display = "block"; clearTimeout(toast.t); toast.t = setTimeout(() => e.style.display = "none", 3200) }

/* ---------- logos, theme ---------- */
const mq = matchMedia("(prefers-color-scheme: dark)");
function hdrLogo() { $("#hlogo").src = "img/logo-cream.png" }
hdrLogo(); mq.addEventListener("change", hdrLogo);
$("#clogo").src = "img/logo-cream.png"; $("#photo1").src = "img/me.jpg";
{ const h = $("#head2"); if (h) { h.style.backgroundImage = 'url("img/me.jpg")'; h.style.backgroundPosition = "50% 20%"; h.querySelector("span").style.display = "none" } }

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
/* Follow-up timing per stage (Alexander's settings, Dec 2026). Returns when the next follow-up is due. */
const HR = 36e5, DY = 864e5;
function stageSince(c) { const e = tlOf(c).filter(x => x.kind === "Stage" && x.body === "Moved to " + c.status).map(x => dval(x.happened_on) || dval(x.created_at)).filter(Boolean); return e.length ? Math.max(...e) : null }
function realTouches(c) { return [dval(c.last_emailed), dval(c.last_reply), ...tlOf(c).filter(x => x.kind !== "Stage").map(x => dval(x.happened_on))].filter(Boolean) }
function followAt(c) {
  const lt = lastTouch(c) || 0;
  switch (c.status) {
    case "New Lead": { const t = realTouches(c); return t.length ? Math.max(...t) + DY : (dval(c.created_at) || lt) + 2 * HR }  // 2 hours, then daily
    case "Awaiting Response": return lt + 3 * DY;
    case "In Conversation": return lt + 2 * DY;
    case "Quoted": return lt + DY;
    case "Sourcing": return lt + 2 * DY;
    case "Bought": { const b = dval(c.bought_on) || stageSince(c) || lt; return lt < b + 14 * DY ? b + 14 * DY : lt + 90 * DY }  // 2 weeks, then every 3 months
    case "No Response": { const s = stageSince(c) || lt, k = realTouches(c).filter(t => t >= s).length; return k === 0 ? s + 7 * DY : lt + (k === 1 ? 14 : 30) * DY }  // 1 week, 2 weeks, then monthly
    case "Backed Out": return lt + 30 * DY;
  }
  return lt + 7 * DY;
}
const needsFollow = c => Date.now() > followAt(c);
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
  const [c, t, s, st] = await Promise.all([
    sb.from("clients").select("*").order("created_at", { ascending: false }),
    sb.from("timeline").select("*").order("happened_on", { ascending: true }),
    sb.from("shopify_customers").select("*"),
    sb.from("app_settings").select("key,value"),
  ]);
  if (c.error) { banner(navigator.onLine ? "Couldn't load clients: " + c.error.message : "You're offline. Showing your last saved copy.", true); return }
  clients = c.data; tl = new Map(); (t.data || []).forEach(x => { if (!tl.has(x.client_id)) tl.set(x.client_id, []); tl.get(x.client_id).push(x) });
  settings = Object.fromEntries((st.data || []).map(x => [x.key, x.value]));
  shopList = s.data || []; shop = new Map(shopList.filter(x => x.email).map(x => [x.email.toLowerCase(), x]));
  banner(""); saveCache(); renderAll(); if (openId) refreshOpen(); loadSourcing(); loadStock(); loadAppts(); loadExpenses();
}
let reloadT;
function subscribe() { sb.channel("book").on("postgres_changes", { event: "*", schema: "public", table: "clients" }, () => { clearTimeout(reloadT); reloadT = setTimeout(loadAll, 400) }).on("postgres_changes", { event: "*", schema: "public", table: "sourcing" }, () => loadSourcing()).on("postgres_changes", { event: "*", schema: "public", table: "stock" }, () => loadStock()).on("postgres_changes", { event: "*", schema: "public", table: "expenses" }, () => { clearTimeout(expT); expT = setTimeout(loadExpenses, 300) }).on("postgres_changes", { event: "*", schema: "public", table: "appointments" }, () => { clearTimeout(apptT); apptT = setTimeout(loadAppts, 300) }).on("postgres_changes", { event: "*", schema: "public", table: "timeline" }, () => { clearTimeout(reloadT); reloadT = setTimeout(loadAll, 400) }).subscribe() }
addEventListener("online", loadAll);
document.addEventListener("visibilitychange", () => { if (!document.hidden && me) loadAll() });

/* ---------- render ---------- */
function renderAll() { renderHome(); followNote(); if (typeof renderCal === "function") renderCal(); if (typeof renderExpenses === "function") renderExpenses(); renderBoard(); renderList(); if (typeof renderSource === "function") renderSource(); if (typeof renderStock === "function") renderStock(); renderShopExtra(); renderProfile(); renderToday(); renderSettings(); $("#fcount").textContent = clients.filter(needsFollow).length }
function filtered() { const o = $("#ownF").value; return clients.filter(c => (!o || c.owner === o) && (!onlyFollow || needsFollow(c))) }
function followNote() { $$(".fonly").forEach(x => x.remove()); if (!onlyFollow) return; ["#clist"].forEach(sel => { const el = $(sel); if (el) el.insertAdjacentHTML("beforebegin", `<div class="fonly"><span>Showing only clients due a follow-up</span><button type="button" class="linkbtn" data-fall>Show everyone</button></div>`) }) }
document.addEventListener("click", e => { if (!e.target.closest("[data-fall]")) return; if (onlyFollow) $("#followBtn").click() });
function card(c) { const v = value(c), f = needsFollow(c); return `<div class="cc" draggable="true" data-id="${c.id}"><div class="n">${esc(name(c))}</div><div class="w">${esc(c.watch_name ? [c.watch_name, c.reference].filter(Boolean).join(" · ") : (c.watch_requested || "No watch named"))}</div><div class="m"><button class="chip st" data-move="${c.id}">${esc(c.status)} ▾</button>${v.v ? `<span class="chip s">${money(v.v)}${v.est ? " est" : ""}</span>` : ""}${f ? `<button type="button" class="chip f fdone" data-fdone="${c.id}" title="Mark as followed up" aria-label="Mark ${esc(name(c))} as followed up"><i class="ck" aria-hidden="true"></i>Follow up</button>` : ""}<span class="chip">${esc(c.owner)}</span>${mailChip(c)}</div></div>` }
function renderBoard() {
  const pq = ($("#pq") ? $("#pq").value : "").toLowerCase().trim();
  const o = $("#ownF").value, list = clients.filter(c => !o || c.owner === o).filter(c => !pq || [name(c), c.email, c.phone, c.watch_requested, c.watch_name, c.reference, c.dial_color, c.owner, c.status].join(" ").toLowerCase().includes(pq)); let tot = 0;
  $("#board").innerHTML = STAGES.map(s => { const rs = list.filter(c => (STAGES.includes(c.status) ? c.status : "New Lead") === s); const sum = rs.reduce((a, c) => a + value(c).v, 0); if (!CLOSED.includes(s)) tot += sum; return `<div class="col" data-s="${esc(s)}"><div class="colh"><b>${esc(s)} · ${rs.length}</b><span class="s">${sum ? money(sum) : ""}</span></div>${rs.length ? rs.map(card).join("") : '<div class="empty small">Nobody here</div>'}</div>` }).join("");
  $("#pipeTot").innerHTML = clients.length ? `Open pipeline <b class="s">${money(tot)}</b> (deal value, or budget when there's no deal value)` : "";
}
function renderList() {
  const q = $("#q").value.toLowerCase().trim(), s = $("#stF").value, m = mailMode;
  const sub = c => { const x = shopFor(c); return !!(x && x.marketing_state === "SUBSCRIBED") };
  const list = filtered().filter(c => (!s || c.status === s) && (!m || (m === "sub" ? sub(c) : !sub(c))) && (!q || Object.values(c).join(" ").toLowerCase().includes(q))).sort((a, b) => (lastTouch(b) || 0) - (lastTouch(a) || 0));
  $("#clist").innerHTML = list.length ? list.map(c => { const w = c.watch_name ? [c.watch_name, c.reference].filter(Boolean).join(" · ") : (c.watch_requested || ""); return `<div class="irow crow" role="button" tabindex="0" data-id="${c.id}"><span class="av ${avClass(c)}">${esc(initials(c))}</span><span class="it"><span class="in"><b>${esc(name(c))}</b>${needsFollow(c) ? `<button type="button" class="chip f fdone" data-fdone="${c.id}" title="Mark as followed up" aria-label="Mark ${esc(name(c))} as followed up"><i class="ck" aria-hidden="true"></i>Follow up</button>` : ""}${sub(c) ? '<span class="dot" title="On email list"></span>' : ""}</span><span class="is">${esc([c.status, w].filter(Boolean).join(" · "))}</span></span><span class="ia">${esc(ago(lastTouch(c)).replace(" ago", "").replace("No contact logged", "—"))}</span><button type="button" class="more" data-more="${c.id}" aria-label="More for ${esc(name(c))}"><svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg></button></div>` }).join("") : `<div class="empty">${m === "sub" && !shopList.length ? "No Shopify data yet. Tap Sync Shopify." : "No clients match."}</div>`;
}
let mailMode = "";
const initials = c => (((c.first_name || "")[0] || "") + ((c.last_name || "")[0] || "")).toUpperCase() || (name(c)[0] || "?").toUpperCase();
const avClass = c => "a" + ([...String(c.id || name(c))].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 6);
function renderShopExtra() {
  const box = $("#shopExtra"); if (!box) return;
  const last = shopList.reduce((a, s) => s.synced_at > a ? s.synced_at : a, ""), subs = shopList.filter(s => s.marketing_state === "SUBSCRIBED");
  $("#syncMsg").textContent = shopList.length ? `${subs.length} subscribed in Shopify · synced ${last ? ago(Date.parse(last)).toLowerCase() : "—"}` : "Shopify not synced yet.";
  if (mailMode !== "sub" || !shopList.length) { box.innerHTML = ""; return }
  const emails = new Set(clients.map(c => String(c.email || "").toLowerCase().trim()).filter(Boolean)), q = $("#q").value.toLowerCase().trim();
  const extra = subs.filter(s => !emails.has(String(s.email || "").toLowerCase().trim()) && (!q || (s.name + " " + s.email).toLowerCase().includes(q)));
  box.innerHTML = extra.length ? `<h3 class="ghead">On your Shopify list, not in your client book · ${extra.length}</h3><div class="ilist">${extra.map(s => `<div class="irow"><span class="av a5">${esc(((s.name || s.email || "?").split(" ").map(x => x[0]).join("").slice(0, 2)).toUpperCase())}</span><span class="it"><span class="in"><b>${esc(s.name || s.email)}</b></span><span class="is s">${esc(s.email)}${s.orders ? " · " + s.orders + " orders · " + money(+s.spent) : ""}</span></span></div>`).join("")}</div>` : "";
}

const MODELS = [["Submariner", /submariner|\bsub\b|12406|12661|11661|1661|bluesy|starbucks/], ["Datejust", /datejust|date just|wimbledon|12633|12630|116334|16334/], ["Oyster Perpetual", /oyster perpetual|\bop\b|124300|124270|1601/], ["Daytona", /daytona|11650|12650/], ["GMT-Master II", /gmt|bruce wayne|12671|11671|batman|pepsi/], ["Yacht-Master", /yacht/], ["Sky-Dweller", /sky ?dweller/], ["Sea-Dweller", /sea[- ]?dweller|126600/], ["Explorer", /explorer|22657|16570/], ["Air-King", /air ?king|126900/], ["Omega", /omega|speedmaster|seamaster/], ["Cartier", /cartier|santos|tank/], ["Patek Philippe", /patek/]];
function renderProfile() {
  const bought = clients.filter(c => c.status === "Bought"); const rev = bought.reduce((a, c) => a + value(c).v, 0); const est = bought.some(c => value(c).est);
  $("#stats").innerHTML = `<div class="stat"><b>${121 + bought.length}</b><span>watches sold · 121 on Grailzee + ${bought.length} through your client book</span></div><div class="stat"><b class="s">${money(rev)}</b><span>client-book revenue${est ? " (some estimated from budget)" : ""}</span></div><div class="stat"><b>${clients.length}</b><span>clients in your book</span></div>`;
  const cnt = MODELS.map(([n, re]) => [n, clients.filter(c => re.test([c.watch_requested, c.watch_name, c.reference].join(" ").toLowerCase())).length]).filter(x => x[1]).sort((a, b) => b[1] - a[1]).slice(0, 8); const mx = cnt.length ? cnt[0][1] : 1;
  $("#bars").innerHTML = cnt.length ? cnt.map(([n, c]) => `<div class="bar"><span>${esc(n)}</span><i style="width:${Math.max(4, c / mx * 100)}%"></i><em>${c}</em></div>`).join("") : '<p class="empty">No requests yet.</p>';
}

/* ---------- client sheet ---------- */
let openId = null, draft = null, dirty = false;
const F = (k, l, type = "text", opts) => ({ k, l, type, opts });
const GROUPS = [["Contact", [F("first_name", "First name"), F("last_name", "Last name"), F("phone", "Phone", "tel"), F("email", "Email", "email"), F("location", "Location"), F("instagram", "Instagram"), F("tiktok", "TikTok"), F("linkedin", "LinkedIn")]],
["Deal", [F("status", "Stage", "select", STAGES), F("owner", "Owner", "select", ["Alexander", "Arturo"]), F("watch_requested", "Watch requested", "area"), F("deal_value", "Deal value ($)", "number"), F("budget", "Budget"), F("source", "Source"), F("last_emailed", "Last emailed", "date"), F("last_reply", "Last reply", "date"), F("previous_purchases", "Previous purchases")]],
["Watch", [F("watch_name", "Watch name"), F("reference", "Reference number"), F("dial_color", "Dial color"), F("bezel", "Bezel"), F("bracelet", "Bracelet"), F("case_size", "Case size"), F("case_material", "Case material"), F("watch_year", "Year / card date"), F("condition", "Condition"), F("set_includes", "Box & papers")]],
["Preferences", [F("pref_brands", "Brands"), F("pref_models", "Other models / references"), F("wrist_size", "Wrist size"), F("new_or_vintage", "New or vintage", "select", ["", "New", "Vintage", "Either"]), F("birthday", "Birthday"), F("anniversary", "Anniversary")]],
["About them", [F("notes", "Client notes", "area")]],
["Agreement", [F("pay_method", "Payment", "select", ["", "Wire", "Card"]), F("auth_fee", "Authentication fee ($)", "number"), F("billing_address", "Billing address", "area"), F("shipping_address", "Shipping address", "area"), F("serial", "Serial number"), F("card_date", "Warranty card date"), F("auth_center", "Authentication center")]]];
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
  const act = (href, ic, l) => href ? `<a class="act" href="${esc(href)}"><span><svg viewBox="0 0 24 24">${ic}</svg></span>${l}</a>` : `<span class="act off"><span><svg viewBox="0 0 24 24">${ic}</svg></span>${l}</span>`;
  const w = c.watch_name ? [c.watch_name, c.reference].filter(Boolean).join(" · ") : c.watch_requested;
  const shopLine = s ? `<span class="chip ${s.marketing_state === "SUBSCRIBED" ? "mail" : ""}">${s.marketing_state === "SUBSCRIBED" ? "On email list" : "Not subscribed"}</span>${s.orders ? `<span class="chip">${s.orders} order${s.orders === 1 ? "" : "s"}</span><span class="chip s">${money(+s.spent)} spent</span>` : ""}${(s.tags || []).map(t => `<span class="chip">${esc(t)}</span>`).join("")}` : (c.email && shopList.length ? '<span class="chip">Not in Shopify</span>' : "");
  $("#sheetBd").innerHTML = `<div class="row sbar"><button class="tbtn" id="closeS">Close</button><span style="flex:1"></span><button class="btn pill" id="saveS">Save</button></div>
  <div class="chead"><span class="av big ${avClass(c)}">${esc(initials(c))}</span><h1>${esc(name(c))}</h1>${w ? `<p class="cw">${esc(w)}${specLine(c) ? `<span> · ${esc(specLine(c))}</span>` : ""}</p>` : ""}
  <div class="cmeta"><span class="chip st">${esc(c.status)}</span><span class="chip">${esc(ago(lastTouch(c)))}</span>${needsFollow(c) ? `<button type="button" class="chip f fdone" data-fdone="${c.id}" title="Mark as followed up" aria-label="Mark ${esc(name(c))} as followed up"><i class="ck" aria-hidden="true"></i>Follow up</button>` : ""}${shopLine}</div></div>
  <div class="acts">${act(c.phone && "sms:" + digits(c.phone), '<path d="M4 5h16v11H8l-4 4z"/>', "Text")}${act(c.phone && "tel:" + digits(c.phone), '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>', "Call")}${c.email ? `<button type="button" class="act" id="mailBtn"><span><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 6 8.5 7 8.5-7"/></svg></span>Email</button>` : act("", '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 6 8.5 7 8.5-7"/>', "Email")}<button type="button" class="act" id="bookBtn"><span><svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4M12 13v5M9.5 15.5h5"/></svg></span>Book</button><button type="button" class="act" id="tplBtn"><span><svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h10M4 18h7"/><path d="m15 15 2 2 4-4"/></svg></span>Templates</button><button type="button" class="act" id="agBtn"><span><svg viewBox="0 0 24 24"><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h4"/></svg></span>Agreement</button><button type="button" class="act" id="revBtn"><span><svg viewBox="0 0 24 24"><path d="M12 3l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.8z"/></svg></span>${c.review_requested_at ? "Asked ✓" : "Review"}</button></div>
  ${clientApptsHtml(c)}
  ${GROUPS.map(([g, fs], gi) => `<details class="grp" ${gi < 2 ? "open" : ""}><summary>${g}</summary><div class="grid2">${fs.map(f => field(f, c)).join("")}</div></details>`).join("")}
  <details class="grp"><summary>Timeline <span class="cnt">${items.length}</span></summary>
  <div class="tladd"><div class="grid2"><div><label for="tlT">Type</label><select id="tlT"><option>Call</option><option>Text</option><option>Email</option><option>Met in person</option><option>Quote sent</option><option>Note</option></select></div><div><label for="tlD">Date</label><input id="tlD" type="date" value="${today()}"></div></div><label for="tlX">What happened</label><textarea id="tlX" style="min-height:60px"></textarea><button class="btn ghost wide" id="tlAdd">Add to timeline</button></div>
  ${askBook === c.id ? bookPromptHtml(c) : ""}<ul class="tl" id="tlList">${items.map(x => `<li><div class="d">${esc(x.happened_on)} · ${esc(x.kind)}${x.created_by ? " · " + esc(String(x.created_by).split("@")[0]) : ""}</div>${esc(x.body)}</li>`).join("") || '<li class="muted">No entries yet.</li>'}</ul></details>
  <button class="btn ghost wide danger" id="delC">Delete client</button>
  <p class="small muted" id="saveMsg" style="margin-top:14px;text-align:center"></p>`;
  $("#sheet").classList.add("on"); $("#sheetBd").scrollTop = 0;
  $("#sheetBd").oninput = e => { const k = e.target.dataset.k; if (k) { draft[k] = e.target.value; dirty = true } };
  $("#sheetBd").onclick = null;
  $("#closeS").onclick = closeSheet; $("#saveS").onclick = saveClient;
  if ($("#mailBtn")) $("#mailBtn").onclick = () => composeSheet(c);
  $("#bookBtn").onclick = () => apptSheet({ client: c, back: () => openClient(byId(c.id) || c) }); wireClientAppts(c); if (askBook === c.id) { askBook = null; const d = $("#tlList")?.closest("details"); if (d) d.open = true }
  $("#tplBtn").onclick = () => tplSheet(c); $("#agBtn").onclick = () => agreementSheet(c); $("#revBtn").onclick = () => reviewSheet(c);
  $("#tlAdd").onclick = async () => { const t = $("#tlX").value.trim(); if (!t) return; const b = $("#tlAdd"); b.disabled = true; const { error } = await sb.from("timeline").insert({ client_id: c.id, happened_on: $("#tlD").value || today(), kind: $("#tlT").value, body: t }); b.disabled = false; if (error) { toast("Couldn't add: " + error.message); return } $("#tlX").value = ""; toast("Added to timeline"); askBook = c.id; await loadAll(); if (askBook === c.id && openId === c.id && !dirty) openClient(byId(c.id) || c) };
  $("#delC").onclick = () => { const b = $("#delC"); if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = "Tap again to delete permanently"; return } sb.from("clients").delete().eq("id", c.id).then(({ error }) => { if (error) toast(error.message); else { $("#sheet").classList.remove("on"); openId = null; toast("Client deleted"); loadAll() } }) };
}
function refreshOpen() { const c = clients.find(x => x.id === openId); if (c && !dirty && $("#sheet").classList.contains("on") && $("#sheetBd #saveS")) { const bd = $("#sheetBd"), y = bd.scrollTop, f = document.activeElement && document.activeElement.id; openClient(c); bd.scrollTop = y; if (f && $("#" + f)) $("#" + f).focus({ preventScroll: true }) } }
function closeSheet() { if (dirty && !$("#sheet").dataset.warned) { $("#sheet").dataset.warned = 1; $("#saveMsg").textContent = "You have unsaved changes. Tap Close again to discard them."; return } delete $("#sheet").dataset.warned; $("#sheet").classList.remove("on"); openId = null; dirty = false }
async function saveClient() {
  const b = $("#saveS"); b.disabled = true; $("#saveMsg").textContent = "Saving…";
  const patch = {}; GROUPS.forEach(([, fs]) => fs.forEach(f => { let v = draft[f.k]; if (f.type === "date") { patch[f.k] = v ? v : null; return } if (f.k === "deal_value" || f.k === "auth_fee") { const n = parseFloat(String(v ?? "").replace(/[^0-9.\-]/g, "")); patch[f.k] = isFinite(n) ? n : null; return } patch[f.k] = v ?? "" }));
  const before = clients.find(x => x.id === openId);
  const { error } = await sb.from("clients").update(patch).eq("id", openId);
  b.disabled = false;
  if (error) { $("#saveMsg").textContent = "Couldn't save: " + error.message; return }
  if (before && before.status !== patch.status) await sb.from("timeline").insert({ client_id: openId, kind: "Stage", body: "Moved to " + patch.status });
  dirty = false; $("#sheet").classList.remove("on"); openId = null; toast("✓ Saved " + (draft.first_name || "client")); loadAll();
  if (before && (before.birthday !== patch.birthday || before.owner !== patch.owner || before.first_name !== patch.first_name || before.last_name !== patch.last_name)) gcalCall("sync").then(() => { }, () => { });
  if (before && before.status !== "Bought" && patch.status === "Bought") setTimeout(() => reviewSheet({ ...before, ...patch }, true), 450);
}
async function moveStage(id, stage) {
  const c = clients.find(x => x.id === id); if (!c || c.status === stage) return; const prev = c.status; c.status = stage; renderAll();
  const { error } = await sb.from("clients").update({ status: stage }).eq("id", id);
  if (error) { c.status = prev; renderAll(); toast("Couldn't move: " + error.message); return }
  await sb.from("timeline").insert({ client_id: id, kind: "Stage", body: "Moved to " + stage }); toast(`${name(c)} → ${stage}`);
  if (stage === "Bought") setTimeout(() => reviewSheet(c, true), 350);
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
$("#clist").addEventListener("click", e => { const m = e.target.closest("[data-more]"); if (m) { e.stopPropagation(); clientMenu(byId(m.dataset.more)); return } const t = e.target.closest("[data-id]"); if (t) openClient(byId(t.dataset.id)) });
$("#clist").addEventListener("keydown", e => { if ((e.key === "Enter" || e.key === " ") && e.target.matches(".crow")) { e.preventDefault(); openClient(byId(e.target.dataset.id)) } });
$("#mailF").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; mailMode = b.dataset.m; $$("#mailF button").forEach(x => x.classList.toggle("on", x === b)); renderList(); renderShopExtra() });
$("#stF").innerHTML = '<option value="">All stages</option>' + STAGES.map(s => `<option>${s}</option>`).join("");
["#q", "#stF"].forEach(s => $(s).addEventListener("input", () => { renderList(); renderShopExtra() }));
$("#ownF").addEventListener("change", renderAll);
$("#pq").addEventListener("input", renderBoard);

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
  toast(`Synced ${data.synced} Shopify customers`); loadAll();
};
$("#exportBtn").onclick = () => {
  const cols = ["first_name", "last_name", "status", "owner", "phone", "email", "location", "watch_requested", "watch_name", "reference", "dial_color", "bezel", "bracelet", "case_size", "case_material", "watch_year", "condition", "budget", "deal_value", "set_includes", "source", "instagram", "tiktok", "linkedin", "previous_purchases", "notes", "pref_brands", "pref_models", "wrist_size", "new_or_vintage", "birthday", "anniversary", "last_emailed", "last_reply", "created_at"];
  const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv = [cols.join(","), ...clients.map(c => cols.map(k => q(c[k])).join(","))].join("\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = `aa-clients-${today()}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};

/* ---------- routing, stacked tables, offline ---------- */
function route() { let v = (location.hash || "#home").slice(1); if (v.includes("?")) { const [h, qs] = v.split("?"); v = h; const g = new URLSearchParams(qs).get("gcal"); if (g) gcalReturn(g); history.replaceState(null, "", "#" + h) } const alias = { email: "clients", profile: "card", source: "stock" }; if (v === "source") setTimeout(() => { const b = $('#kF [data-f="oncall"]'); if (b) b.click() }); if (v === "email") { mailMode = "sub"; $$("#mailF button").forEach(x => x.classList.toggle("on", x.dataset.m === "sub")); renderList(); renderShopExtra() } cur = alias[v] || (["home", "card", "pipeline", "stock", "clients", "calendar", "expenses"].includes(v) ? v : "home"); $$(".view").forEach(x => x.classList.toggle("on", x.id === "v-" + cur)); $$("#tabs a").forEach(a => a.classList.toggle("on", a.dataset.v === (["calendar", "expenses"].includes(cur) ? "home" : cur))); if (!dirty) { $("#sheet").classList.remove("on"); openId = null } const sc = $("#scroller"); if (sc) sc.scrollTop = 0 }
addEventListener("hashchange", route); route();
new MutationObserver(() => { for (const c of document.querySelectorAll(".stack td:not([data-l])")) { let i = 0, p = c; while (p = p.previousElementSibling) i += p.colSpan; c.dataset.l = c.closest("table").rows[0].cells[i]?.textContent || "" } }).observe(document.body, { childList: true, subtree: true });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").then(r => r.update()).catch(() => { });
sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT") { $("#app").hidden = true; $("#login").hidden = false } });

document.addEventListener("click", e => { const b = e.target.closest(".pseg [data-go]"); if (b && location.hash !== "#" + b.dataset.go) location.hash = b.dataset.go });

/* ---------- tick off a follow-up without changing the stage ---------- */
async function markFollowed(id, el) {
  const c = byId(id); if (!c) return;
  if (el) { el.classList.add("done"); el.disabled = true }
  const row = { client_id: id, happened_on: today(), kind: "Follow-up", body: "Followed up" };
  const tmp = { ...row, id: "tmp-" + Date.now() };
  if (!tl.has(id)) tl.set(id, []); tl.get(id).push(tmp);
  setTimeout(renderAll, 220);
  const { data, error } = await sb.from("timeline").insert(row).select("id").single();
  if (error) { tl.set(id, tlOf(c).filter(x => x !== tmp)); renderAll(); toast("Couldn't save: " + error.message); return }
  tmp.id = data.id;
  toastUndo(`✓ Followed up with ${first(c)}`, async () => { await sb.from("timeline").delete().eq("id", data.id); tl.set(id, tlOf(c).filter(x => x.id !== data.id)); renderAll() });
}
function toastUndo(msg, undo) {
  const t = $("#toast"); t.innerHTML = `<span>${esc(msg)}</span><button type="button" class="tundo">Undo</button>`; t.style.display = "flex";
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.style.display = "none" }, 5000);
  t.querySelector(".tundo").onclick = async () => { clearTimeout(toast.t); t.style.display = "none"; await undo() };
}
document.addEventListener("click", e => { const b = e.target.closest("[data-fdone]"); if (!b) return; e.preventDefault(); e.stopPropagation(); markFollowed(b.dataset.fdone, b) }, true);
document.addEventListener("keydown", e => { if ((e.key === "Enter" || e.key === " ") && e.target.matches?.("[data-fdone]")) { e.preventDefault(); e.stopPropagation(); markFollowed(e.target.dataset.fdone, e.target) } }, true);
/* ---------- source board ---------- */
let sourcing = new Map(), photoUrls = new Map();
const STEPS = [["found", "Watch located"], ["photos", "Photos & video sent to client"], ["price", "Price agreed with supplier"], ["paid", "Client payment cleared"], ["bought", "Purchased from supplier"], ["auth", "Authenticated"], ["shipped", "Shipped to client"], ["delivered", "Delivered"]];
const refOf = t => (String(t || "").match(/\b(?:m)?\d{5,6}[A-Z]{0,6}(?:-\d{4})?\b/i) || [""])[0].toUpperCase();
const SPECS = [["watch_name", "Watch name", "Rolex Explorer II"], ["reference", "Reference number", "226570"], ["dial_color", "Dial color", "White (Polar)"], ["bezel", "Bezel", "Steel, 24-hour"], ["bracelet", "Bracelet", "Oyster"], ["case_size", "Case size", "42mm"], ["case_material", "Case material", "Oystersteel"], ["watch_year", "Year / card date", "2026"], ["condition", "Condition", "Brand new, unworn"], ["set_includes", "Box & papers", "Full set"]];
const wName = (s, c) => c.watch_name || c.watch_requested || "Watch not specified";
const wRef = (s, c) => c.reference || refOf(c.watch_requested || c.pref_models);
const specLine = c => [c.dial_color && c.dial_color + " dial", c.bezel && c.bezel + " bezel", c.bracelet, c.case_size].filter(Boolean).join(" · ");
const safeUrl = u => /^https:\/\//i.test(String(u || "").trim()) ? String(u).trim() : "";
function cardImg(s, c, ref) {
  const src = (s.photo_path && photoUrls.get(s.photo_path)) || safeUrl(s.image_url);
  if (src) return `<img src="${esc(src)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">`;
  return `<div class="ph"><b>${esc(ref || "No ref.")}</b><span>${esc((c.watch_requested || "").slice(0, 60))}</span><em>Add an image</em></div>`;
}
const imgSearch = (c, s) => "https://www.google.com/search?tbm=isch&q=" + encodeURIComponent([c.watch_name || "Rolex", wRef(s, c), c.dial_color && c.dial_color + " dial"].filter(Boolean).join(" ").slice(0, 120));
async function loadSourcing() {
  const { data, error } = await sb.from("sourcing").select("*");
  if (error) return;
  sourcing = new Map(data.map(r => [r.client_id, r]));
  const need = data.filter(r => r.photo_path && !photoUrls.has(r.photo_path)).map(r => r.photo_path);
  if (need.length) { const { data: urls } = await sb.storage.from("watch-photos").createSignedUrls(need, 3600); (urls || []).forEach(u => u.signedUrl && photoUrls.set(u.path, u.signedUrl)) }
  renderSource();
}
let srcSel = null; // picking watches for a sourcing request
function sourceRows() { const o = $("#sOwn").value, q = $("#sq").value.toLowerCase().trim(); return clients.filter(c => c.status === "Sourcing" && (!o || c.owner === o) && (!q || [name(c), c.watch_requested, c.pref_models, ...SPECS.map(([k]) => c[k])].join(" ").toLowerCase().includes(q))) }
function renderSource() {
  if (!$("#sgrid")) return;
  const rows = sourceRows(); const tot = rows.reduce((a, c) => a + value(c).v, 0);
  $("#sTot").innerHTML = rows.length ? `${rows.length} to source · <b class="s">${money(tot)}</b>` : "";
  $("#sgrid").innerHTML = rows.length ? rows.map(c => {
    const s = sourcing.get(c.id) || { steps: {} }, done = STEPS.filter(([k]) => s.steps[k]).length, ref = wRef(s, c), started = s.started_at ? Date.parse(s.started_at) : null, v = value(c);
    const img = cardImg(s, c, ref);
    const lastDone = [...STEPS].reverse().find(([k]) => s.steps[k]);
    const stepTxt = done === STEPS.length ? "Complete" : done ? `Step ${done} of ${STEPS.length} · ${lastDone[1]}` : `Not started · next: ${STEPS[0][1]}`;
    const picked = srcSel && srcSel.has(c.id);
    return `<div class="sc${srcSel ? " picking" : ""}${picked ? " picked" : ""}" data-sid="${c.id}"><div class="sc-img">${img}${srcSel ? `<span class="pick" aria-hidden="true">${picked ? srcSel.order(c.id) : ""}</span>` : ""}${ref ? `<span class="tag">${esc(ref)}</span>` : ""}</div><div class="sc-b"><div class="who">${esc(name(c))}${v.v ? ` · <span class="s">${money(v.v)}</span>` : ""}</div><div class="what">${esc(wName(s, c))}</div><div class="stp${done === STEPS.length ? " ok" : ""}">${esc(stepTxt)}</div><div class="prog" title="${done} of ${STEPS.length} steps"><i style="width:${Math.max(done ? 6 : 0, done / STEPS.length * 100)}%"></i></div><div class="small muted">${esc(c.owner || "")}${started ? " · " + ago(started).toLowerCase() : ""}</div></div></div>`;
  }).join("") : '<div class="empty">Nobody is in Sourcing right now. Move a client to Sourcing and they appear here.</div>';
}
function openSource(c) {
  const s = sourcing.get(c.id) || { client_id: c.id, steps: {} }, draftS = { steps: { ...s.steps }, supplier: s.supplier || "", buy_price: s.buy_price ?? "", notes: s.notes || "" }, v = value(c);
  const img = `<div class="sc-img">${cardImg(s, c, wRef(s, c))}</div>`;
  $("#sheetBd").innerHTML = `<div class="row sbar"><button class="tbtn" id="closeS2">Close</button><span style="flex:1"></span><button class="btn pill" id="saveSrc">Save</button></div>
  <h1 style="margin:14px 0 2px">${esc(wName(s, c))}</h1><p class="muted" style="margin:0">For ${esc(name(c))}${wRef(s, c) ? " · ref. " + esc(wRef(s, c)) : ""}</p>
  <div class="shero">${img}</div>
  <details class="amenu"><summary class="btn ghost wide">${s.photo_path || s.image_url ? "Change photo" : "Add photo"}</summary><div class="amenu-b"><a class="mi" href="${esc(imgSearch(c, s))}" target="_blank" rel="noopener">Find an image on Google</a><label class="mi">Upload a photo of the actual watch<input type="file" accept="image/*" id="srcPhoto" hidden></label><div class="mi micol"><span>Paste an image link</span><div class="row"><input id="sImg" type="url" inputmode="url" placeholder="https://…" value="${esc(s.image_url || "")}" style="flex:1"><button class="btn ghost" id="sImgGo" type="button">Show</button></div></div></div></details><span class="small muted" id="photoMsg"></span>
  <div class="sec"><h3>Progress <span class="cnt">${STEPS.filter(([k]) => draftS.steps[k]).length} of ${STEPS.length}</span></h3><div class="steps">${STEPS.map(([k, l]) => `<label><input type="checkbox" data-step="${k}" ${draftS.steps[k] ? "checked" : ""}>${esc(l)}<span class="when">${draftS.steps[k] ? esc(String(draftS.steps[k]).slice(0, 10)) : ""}</span></label>`).join("")}</div><div id="stepPrompt"></div></div>
  <div class="sec"><h3>Deal</h3><div class="grid2"><div><label for="sSup">Supplier / dealer</label><input id="sSup" value="${esc(draftS.supplier)}"></div><div><label for="sBuy">Our buy price ($)</label><input id="sBuy" type="number" inputmode="decimal" class="s" value="${esc(draftS.buy_price)}"></div></div>
  <p class="small" id="margin" style="margin:8px 0 0"></p><label for="sNotes">Sourcing notes</label><textarea id="sNotes">${esc(draftS.notes)}</textarea></div>
  <details class="grp"><summary>Watch details</summary><p class="small muted" style="margin:0 0 4px">What the client asked for: ${esc(c.watch_requested || "not specified")}</p><div class="grid2">${SPECS.map(([k, l]) => `<div><label for="sp_${k}">${l}</label><input id="sp_${k}" data-spec="${k}" value="${esc(c[k] || "")}"></div>`).join("")}</div></details>
  <details class="grp"><summary>What they want</summary><div class="kv"><div><b class="s">${v.v ? money(v.v) : "—"}</b><span>${v.est ? "budget" : "deal value"}</span></div><div><b>${esc(c.new_or_vintage || "—")}</b><span>new or vintage</span></div></div>${c.notes ? `<p class="small" style="margin:10px 0 0">${esc(c.notes)}</p>` : ""}</details>
  <div class="row" style="margin-top:14px"><button class="btn ghost" id="openClient">Open client</button><button class="btn ghost" id="markBought">Mark client as Bought</button></div>
  <p class="small muted" id="srcMsg" style="margin-top:12px"></p>`;
  $("#sheet").classList.add("on"); $("#sheetBd").scrollTop = 0;
  const showMargin = () => { const buy = num($("#sBuy").value), sell = num(c.deal_value); $("#margin").innerHTML = buy && sell ? `Margin: <b class="s">${money(sell - buy)}</b> (${Math.round((sell - buy) / sell * 100)}%)` : sell ? "" : '<span class="muted">Add a deal value on the client to see your margin.</span>' };
  showMargin();
  $("#sheetBd").oninput = e => { if (e.target.id === "sBuy") showMargin() };
  $("#sheetBd").onclick = null;
  $$(".steps input").forEach(i => i.onchange = async () => { draftS.steps[i.dataset.step] = i.checked ? today() : undefined; i.parentElement.querySelector(".when").textContent = i.checked ? today() : "";
    /* Delivered closes the deal: save the checklist, move Sourcing → Bought, and moveStage opens the Trustpilot request */
    if (i.checked && i.dataset.step === "delivered" && c.status !== "Bought") { await saveSrc(); await moveStage(c.id, "Bought"); return }
    stepPrompt(c, i.checked ? i.dataset.step : null) });
  $("#closeS2").onclick = () => { $("#sheet").classList.remove("on") };
  $("#openClient").onclick = () => openClient(c);
  $("#markBought").onclick = async () => { await saveSrc(); await moveStage(c.id, "Bought"); $("#sheet").classList.remove("on"); loadAll() };
  async function saveSrc() {
    const steps = Object.fromEntries(Object.entries(draftS.steps).filter(([, v]) => v));
    const row = { client_id: c.id, steps, supplier: $("#sSup").value.trim(), buy_price: $("#sBuy").value === "" ? null : num($("#sBuy").value), notes: $("#sNotes").value, image_url: safeUrl($("#sImg").value) || null };
    const specs = Object.fromEntries($$("[data-spec]").map(i => [i.dataset.spec, i.value.trim()]));
    const r1 = await sb.from("clients").update(specs).eq("id", c.id);
    const { error } = r1.error ? r1 : await sb.from("sourcing").upsert(row);
    if (!r1.error) Object.assign(c, specs);
    $("#srcMsg").textContent = error ? "Couldn't save: " + error.message : "Saved."; if (!error) { toast("Saved everywhere"); const h = $("#sheetBd h1"); if (h) h.textContent = wName(s, c); loadAll() }
  }
  $("#saveSrc").onclick = saveSrc;
  $("#sImgGo").onclick = async () => { const u = safeUrl($("#sImg").value); if ($("#sImg").value && !u) { $("#srcMsg").textContent = "Use a link that starts with https://"; return } const { error } = await sb.from("sourcing").upsert({ client_id: c.id, image_url: u || null }); if (error) { $("#srcMsg").textContent = "Couldn't save: " + error.message; return } s.image_url = u; await loadSourcing(); openSource(clients.find(x => x.id === c.id)) };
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
if ($("#sgrid")) $("#sgrid").addEventListener("click", e => { const c = e.target.closest("[data-sid]"); if (!c) return; if (srcSel) { srcSel.toggle(c.dataset.sid); return } openSource(clients.find(x => x.id === c.dataset.sid)) });
["#sq", "#sOwn"].forEach(s => $(s) && $(s).addEventListener("input", renderSource));

/* ---------- Stock: watches we own or hold on consignment ---------- */
let stock = [];
const SSTAGES = ["Intake", "Listed", "Pending", "Sold", "Paid out"];
const SITES = [["website", "Website"], ["chrono24", "Chrono24"], ["ebay", "eBay"], ["grailzee", "Grailzee"], ["instagram", "Instagram"]];
let stockF = "mine";
const otherName = () => me?.display === "Arturo" ? "Alexander" : "Arturo";
const KINDL = { owned: "Owned", consigned: "Consignment", on_call: "On call" };
const ownedLike = w => w.kind !== "consigned";
const stagesFor = w => w.kind === "consigned" ? SSTAGES : SSTAGES.slice(0, 4);
const isDone = w => w.status === "Returned" || (w.kind === "consigned" ? w.status === "Paid out" : w.status === "Sold");
const cById = id => clients.find(x => x.id === id);
function econ(w) {
  const p = num(w.sold_price) || num(w.price);
  if (w.kind === "consigned") { const fee = p * (num(w.commission_pct) || 10) / 100; return { p, ours: fee, payout: p - fee } }
  const cost = num(w.cost); return { p, ours: p && cost ? p - cost : 0, cost };
}
function termInfo(w) {
  if (w.kind !== "consigned" || !w.term_start || ["Sold", "Paid out", "Returned"].includes(w.status)) return "";
  const start = Date.parse(w.term_start + "T12:00:00"), days = num(w.term_days) || 60, left = Math.ceil((start + days * 864e5 - Date.now()) / 864e5);
  return left < 0 ? `Term ended ${-left}d ago` : `${left} of ${days} days left`;
}
async function loadStock() {
  const { data, error } = await sb.from("stock").select("*").order("created_at", { ascending: false });
  if (error) return;
  stock = data;
  const need = data.filter(r => r.photo_path && !photoUrls.has(r.photo_path)).map(r => r.photo_path);
  if (need.length) { const { data: urls } = await sb.storage.from("watch-photos").createSignedUrls(need, 3600); (urls || []).forEach(u => u.signedUrl && photoUrls.set(u.path, u.signedUrl)) }
  renderStock();
}
function stockRows() {
  const q = ($("#kq").value || "").toLowerCase().trim();
  const meN = me?.display || "Alexander";
  const inBucket = w => stockF === "done" ? isDone(w) : isDone(w) ? false
    : stockF === "mine" ? w.kind === "owned" && w.owner === meN
    : stockF === "other" ? w.kind === "owned" && w.owner === otherName()
    : stockF === "oncall" ? w.kind === "on_call"
    : stockF === "joint" ? (w.kind === "owned" && (w.owner || "Joint") === "Joint") || w.kind === "consigned" : true;
  return stock.filter(w => inBucket(w)
    && (!q || [w.brand_model, w.reference, w.serial, w.dealer, cById(w.consignor_id) && name(cById(w.consignor_id)), cById(w.buyer_id) && name(cById(w.buyer_id))].join(" ").toLowerCase().includes(q)));
}
function renderStock() { renderHome();
  if (!$("#kgrid")) return;
  const ob = $('#kF [data-f="other"]'); if (ob) ob.textContent = otherName() + "'s";
  const rows = stockRows(), live = stock.filter(w => !isDone(w));
  const val = live.reduce((a, w) => a + (num(w.price) || 0), 0), ours = live.reduce((a, w) => a + econ(w).ours, 0);
  $("#kTot").innerHTML = live.length ? `${live.length} for sale · <b class="s">${money(val)}</b> listed · <b class="s">${money(ours)}</b> to us` : "";
  $("#kgrid").innerHTML = rows.length ? rows.map(w => {
    const st = stagesFor(w), i = Math.max(0, st.indexOf(w.status)), done = w.status === "Returned" ? 0 : i + 1, e = econ(w), cons = cById(w.consignor_id), ti = termInfo(w);
    const img = cardImg(w, { watch_requested: w.brand_model }, w.reference);
    const who = w.kind === "consigned" ? `Consigned${cons ? " · " + name(cons) : ""}` : w.kind === "on_call" ? `On call${w.dealer ? " · " + w.dealer : ""}` : (w.owner && w.owner !== "Joint" ? (w.owner === me?.display ? "Mine" : w.owner + "'s") : "Joint stock");
    const xs = expFor(w.id), net = e.ours ? e.ours - (w.kind === "consigned" ? 0 : xs) : 0;
    const sites = SITES.filter(([k]) => w.listings?.[k]).map(([, l]) => l).join(", ");
    return `<div class="sc" data-kid="${w.id}"><div class="sc-img">${img}${w.reference ? `<span class="tag">${esc(w.reference)}</span>` : ""}<span class="tag k ${w.kind}">${KINDL[w.kind] || "Owned"}</span></div><div class="sc-b"><div class="who">${esc(who)}${w.price ? ` · <span class="s">${money(w.price)}</span>` : ""}</div><div class="what">${esc(w.brand_model || "Untitled watch")}</div><div class="stp${isDone(w) ? " ok" : ""}">${esc(w.status === "Returned" ? "Returned to consignor" : `${w.status}${sites && ["Listed", "Pending"].includes(w.status) ? " · " + sites : ""}`)}</div><div class="prog"><i style="width:${done / st.length * 100}%"></i></div><div class="small muted">${e.ours ? (w.kind === "consigned" ? "Commission " : "Profit ") + `<span class="s">${money(w.kind === "consigned" ? e.ours : net)}</span>${xs && w.kind !== "consigned" ? " after " + money(xs) + " costs" : ""}` : (ownedLike(w) ? (w.kind === "on_call" ? "Add dealer price to see profit" : "Add cost to see profit") : "Add a price")}${ti ? " · " + esc(ti) : ""}</div></div></div>`;
  }).join("") : "";
  const src = stockF === "oncall" ? clients.filter(c => c.status === "Sourcing" && (!($("#kq").value || "").trim() || [name(c), c.watch_requested, c.watch_name, c.reference].join(" ").toLowerCase().includes($("#kq").value.toLowerCase().trim()))) : [];
  if (src.length) $("#kgrid").innerHTML += src.map(c => { const s = sourcing.get(c.id) || { steps: {} }, done = STEPS.filter(([k]) => s.steps[k]).length, ref = wRef(s, c), v = value(c);
    const picked = srcSel && srcSel.has(c.id); return `<div class="sc${srcSel ? " picking" : ""}${picked ? " picked" : ""}" data-sid="${c.id}"><div class="sc-img">${cardImg(s, c, ref)}${srcSel ? `<span class="pick" aria-hidden="true">${picked ? srcSel.order(c.id) : ""}</span>` : ""}${ref ? `<span class="tag">${esc(ref)}</span>` : ""}<span class="tag k sourcing">Sourcing</span></div><div class="sc-b"><div class="who">For ${esc(name(c))}${v.v ? ` · <span class="s">${money(v.v)}</span>` : ""}</div><div class="what">${esc(wName(s, c))}</div><div class="stp${done === STEPS.length ? " ok" : ""}">${done ? `Step ${done} of ${STEPS.length}` : "Not started"}</div><div class="prog"><i style="width:${done / STEPS.length * 100}%"></i></div><div class="small muted">Client sourcing request</div></div></div>` }).join("");
  const sb2 = $("#sSel"); if (sb2) sb2.hidden = stockF !== "oncall" || (!src.length && !srcSel);
  if (!rows.length && !src.length) $("#kgrid").innerHTML = `<div class="empty">${!stock.length && stockF !== "oncall" ? "No watches yet. Tap + to add one." : stockF === "oncall" ? "Nothing on call. Add a dealer watch with +, or move a client to Sourcing." : "Nothing here."}</div>`;
}
function openStock(w) {
  const isNew = !w; w = w || { kind: stockF === "oncall" ? "on_call" : "owned", owner: stockF === "mine" ? (me?.display || "Joint") : stockF === "other" ? otherName() : "Joint", dealer: "", status: "Intake", status_dates: {}, listings: {}, commission_pct: 10, term_days: 60, contract_status: "Not sent" };
  const d = JSON.parse(JSON.stringify(w)); d.listings = d.listings || {}; d.status_dates = d.status_dates || {};
  const opts = (sel) => `<option value="">— none —</option>` + [...clients].sort((a, b) => name(a).localeCompare(name(b))).map(c => `<option value="${c.id}" ${c.id === sel ? "selected" : ""}>${esc(name(c))}${c.email ? " · " + esc(c.email) : ""}</option>`).join("");
  const draw = () => {
    const st = stagesFor(d), e = econ(d);
    $("#sheetBd").innerHTML = `<div class="row sbar"><button class="tbtn" id="kClose">Close</button><span style="flex:1"></span><button class="btn pill" id="kSave">Save</button></div>
    <h1 style="margin:14px 0 2px">${esc(d.brand_model || (isNew ? "Add a watch" : "Untitled watch"))}</h1><p class="muted" style="margin:0">${d.kind === "consigned" ? "Consignment" : d.kind === "on_call" ? "On call" + (d.dealer ? " from " + esc(d.dealer) : "") : (d.owner === "Joint" || !d.owner ? "Joint stock" : esc(d.owner) + "'s stock")}${d.reference ? " · ref. " + esc(d.reference) : ""}</p>
    ${isNew ? "" : `<div class="shero"><div class="sc-img">${cardImg(d, { watch_requested: d.brand_model }, d.reference)}</div></div>
    <details class="amenu"><summary class="btn ghost wide">${d.photo_path || d.image_url ? "Change photo" : "Add photo"}</summary><div class="amenu-b"><label class="mi">Upload a photo<input type="file" accept="image/*" id="kPhoto" hidden></label><div class="mi micol"><span>Paste an image link</span><div class="row"><input id="kImg" type="url" inputmode="url" placeholder="https://…" value="${esc(d.image_url || "")}" style="flex:1"></div></div></div></details><span class="small muted" id="kPhotoMsg"></span>`}
    <div class="segc" id="kKind" style="grid-template-columns:1fr 1fr 1fr;margin-top:14px"><button data-k="owned" class="${d.kind === "owned" ? "on" : ""}">We own it</button><button data-k="on_call" class="${d.kind === "on_call" ? "on" : ""}">On call</button><button data-k="consigned" class="${d.kind === "consigned" ? "on" : ""}">Consignment</button></div>
    ${d.kind === "owned" ? `<label>Whose is it?</label><div class="segc" id="kOwner" style="grid-template-columns:1fr 1fr 1fr"><button data-o="Joint" class="${(d.owner || "Joint") === "Joint" ? "on" : ""}">Joint</button><button data-o="Alexander" class="${d.owner === "Alexander" ? "on" : ""}">${me?.display === "Alexander" ? "Just mine" : "Alexander's"}</button><button data-o="Arturo" class="${d.owner === "Arturo" ? "on" : ""}">${me?.display === "Arturo" ? "Just mine" : "Arturo's"}</button></div><p class="small muted" style="margin:-4px 2px 0">Joint unless it was a personal purchase.</p>` : ""}
    ${d.kind === "on_call" ? `<label for="k_dealer">Dealer</label><input id="k_dealer" data-f="dealer" value="${esc(d.dealer || "")}" placeholder="Who can get it for us">` : ""}
    <div class="sec"><h3>Status</h3><div class="steps">${st.map(s => `<label><input type="radio" name="kst" value="${s}" ${d.status === s ? "checked" : ""}>${esc(s)}<span class="when">${esc((d.status_dates[s] || "").slice(0, 10))}</span></label>`).join("")}${d.kind === "consigned" ? `<label><input type="radio" name="kst" value="Returned" ${d.status === "Returned" ? "checked" : ""}>Returned to consignor<span class="when">${esc((d.status_dates.Returned || "").slice(0, 10))}</span></label>` : ""}</div></div>
    <div class="sec"><h3>Watch</h3><div class="grid2">
      <div style="grid-column:1/-1"><label for="k_brand_model">Brand & model</label><input id="k_brand_model" data-f="brand_model" value="${esc(d.brand_model || "")}" placeholder="Rolex Submariner Date"></div>
      <div><label for="k_reference">Reference</label><input id="k_reference" data-f="reference" value="${esc(d.reference || "")}" placeholder="126610LN"></div>
      <div><label for="k_serial">Serial</label><input id="k_serial" data-f="serial" value="${esc(d.serial || "")}"></div>
      <div><label for="k_year">Year / card date</label><input id="k_year" data-f="year" value="${esc(d.year || "")}"></div>
      <div><label for="k_set">Box & papers</label><input id="k_set" data-f="set_includes" value="${esc(d.set_includes || "")}" placeholder="Full set"></div>
    </div><label for="k_cond">Condition</label><textarea id="k_cond" data-f="condition" rows="2">${esc(d.condition || "")}</textarea></div>
    <div class="sec"><h3>Money</h3><div class="grid2">
      <div><label for="k_price">Asking price ($)</label><input id="k_price" data-f="price" data-n type="number" inputmode="decimal" class="s" value="${esc(d.price ?? "")}"></div>
      ${ownedLike(d) ? `<div><label for="k_cost">${d.kind === "on_call" ? "Dealer price ($)" : "Our cost ($)"}</label><input id="k_cost" data-f="cost" data-n type="number" inputmode="decimal" class="s" value="${esc(d.cost ?? "")}"></div>` : `<div><label for="k_pct">Commission (%)</label><input id="k_pct" data-f="commission_pct" data-n type="number" inputmode="decimal" value="${esc(d.commission_pct ?? 10)}"></div>`}
    </div><p class="small" id="kMoney" style="margin:8px 0 0"></p></div>
    ${d.kind === "consigned" ? `<div class="sec"><h3>Consignor & contract</h3><label for="k_cons">Consignor</label><select id="k_cons" data-f="consignor_id">${opts(d.consignor_id)}</select>
      <div class="grid2"><div><label for="k_av">Agreed value ($)</label><input id="k_av" data-f="agreed_value" data-n type="number" inputmode="decimal" value="${esc(d.agreed_value ?? "")}"></div>
      <div><label for="k_ts">Received on (term starts)</label><input id="k_ts" data-f="term_start" type="date" value="${esc(d.term_start || "")}"></div>
      <div><label for="k_td">Term (days)</label><input id="k_td" data-f="term_days" data-n type="number" value="${esc(d.term_days ?? 60)}"></div>
      <div><label for="k_cs">Contract</label><select id="k_cs" data-f="contract_status">${["Not sent", "Sent", "Signed"].map(s => `<option ${d.contract_status === s ? "selected" : ""}>${s}</option>`).join("")}</select></div></div>
      <p class="small muted" style="margin:6px 0 0">${esc(termInfo(d) || "Set the date you received the watch to start the 60-day countdown.")}</p></div>` : ""}
    <div class="sec"><h3>Where it's listed</h3>${SITES.map(([k, l]) => `<div class="row" style="align-items:center;gap:8px;margin:6px 0"><label style="min-width:104px;margin:0;display:flex;gap:6px;align-items:center"><input type="checkbox" data-site="${k}" ${d.listings[k] ? "checked" : ""}>${l}</label><input type="url" inputmode="url" data-siteurl="${k}" placeholder="Listing link (optional)" value="${esc(typeof d.listings[k] === "string" ? d.listings[k] : "")}" style="flex:1">${typeof d.listings[k] === "string" && safeUrl(d.listings[k]) ? `<a class="btn ghost" href="${esc(safeUrl(d.listings[k]))}" target="_blank" rel="noopener">Open</a>` : ""}</div>`).join("")}</div>
    <div class="sec"><h3>Sale</h3>${d.buyer_id || d.status === "Sold" || d.status === "Paid out" ? `<p style="margin:0">Sold${d.sold_price ? " for <b class='s'>" + money(d.sold_price) + "</b>" : ""}${d.sold_on ? " on " + esc(d.sold_on) : ""}${cById(d.buyer_id) ? " to <a href='#' id='kBuyer'>" + esc(name(cById(d.buyer_id))) + "</a>" : ""}.</p>${d.kind === "consigned" ? `<p class="small" style="margin:6px 0 0">Consignor payout: <b class="s">${money(econ(d).payout)}</b>${d.paid_out_on ? " · paid " + esc(d.paid_out_on) : " · due within 3 business days of cleared funds"}</p>` : ""}` : `<p class="small muted" style="margin:0 0 8px">When it sells, record the buyer here. They're marked Bought in Clients and the sale is logged on their timeline${d.kind === "consigned" ? " and the consignor's" : ""}.</p>${isNew ? '<p class="small muted">Save the watch first.</p>' : '<button class="btn wide" id="kSell" type="button">Record sale</button>'}`}</div>
    ${isNew ? "" : stockExpHtml(d)}
    <label for="k_notes">Notes</label><textarea id="k_notes" data-f="notes">${esc(d.notes || "")}</textarea>
    ${isNew ? "" : '<button class="btn ghost wide" id="kDel" style="margin-top:14px;color:var(--bad,#B3261E)">Delete watch</button>'}
    <p class="small muted" id="kMsg" style="margin-top:12px"></p>`;
    const showMoney = () => { const e2 = econ(d); $("#kMoney").innerHTML = !e2.p ? '<span class="muted">Add an asking price to see the numbers.</span>' : d.kind === "consigned" ? `Our commission <b class="s">${money(e2.ours)}</b> · consignor gets <b class="s">${money(e2.payout)}</b>` : e2.cost ? `Profit <b class="s">${money(e2.ours)}</b> (${Math.round(e2.ours / e2.p * 100)}%)${d.id && expFor(d.id) ? ` · <b class="s">${money(e2.ours - expFor(d.id))}</b> after ${money(expFor(d.id))} in expenses` : ""}` : '<span class="muted">Add our cost to see profit.</span>' };
    showMoney();
    $("#sheetBd").oninput = e => { const f = e.target.dataset.f; if (f) { d[f] = e.target.dataset.n !== undefined ? (e.target.value === "" ? null : num(e.target.value)) : e.target.value; if (["price", "cost", "commission_pct"].includes(f)) showMoney() } };
    $("#sheetBd").onclick = null;
    $$("#kKind button").forEach(b => b.onclick = () => { collect(); d.kind = b.dataset.k; if (!stagesFor(d).includes(d.status) && d.status !== "Returned") d.status = "Sold"; if (d.kind !== "consigned" && d.status === "Returned") d.status = "Intake"; draw() });
    $$("#kOwner button").forEach(b => b.onclick = () => { collect(); d.owner = b.dataset.o; draw() });
    $$('[name="kst"]').forEach(r => r.onchange = () => { d.status = r.value; if (!d.status_dates[r.value]) d.status_dates[r.value] = today(); if (r.value === "Paid out" && !d.paid_out_on) d.paid_out_on = today(); collect(); draw() });
    $("#kClose").onclick = () => $("#sheet").classList.remove("on");
    $("#kSave").onclick = save;
    if ($("#kDel")) $("#kDel").onclick = async () => { if (!confirm("Delete this watch from Stock?")) return; const { error } = await sb.from("stock").delete().eq("id", d.id); if (error) { $("#kMsg").textContent = "Couldn't delete: " + error.message; return } if (d.photo_path) sb.storage.from("watch-photos").remove([d.photo_path]); $("#sheet").classList.remove("on"); toast("Deleted"); loadStock() };
    if ($("#kBuyer")) $("#kBuyer").onclick = e => { e.preventDefault(); openClient(cById(d.buyer_id)) };
    if ($("#kSell")) $("#kSell").onclick = () => { collect(); sellSheet(d) };
    if ($("#kExp")) $("#kExp").onclick = e => { const r = e.target.closest("[data-xid]"); const back = () => openStock(stock.find(x => x.id === d.id) || d); if (r) expSheet(expenses.find(x => x.id === r.dataset.xid), { back }); else if (e.target.closest("#kExpAdd")) expSheet(null, { stock_id: d.id, back }) };
    if ($("#kPhoto")) $("#kPhoto").onchange = async ev => {
      const f = ev.target.files[0]; if (!f) return; $("#kPhotoMsg").textContent = "Uploading…";
      const blob = await shrink(f), path = `stock/${d.id}/${Date.now()}.jpg`;
      const up = await sb.storage.from("watch-photos").upload(path, blob, { contentType: "image/jpeg" });
      if (up.error) { $("#kPhotoMsg").textContent = "Upload failed: " + up.error.message; return }
      const { error } = await sb.from("stock").update({ photo_path: path }).eq("id", d.id);
      if (error) { $("#kPhotoMsg").textContent = "Couldn't link photo: " + error.message; return }
      if (d.photo_path) sb.storage.from("watch-photos").remove([d.photo_path]);
      d.photo_path = path; await loadStock(); collect(); draw();
    };
  };
  function collect() {
    $$("[data-f]").forEach(i => { const f = i.dataset.f; d[f] = i.dataset.n !== undefined ? (i.value === "" ? null : num(i.value)) : (i.value === "" && ["consignor_id", "term_start"].includes(f) ? null : i.value) });
    $$("[data-site]").forEach(c => { const k = c.dataset.site, u = $(`[data-siteurl="${k}"]`).value.trim(); d.listings[k] = c.checked ? (safeUrl(u) || true) : (safeUrl(u) || false); if (!d.listings[k]) delete d.listings[k] });
    if ($("#kImg")) d.image_url = safeUrl($("#kImg").value) || null;
  }
  async function save() {
    collect();
    if (!d.brand_model.trim()) { $("#kMsg").textContent = "Add the brand and model first."; return }
    if (Object.keys(d.listings).length && d.status === "Intake") { d.status = "Listed"; d.status_dates.Listed = d.status_dates.Listed || today() }
    if (!d.status_dates[d.status]) d.status_dates[d.status] = today();
    const row = { kind: d.kind, status: d.status, status_dates: d.status_dates, brand_model: d.brand_model.trim(), reference: d.reference || "", serial: d.serial || "", year: d.year || "", set_includes: d.set_includes || "", condition: d.condition || "", price: d.price ?? null, cost: ownedLike(d) ? d.cost ?? null : null, owner: d.kind === "owned" ? d.owner || "Joint" : "Joint", dealer: d.kind === "on_call" ? d.dealer || "" : "", consignor_id: d.kind === "consigned" ? d.consignor_id || null : null, commission_pct: d.commission_pct ?? 10, agreed_value: d.agreed_value ?? null, term_start: d.term_start || null, term_days: d.term_days ?? 60, contract_status: d.contract_status || "Not sent", listings: d.listings, image_url: d.image_url || null, notes: d.notes || "", paid_out_on: d.paid_out_on || null };
    const r = isNew ? await sb.from("stock").insert(row).select().single() : await sb.from("stock").update(row).eq("id", d.id).select().single();
    if (r.error) { $("#kMsg").textContent = "Couldn't save: " + r.error.message; return }
    if (d.kind === "consigned" && d.status === "Paid out" && w.status !== "Paid out" && d.consignor_id) await sb.from("timeline").insert({ client_id: d.consignor_id, kind: "Stock", body: `Consignment payout sent for ${d.brand_model}: ${money(econ(d).payout)}` });
    toast("Saved"); await loadStock(); if (isNew) openStock(stock.find(x => x.id === r.data.id)); else { Object.assign(w, r.data); $("#kMsg").textContent = "Saved." }
  }
  $("#sheet").classList.add("on"); draw(); $("#sheetBd").scrollTop = 0;
}
function sellSheet(d) {
  const opts = [...clients].sort((a, b) => name(a).localeCompare(name(b))).map(c => `<option value="${c.id}">${esc(name(c))}${c.email ? " · " + esc(c.email) : ""}</option>`).join("");
  $("#sheetBd").innerHTML = `<div class="row sbar"><button class="tbtn" id="slBack">‹ Back</button><span style="flex:1"></span></div>
  <h1 style="margin:14px 0 4px">Record sale</h1><p class="muted" style="margin:0 0 10px">${esc(d.brand_model)}</p>
  <div class="segc" id="slMode" style="grid-template-columns:1fr 1fr"><button data-m="pick" class="on">Existing client</button><button data-m="new">New buyer</button></div>
  <div id="slPick"><label for="slC">Buyer</label><select id="slC"><option value="">Choose a client…</option>${opts}</select></div>
  <div id="slNew" hidden><div class="grid2"><div><label for="slF">First name</label><input id="slF"></div><div><label for="slL">Last name</label><input id="slL"></div><div><label for="slE">Email</label><input id="slE" type="email"></div><div><label for="slP">Phone</label><input id="slP" type="tel"></div></div></div>
  <div class="grid2"><div><label for="slPr">Sale price ($)</label><input id="slPr" type="number" inputmode="decimal" class="s" value="${esc(d.price ?? "")}"></div><div><label for="slD">Sold on</label><input id="slD" type="date" value="${today()}"></div></div>
  <button class="btn wide" id="slGo" style="margin-top:14px">Mark sold</button><p class="small muted" id="slMsg"></p>`;
  let mode = "pick";
  $$("#slMode button").forEach(b => b.onclick = () => { mode = b.dataset.m; $$("#slMode button").forEach(x => x.classList.toggle("on", x === b)); $("#slPick").hidden = mode !== "pick"; $("#slNew").hidden = mode !== "new" });
  $("#slBack").onclick = () => openStock(stock.find(x => x.id === d.id) || d);
  $("#slGo").onclick = async () => {
    const price = num($("#slPr").value), on = $("#slD").value || today(); let bid = $("#slC").value;
    if (!price) { $("#slMsg").textContent = "Add the sale price."; return }
    $("#slGo").disabled = true;
    if (mode === "new") {
      const f = $("#slF").value.trim(); if (!f) { $("#slMsg").textContent = "Add the buyer's first name."; $("#slGo").disabled = false; return }
      const r = await sb.from("clients").insert({ first_name: f, last_name: $("#slL").value.trim(), email: $("#slE").value.trim(), phone: $("#slP").value.trim(), status: "Bought", owner: /arturo/i.test(me?.email || "") ? "Arturo" : "Alexander", source: "Stock sale" }).select("id").single();
      if (r.error) { $("#slMsg").textContent = "Couldn't add buyer: " + r.error.message; $("#slGo").disabled = false; return } bid = r.data.id;
    }
    if (!bid) { $("#slMsg").textContent = "Choose the buyer."; $("#slGo").disabled = false; return }
    const sd = { ...(d.status_dates || {}), Sold: on };
    const r1 = await sb.from("stock").update({ status: "Sold", status_dates: sd, buyer_id: bid, sold_price: price, sold_on: on }).eq("id", d.id);
    if (r1.error) { $("#slMsg").textContent = "Couldn't save: " + r1.error.message; $("#slGo").disabled = false; return }
    const spec = { status: "Bought", bought_on: on, deal_value: price, watch_name: d.brand_model, reference: d.reference || null, watch_year: d.year || null, set_includes: d.set_includes || null, condition: d.condition || null };
    if (d.serial) spec.serial = d.serial;
    await sb.from("clients").update(spec).eq("id", bid);
    await sb.from("timeline").insert({ client_id: bid, kind: "Stock", body: `Bought ${d.brand_model}${d.reference ? " (" + d.reference + ")" : ""} from our stock for ${money(price)}` });
    if (d.kind === "consigned" && d.consignor_id) await sb.from("timeline").insert({ client_id: d.consignor_id, kind: "Stock", body: `Consigned ${d.brand_model} sold for ${money(price)}. Payout ${money(price * (1 - (num(d.commission_pct) || 10) / 100))} due within 3 business days of cleared funds.` });
    toast("Sale recorded"); await loadAll(); await loadStock(); openStock(stock.find(x => x.id === d.id));
  };
}
$("#kgrid").addEventListener("click", e => { const sc = e.target.closest("[data-sid]"); if (sc) { if (srcSel) { srcSel.toggle(sc.dataset.sid); return } openSource(byId(sc.dataset.sid)); return } if (srcSel) return; const c = e.target.closest("[data-kid]"); if (c) openStock(stock.find(x => x.id === c.dataset.kid)) });
$("#kq").addEventListener("input", renderStock);
$("#kAdd").onclick = () => openStock(null);
$$("#kF button").forEach(b => b.onclick = () => { if (srcSel && b.dataset.f !== "oncall") $("#sSel").click(); stockF = b.dataset.f; $$("#kF button").forEach(x => x.classList.toggle("on", x === b)); renderStock() });

startAuth();

/* ---------- automations: templates, reviews, sourcing updates, Today ---------- */
const REVIEW_URL = "https://www.trustpilot.com/evaluate/aatimetrading.com";
const first = c => (c.first_name || name(c).split(" ")[0] || "there").trim();
const watchOf = c => c.watch_name || c.watch_requested || "watch";
const priceOf = c => { const v = num(c.deal_value) || num(c.budget); return v ? money(v) : "[price]" };
const TPL = [
  { id: "quote", t: "Quote", s: c => `Your quote for the ${watchOf(c)}`, b: c => `Hi ${first(c)}, here's your quote for the ${watchOf(c)}: ${priceOf(c)} all-in, including insured shipping. Let me know if you'd like to move forward and I'll send over the purchase agreement.` },
  { id: "follow", t: "Follow up", s: c => `Following up on the ${watchOf(c)}`, b: c => `Hi ${first(c)}, just checking in on the ${watchOf(c)}. Are you still interested? Happy to get you an updated price.` },
  { id: "found", t: "Watch located", step: "found", s: c => `Found your ${watchOf(c)}`, b: c => `Hi ${first(c)}, I found a ${watchOf(c)} that matches what you're after. Sending photos and details over now.` },
  { id: "paid", t: "Payment received", step: "paid", s: c => `Payment received`, b: c => `Hi ${first(c)}, your payment came through, thank you! I'm securing your ${watchOf(c)} now and will keep you updated every step of the way.` },
  { id: "bought", t: "Watch secured", step: "bought", s: c => `Your ${watchOf(c)} is secured`, b: c => `Good news ${first(c)}, your ${watchOf(c)} is secured. I'll send updates as it moves through authentication and shipping.` },
  { id: "auth", t: "Authenticated", step: "auth", s: c => `Your ${watchOf(c)} passed authentication`, b: c => `Hi ${first(c)}, your ${watchOf(c)} passed third-party authentication. It's being packed up to ship to you next.` },
  { id: "shipped", t: "Shipped", step: "shipped", s: c => `Your ${watchOf(c)} has shipped`, b: c => `Your ${watchOf(c)} just shipped, ${first(c)}! It's fully insured and will need a signature on delivery. Tracking: ` },
  { id: "delivered", t: "Delivered", step: "delivered", s: c => `Enjoy your ${watchOf(c)}`, b: c => `Hope you're loving the ${watchOf(c)}, ${first(c)}! Thank you for trusting us with it. Let me know if you need anything at all.` },
  { id: "c30", t: "1-month check-in", s: c => `How's the ${watchOf(c)}?`, b: c => `Hey ${first(c)}, it's been about a month with your ${watchOf(c)}. How's it wearing? If anything else is on your list, I'm always on the hunt.` },
  { id: "c365", t: "1-year check-in", s: c => `One year with your ${watchOf(c)}`, b: c => `Happy one year with your ${watchOf(c)}, ${first(c)}! If you're thinking about adding to the collection or trading up, let me know.` },
  { id: "bday", t: "Birthday", s: c => `Happy birthday, ${first(c)}`, b: c => `Happy birthday ${first(c)}! Hope it's a great one.` },
];
const smsHref = (c, body) => `sms:${digits(c.phone)}&body=${encodeURIComponent(body)}`;
async function logSent(c, title, how) { await sb.from("timeline").insert({ client_id: c.id, kind: how, body: `${title} (${how.toLowerCase()} template)` }); loadAll() }
async function sendMail(c, subject, text, review) {
  const { data, error } = await sb.functions.invoke("send-email", { body: { client_id: c.id, subject, text, review: !!review } });
  if (error) return error.message || "network error";
  if (data?.error) return { gmail_not_configured: "Gmail isn't connected yet", client_has_no_email: "This client has no email saved", no_trustpilot_address: "Add your Trustpilot address in Settings", send_failed: "Gmail refused it: " + (data.detail || "") }[data.error] || data.error;
  return null;
}
function composeSheet(c) {
  $("#sheetBd").innerHTML = `<div class="row sbar"><button class="tbtn" id="cBack">‹ ${esc(first(c))}</button><span style="flex:1"></span></div>
  <h1 style="margin:14px 0 4px">Email ${esc(first(c))}</h1><p class="small muted" style="margin:0 0 12px">To ${esc(c.email)} · sends from alexander@aatimetrading.com with your signature and is logged on the timeline.</p>
  <label for="cSub">Subject</label><input id="cSub" type="text" value="${esc((c.watch_name || c.watch_requested) ? "Your " + (c.watch_name || c.watch_requested) : "A&A Time Trading")}">
  <label for="cTxt">Message</label><textarea class="tb" id="cTxt" rows="8">${esc(`Hi ${first(c)},\n\n`)}</textarea>
  <button class="btn wide" id="cSend">Send email</button>`;
  $("#sheet").classList.add("on"); $("#sheetBd").scrollTop = 0; $("#sheetBd").oninput = null; $("#sheetBd").onclick = null;
  $("#cBack").onclick = () => openClient(byId(c.id) || c);
  const t = $("#cTxt"); t.focus(); t.setSelectionRange(t.value.length, t.value.length);
  $("#cSend").onclick = async () => {
    const sub = $("#cSub").value.trim(), txt = t.value.trim(), b = $("#cSend");
    if (!sub || !txt) { toast("Add a subject and a message"); return }
    b.disabled = true; b.textContent = "Sending…";
    const err = await sendMail(c, sub, txt, false); b.disabled = false;
    if (err) { b.textContent = "Send email"; toast("Couldn't send: " + err); return }
    b.textContent = "Sent ✓"; toast(`✓ Emailed ${first(c)} from alexander@aatimetrading.com`);
    await sb.from("timeline").insert({ client_id: c.id, kind: "Email", body: `Emailed: ${sub}` }); await loadAll(); openClient(byId(c.id) || c);
  };
}
let tplSeq = 0;
function sendBtns(c, tp) {
  const id = "tx" + (++tplSeq);
  return `<textarea class="tb" id="${id}" data-tsub="${esc(tp.s(c))}" data-ttitle="${esc(tp.t)}" rows="4">${esc(tp.b(c))}</textarea><div class="tsend">${c.phone ? `<button type="button" class="btn ghost" data-sms="${id}">Text</button>` : ""}${c.email ? `<button type="button" class="btn ghost" data-mail="${id}">Send email</button>` : ""}${!c.phone && !c.email ? '<span class="small muted">Add a phone or email to send.</span>' : ""}</div>`;
}
function bindLog(c) {
  $$("#sheetBd [data-sms]").forEach(b => b.onclick = () => { const t = $("#" + b.dataset.sms); location.href = smsHref(c, t.value); setTimeout(() => logSent(c, t.dataset.ttitle, "Text"), 400) });
  $$("#sheetBd [data-mail]").forEach(b => b.onclick = async () => {
    const t = $("#" + b.dataset.mail); b.disabled = true; const old = b.textContent; b.textContent = "Sending…";
    const err = await sendMail(c, t.dataset.tsub, t.value, false); b.disabled = false;
    if (err) { b.textContent = old; toast("Couldn't send: " + err); return }
    b.textContent = "Sent ✓"; toast(`✓ Emailed ${first(c)} from alexander@aatimetrading.com`); logSent(c, t.dataset.ttitle, "Email");
  });
}
function tplSheet(c) {
  $("#sheetBd").innerHTML = `<div class="row sbar"><button class="tbtn" id="tBack">‹ ${esc(first(c))}</button><span style="flex:1"></span></div>
  <h1 style="margin:14px 0 4px">Templates</h1><p class="small muted" style="margin:0 0 12px">Edit if you like. Email sends straight from alexander@aatimetrading.com; Text opens Messages. Both are logged on ${esc(first(c))}'s timeline.</p>
  <div class="tpls">${TPL.map(tp => `<details class="grp tpl"><summary>${esc(tp.t)}</summary>${sendBtns(c, tp)}</details>`).join("")}</div>`;
  $("#sheet").classList.add("on"); $("#sheetBd").scrollTop = 0; $("#sheetBd").oninput = null; $("#sheetBd").onclick = null;
  $("#tBack").onclick = () => openClient(byId(c.id) || c); bindLog(c);
}
function reviewSheet(c, auto) {
  const bcc = settings.trustpilot_bcc, msg = `Hi ${first(c)}, thank you again for trusting us with your ${watchOf(c)}. You'll get a short email from Trustpilot asking about your experience. If you have a minute, an honest review there would mean a lot to a small business like ours.`;
  const sms = `Hi ${first(c)}, thank you again for trusting us with your ${watchOf(c)}! If you have a minute, an honest review would mean a lot to us: ${REVIEW_URL}`;
  $("#sheetBd").innerHTML = `<div class="row sbar"><button class="tbtn" id="rClose">${auto ? "Not now" : "‹ Back"}</button><span style="flex:1"></span></div>
  <div class="chead"><span class="av big a1">★</span><h1>${auto ? `${esc(first(c))} bought!` : "Ask for a review"}</h1><p class="cw">${auto ? "Send a Trustpilot review request now?" : esc(name(c))}${c.review_requested_at ? `<br><span>Last asked ${esc(ago(Date.parse(c.review_requested_at)).toLowerCase())}</span>` : ""}</p></div>
  ${c.email && bcc ? `<label for="rTxt">Email to ${esc(c.email)}</label><textarea class="tb" id="rTxt" rows="5">${esc(msg)}</textarea><button class="btn wide" id="rMail">Send Trustpilot invite</button><p class="small muted" style="margin:6px 2px 0">Sends from alexander@aatimetrading.com with your Trustpilot invite address in BCC. Trustpilot then emails ${esc(first(c))} a verified review invitation.</p>` : `<p class="small muted">${!c.email ? "Add an email to send the official Trustpilot invite." : "Add your Trustpilot invite address in Settings (Card tab) to send official invites."}</p>`}
  ${c.phone ? `<a class="btn ghost wide" id="rSms" href="${esc(smsHref(c, sms))}">Text the review link (no email)</a>` : ""}
  <p class="small muted" style="margin:14px 2px 0">Trustpilot's rules: ask every customer the same way, and never offer anything in return for a review.</p>`;
  $("#sheet").classList.add("on"); $("#sheetBd").scrollTop = 0; $("#sheetBd").oninput = null; $("#sheetBd").onclick = null;
  $("#rClose").onclick = () => { if (auto) $("#sheet").classList.remove("on"); else openClient(byId(c.id) || c) };
  const mark = (how, delay = 400) => setTimeout(async () => { await sb.from("clients").update({ review_requested_at: new Date().toISOString() }).eq("id", c.id); await sb.from("timeline").insert({ client_id: c.id, kind: how, body: "Review requested (Trustpilot)" }); toast(how === "Email" ? `✓ Trustpilot invite sent to ${first(c)}` : "✓ Review request logged"); $("#sheet").classList.remove("on"); loadAll() }, delay);
  if ($("#rMail")) $("#rMail").onclick = async () => { const b = $("#rMail"); b.disabled = true; b.textContent = "Sending…"; const err = await sendMail(c, "Thank you from A&A Time Trading", $("#rTxt").value, true); b.disabled = false; if (err) { b.textContent = "Send Trustpilot invite"; toast("Couldn't send: " + err); return } b.textContent = "Sent ✓"; mark("Email", 0) };
  if ($("#rSms")) $("#rSms").onclick = () => mark("Text");
}
function stepPrompt(c, step) {
  const box = $("#stepPrompt"); if (!box) return; const tp = step && TPL.find(t => t.step === step);
  if (!tp || (!c.phone && !c.email)) { box.innerHTML = ""; return }
  box.innerHTML = `<div class="sprompt"><b>Send ${esc(first(c))} an update?</b>${sendBtns(c, tp)}</div>`; bindLog(c);
}
function bdayNext(t) {
  const s = String(t || "").trim(); if (!s) return null; const y = new Date().getFullYear(); let m, d;
  let r = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/) || null; if (r) { m = +r[2]; d = +r[3] }
  else if ((r = s.match(/^(\d{1,2})[\/.-](\d{1,2})/))) { m = +r[1]; d = +r[2] }
  else { const p = Date.parse(s.replace(/,?\s*\d{4}$/, "") + " " + y); if (isNaN(p)) return null; const x = new Date(p); m = x.getMonth() + 1; d = x.getDate() }
  if (!m || !d || m > 12 || d > 31) return null;
  const now = new Date(); now.setHours(0, 0, 0, 0); let n = new Date(y, m - 1, d); if (n < now) n = new Date(y + 1, m - 1, d); return n;
}
const sentThis = (c, re, since) => tlOf(c).some(x => re.test(x.body || "") && (!since || (dval(x.happened_on) || 0) >= since));
function todayItems() {
  const out = [], day = 864e5, now = Date.now();
  for (const c of clients) {
    const b = dval(c.bought_on);
    if (c.status === "Bought" && b && !c.review_requested_at && now - b < 90 * day) out.push({ c, k: "review", t: `Ask ${first(c)} for a review`, s: `Bought ${ago(b).toLowerCase()}` });
    if (b && now - b >= 30 * day && now - b < 300 * day && !sentThis(c, /1-month check-in/)) out.push({ c, k: "c30", t: `1-month check-in with ${first(c)}`, s: watchOf(c) });
    if (b && now - b >= 365 * day && !sentThis(c, /1-year check-in/)) out.push({ c, k: "c365", t: `1-year check-in with ${first(c)}`, s: watchOf(c) });
    const bd = bdayNext(c.birthday); if (bd && bd - now < 7 * day && !sentThis(c, /Birthday/, now - 30 * day)) out.push({ c, k: "bday", t: `${first(c)}'s birthday`, s: bd.toLocaleDateString("en-US", { month: "short", day: "numeric" }) });
    if (c.status === "Sourcing") { const s = sourcing.get(c.id) || {}, ds = Object.values(s.steps || {}).map(dval).filter(Boolean), lastS = ds.length ? Math.max(...ds) : dval(s.started_at) || lastTouch(c); if (lastS && now - lastS > 5 * day) out.push({ c, k: "stall", t: `${first(c)}'s sourcing has stalled`, s: `No progress in ${Math.floor((now - lastS) / day)} days` }) }
  }
  const t0 = new Date(); t0.setHours(0, 0, 0, 0); const t1 = +t0 + day;
  if (new Date().getDay() === 5) { const wk = weekTotal(); out.push({ c: { id: "xrem", first_name: "" }, k: "xrem", t: "Log this week's expenses", s: wk.n ? `${money(wk.t)} logged since Monday` : "Nothing logged since Monday yet" }) }
  for (const a of appts) { const s = Date.parse(a.starts_at); if (a.status === "Scheduled" && s >= +t0 && s < t1) { const c = byId(a.client_id); out.unshift({ c: c || { id: a.id, first_name: "" }, a, k: "appt", t: apptTitle(a), s: [fmtTime(a.starts_at), ownerName(a.owner_email), a.location].filter(Boolean).join(" · ") }) } }
  return out;
}
function renderToday() {
  const box = $("#today"); if (!box) return; const items = todayItems(), f = clients.filter(needsFollow).length;
  box.innerHTML = items.length || f ? `<h3 class="ghead">Today · ${items.length + (f ? 1 : 0)}</h3><div class="ilist">${f ? `<button class="irow" data-today="follow"><span class="av a1">${f}</span><span class="it"><span class="in"><b>${f} client${f === 1 ? " needs" : "s need"} a follow-up</b></span><span class="is">Due by each stage's follow-up timing</span></span><span class="ia"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2"><path d="m9 6 6 6-6 6"/></svg></span></button>` : ""}${items.map((x, i) => `<button class="irow" data-ti="${i}"><span class="av ${x.k === "review" ? "a1" : x.k === "stall" ? "a3" : avClass(x.c)}">${x.k === "review" ? "★" : x.k === "bday" ? "🎂" : x.k === "appt" ? "🗓" : x.k === "xrem" ? "🧾" : esc(initials(x.c))}</span><span class="it"><span class="in"><b>${esc(x.t)}</b></span><span class="is">${esc(x.s)}</span></span><span class="ia">${x.k === "stall" || x.k === "appt" || x.k === "xrem" ? "Open" : "Send"}</span></button>`).join("")}</div><h3 class="ghead">All clients</h3>` : "";
  box.onclick = e => {
    if (e.target.closest("[data-today=follow]")) { $("#followBtn").click(); return }
    const r = e.target.closest("[data-ti]"); if (!r) return; const x = items[+r.dataset.ti];
    if (x.k === "xrem") location.hash = "expenses"; else if (x.k === "appt") apptSheet({ appt: x.a }); else if (x.k === "review") reviewSheet(x.c); else if (x.k === "stall") openSource(x.c); else { tplSheet(x.c); setTimeout(() => { const d = $$("#sheetBd details.tpl")[TPL.findIndex(t => t.id === x.k)]; if (d) { d.open = true; d.scrollIntoView({ block: "center" }) } }, 60) }
  };
}
function renderSettings() {
  const box = $("#settings"); if (!box) return; if (box.dataset.ready) { const i = $("#setBcc"); if (i && document.activeElement !== i) i.value = settings.trustpilot_bcc || ""; return } box.dataset.ready = 1;
  box.innerHTML = `<p class="small muted" style="margin:0 0 10px;font-variant-numeric:tabular-nums">Display: ${esc(window.__vp || "")}</p><h3>Settings</h3><label for="setBcc">Trustpilot invite address (BCC)</label><div class="row"><input id="setBcc" type="email" value="${esc(settings.trustpilot_bcc || "")}" style="flex:1"><button class="btn ghost" id="setSave">Save</button></div><p class="small muted" style="margin:6px 0 0">Shopify syncs automatically every night at 3am. Your morning email arrives around 7:30am.</p><button class="btn ghost wide" id="digTest">Send me today's email now</button><div id="pushBox"></div>`; renderPush();
  $("#digTest").onclick = async () => { const b = $("#digTest"); b.disabled = true; b.textContent = "Sending…"; const { data, error } = await sb.functions.invoke("daily-digest"); b.disabled = false; b.textContent = "Send me today's email now"; toast(error ? "Couldn't send: " + error.message : data?.error === "gmail_not_configured" ? "Add the Gmail secrets in Supabase first" : data?.error ? "Couldn't send: " + (data.detail || data.error) : `✓ Sent (${data.items} items)`) };
  $("#setSave").onclick = async () => { const v = $("#setBcc").value.trim(); const { error } = await sb.from("app_settings").upsert({ key: "trustpilot_bcc", value: v, updated_at: new Date().toISOString() }); if (error) toast("Couldn't save: " + error.message); else { settings.trustpilot_bcc = v; toast("✓ Settings saved") } };
}

/* ---------- purchase agreement PDF ---------- */
const loadScript = src => new Promise((res, rej) => { if (document.querySelector(`script[data-src="${src}"]`)) return res(); const s = document.createElement("script"); s.src = src; s.dataset.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s) });
async function agreementLibs() { await loadScript("vendor/pdfmake.min.js"); await loadScript("vendor/pdf_times.js"); await loadScript("agreement.js?v=1") }
const usd = n => "$" + (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function agreementFill(c, kind) {
  const d = new Date(), wn = String(c.watch_name || "").trim(), brand = (wn.match(/^(Rolex|Patek Philippe|Audemars Piguet|Omega|Cartier|Tudor|Vacheron Constantin|Richard Mille|Panerai|Breitling|IWC|Jaeger-LeCoultre)\b/i) || ["Rolex"])[0];
  const price = num(c.deal_value), auth = num(c.auth_fee), sur = kind === "card" ? Math.round(price * 0.035 * 100) / 100 : 0;
  const full = /full set|box (and|&) papers|complete/i.test(c.set_includes || "");
  const f = {
    t_agreement_no: `AA-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${initials(c)}`,
    t_date: d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }),
    t_buyer_name: name(c), t_buyer_email: c.email || "", t_buyer_phone: c.phone || "", t_billing_address: c.billing_address || "", t_shipping_address: c.shipping_address || (c.billing_address ? "Same as billing address" : ""), t_business: "No",
    t_brand: brand, t_model: wn.replace(new RegExp("^" + brand + "\\s*", "i"), "") || c.watch_requested || "", t_reference: c.reference || "", t_serial: c.serial || "", t_year: c.watch_year || "", t_card_date: c.card_date || "",
    t_dial: c.dial_color || "", t_bezel: c.bezel || "", t_bracelet: c.bracelet || "", t_condition: c.condition || "",
    t_price: price ? usd(price) : "", t_auth_fee: auth ? usd(auth) : "$0.00 (not elected)", t_shipping: "Included in watch price",
    t_aa_title: "Co-Founder", t_buyer_title: "Individual",
  };
  if (full) Object.assign(f, { t_inc_inner: "Y", t_inc_outer: "Y", t_inc_card: "Y", t_inc_booklets: "Y" });
  if (c.set_includes) f.t_inc_other = c.set_includes;
  if (auth) f.t_inc_coa = "Y" + (c.auth_center ? ` (from ${c.auth_center}, Section 7)` : " (Section 7)");
  if (kind === "card") f.t_surcharge = price ? usd(sur) + " (3.5%)" : "";
  if (price) f.t_total = usd(price + auth + sur);
  if (auth && c.auth_center) {
    f.__election = `Buyer has elected to have the Watch examined by an independent authentication center before delivery. The authentication center is ${c.auth_center}. The cost is included in the Purchase Price, the Watch ships from the center directly to Buyer with the center’s certificate, and delivery will take approximately three (3) to four (4) additional business days.`;
    f.__authfail = `If ${c.auth_center} does not authenticate the Watch, Seller will not deliver it, and Buyer may choose either a replacement watch matching Section 2 or a full refund of all amounts paid under this Agreement. This remedy applies only to the authentication center’s determination; it does not create a right to return the Watch for any other reason.`;
  }
  return f;
}
function agreementSheet(c) {
  let kind = c.pay_method === "Card" ? "card" : "wire", blob = null;
  const need = [["email", "Email"], ["phone", "Phone"], ["billing_address", "Billing address"], ["watch_name", "Watch name"], ["reference", "Reference"], ["deal_value", "Deal value"]].filter(([k]) => !c[k]).map(([, l]) => l);
  $("#sheetBd").innerHTML = `<div class="row sbar"><button class="tbtn" id="agBack">‹ ${esc(first(c))}</button><span style="flex:1"></span></div>
  <h1 style="margin:14px 0 4px">Purchase agreement</h1><p class="small muted" style="margin:0 0 12px">Built from ${esc(first(c))}'s details as a PDF. Signature, initial and date spots are tagged so DocuSign can place fields.</p>
  <div class="segc" id="agKind"><button data-k="wire" class="${kind === "wire" ? "on" : ""}">Wire</button><button data-k="card" class="${kind === "card" ? "on" : ""}">Credit card</button></div>
  ${need.length ? `<div class="banner">Missing: ${esc(need.join(", "))}. You can still make it and fill these in DocuSign, or add them in the client's Agreement and Watch sections first.</div>` : ""}
  <button class="btn wide" id="agMake">Create PDF</button>
  <div id="agOut"></div>`;
  $("#sheet").classList.add("on"); $("#sheetBd").scrollTop = 0; $("#sheetBd").oninput = null; $("#sheetBd").onclick = null;
  $("#agBack").onclick = () => openClient(byId(c.id) || c);
  $("#agKind").onclick = e => { const b = e.target.closest("[data-k]"); if (!b || !b.dataset.k) return; kind = b.dataset.k; $$("#agKind button").forEach(x => x.classList.toggle("on", x === b)); $("#agOut").innerHTML = ""; blob = null };
  $("#agMake").onclick = async () => {
    const b = $("#agMake"); b.disabled = true; b.textContent = "Creating…";
    try { await agreementLibs(); blob = await window.AA_AGREEMENT(agreementFill(c, kind), kind) } catch (e) { b.disabled = false; b.textContent = "Create PDF"; toast("Couldn't create the PDF: " + (e.message || e)); return }
    b.disabled = false; b.textContent = "Create again";
    const fname = `AA Purchase Agreement - ${name(c)} - ${kind === "card" ? "Card" : "Wire"}.pdf`, file = new File([blob], fname, { type: "application/pdf" }), url = URL.createObjectURL(blob);
    const canShare = navigator.canShare && navigator.canShare({ files: [file] });
    $("#agOut").innerHTML = `<div class="amenu-b" style="margin-top:12px">${canShare ? `<button class="mi" id="agShare" style="width:100%;border:0;background:none;text-align:left">Send to DocuSign…</button>` : ""}<a class="mi" href="${url}" target="_blank" rel="noopener">Preview PDF</a><a class="mi" href="${url}" download="${esc(fname)}">Download PDF</a><a class="mi" href="https://apps.docusign.com/send/home" target="_blank" rel="noopener">Open DocuSign to upload</a></div><p class="small muted" style="margin:8px 2px 0">${canShare ? "“Send to DocuSign” opens your share sheet. Pick DocuSign, then add recipients and fields." : "Download it, then upload it in DocuSign."} Review every section before sending.</p>`;
    if (canShare) $("#agShare").onclick = () => navigator.share({ files: [file], title: fname }).catch(() => { });
    sb.from("timeline").insert({ client_id: c.id, kind: "Note", body: `Purchase agreement PDF created (${kind === "card" ? "credit card" : "wire"})` }).then(() => loadAll());
  };
}

// Tabs: highlight the tapped tab on touch, before the view switches, so it feels instant
document.querySelectorAll("#tabs a").forEach(a => a.addEventListener("pointerdown", () => document.querySelectorAll("#tabs a").forEach(x => x.classList.toggle("on", x === a)), { passive: true }));

/* ---------- sourcing request: pick watches → one image + copy-paste text ---------- */
(() => {
  const ids = [];
  const sel = { has: id => ids.includes(id), order: id => ids.indexOf(id) + 1, toggle(id) { const i = ids.indexOf(id); i < 0 ? ids.push(id) : ids.splice(i, 1); sync() } };
  function sync() { const n = ids.length; $("#sSelN").textContent = n ? `${n} watch${n > 1 ? "es" : ""} picked` : "Tap watches to pick them"; $("#sMake").disabled = !n; renderStock() }
  function setMode(on) { srcSel = on ? sel : null; if (!on) ids.length = 0; $("#sSel").textContent = on ? "Cancel" : "Select"; $("#sSelBar").hidden = !on; sync() }
  $("#sSel").onclick = () => setMode(!srcSel);
  $("#sMake").onclick = () => { const list = ids.map(id => clients.find(c => c.id === id)).filter(Boolean); if (list.length) requestSheet(list) };
  window.addEventListener("hashchange", () => { if (srcSel && location.hash !== "#stock") setMode(false) });

  const clip = (t, n) => (t = String(t || "").replace(/\s+/g, " ").trim()).length > n ? t.slice(0, n - 1).trimEnd() + "…" : t;
  function info(c) {
    const s = sourcing.get(c.id) || {}, nm = clip(c.watch_name || c.watch_requested || "Watch", 90), ref = wRef(s, c) || "";
    const title = ref && !nm.replace(/\s/g, "").toLowerCase().includes(ref.replace(/\s/g, "").toLowerCase()) ? `${nm} ${ref}` : nm;
    const bits = [c.dial_color && c.dial_color + " dial", c.bezel && c.bezel + " bezel", c.bracelet, c.case_size, c.case_material, c.watch_year, c.condition, c.set_includes].filter(Boolean).map(x => clip(x, 40));
    return { s, nm, ref, title, bits, src: (s.photo_path && photoUrls.get(s.photo_path)) || safeUrl(s.image_url) };
  }
  function buildText(list, o) {
    const lines = list.map(c => { const w = info(c); const parts = [w.title, ...w.bits]; if (o.budget && c.budget) parts.push("target " + clip(c.budget, 30)); return `- ${parts.join(" ")}` });
    return `NTQ EXACT\n${lines.join("\n")}\n\npm me please`;
  }
  async function loadImg(src) {
    if (!src) return null;
    // decode through an <img> rather than createImageBitmap: Safari sometimes hands back a blank bitmap for normal JPEGs
    const decode = blob => new Promise(res => { const u = URL.createObjectURL(blob), i = new Image(); i.onload = () => res(i.naturalWidth ? i : null); i.onerror = () => res(null); i.src = u });
    const bmp = async r => r && r.ok && /^image\//.test(r.headers.get("content-type") || "image/") ? await decode(await r.blob()) : null;
    try { const im = await bmp(await fetch(src, { mode: "cors", referrerPolicy: "no-referrer" })); if (im) return im } catch (e) { }
    // pasted links from other sites usually block this; fetch them through our own server instead
    try {
      const { data: { session } } = await sb.auth.getSession(); if (!session) return null;
      const r = await fetch(`${window.AA_CONFIG.SUPABASE_URL}/functions/v1/img-proxy?url=${encodeURIComponent(src)}`, { headers: { Authorization: "Bearer " + session.access_token, apikey: window.AA_CONFIG.SUPABASE_ANON_KEY } });
      return await bmp(r);
    } catch (e) { return null }
  }

  function fit(x, t, max) { if (x.measureText(t).width <= max) return t; while (t.length > 1 && x.measureText(t + "…").width > max) t = t.slice(0, -1); return t.trimEnd() + "…" }
  // crop away the white/transparent border around a watch photo so the watches sit close together
  function trim(im) {
    const iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height, k = Math.min(1, 360 / Math.max(iw, ih)), w = Math.max(1, Math.round(iw * k)), h = Math.max(1, Math.round(ih * k));
    const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(im, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h).data; let t = h, l = w, r = -1, b = -1;
    for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) { const p = (y * w + i) * 4; if (d[p + 3] > 16 && (d[p] < 236 || d[p + 1] < 236 || d[p + 2] < 236)) { if (y < t) t = y; if (y > b) b = y; if (i < l) l = i; if (i > r) r = i } }
    if (r < 0) return { im, sx: 0, sy: 0, sw: iw, sh: ih };
    const m = 2; l = Math.max(0, l - m); t = Math.max(0, t - m); r = Math.min(w - 1, r + m); b = Math.min(h - 1, b + m);
    return { im, sx: l / k, sy: t / k, sw: (r - l + 1) / k, sh: (b - t + 1) / k };
  }
  async function buildImage(list) {
    // justified rows: every watch in a row is scaled to the same height and packed side by side, so the gaps stay tiny
    const n = list.length, per = n <= 3 ? n : n === 4 ? 2 : n <= 9 ? 3 : 4, W = 1080, pad = 16, gap = 8, inner = W - pad * 2;
    // fresh links for uploaded photos, so a link that expired while the app sat open can't drop a watch
    const paths = list.map(c => (sourcing.get(c.id) || {}).photo_path).filter(Boolean);
    if (paths.length) { try { const { data } = await sb.storage.from("watch-photos").createSignedUrls(paths, 600); (data || []).forEach(u => u.signedUrl && photoUrls.set(u.path, u.signedUrl)) } catch (e) { } }
    const imgs = await Promise.all(list.map(c => loadImg(info(c).src)));
    const items = list.map((c, i) => { const p = imgs[i] ? trim(imgs[i]) : null; return { c, p, a: p ? p.sw / p.sh : .75 } });
    const rows = []; for (let i = 0; i < items.length; i += per) rows.push(items.slice(i, i + per));
    let prevH = Infinity;
    const lay = rows.map(r => { const sumA = r.reduce((t, it) => t + it.a, 0); let h = (inner - gap * (r.length - 1)) / sumA; h = Math.min(h, prevH, 1300); prevH = h; return { r, h, w: sumA * h + gap * (r.length - 1) } });
    const H = Math.round(pad * 2 + lay.reduce((t, l) => t + l.h, 0) + gap * (lay.length - 1));
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H; const x = cv.getContext("2d");
    x.fillStyle = "#FFFFFF"; x.fillRect(0, 0, W, H); x.imageSmoothingQuality = "high";
    const F = "Inter, -apple-system, 'SF Pro Text', system-ui, sans-serif";
    let y = pad;
    lay.forEach(l => {
      let xx = pad + (inner - l.w) / 2;
      l.r.forEach(it => {
        const w = it.a * l.h;
        if (it.p) x.drawImage(it.p.im, it.p.sx, it.p.sy, it.p.sw, it.p.sh, xx, y, w, l.h);
        else { const d = info(it.c); x.fillStyle = "#111"; x.textAlign = "center"; x.font = `700 ${Math.max(20, Math.min(40, w / 7))}px ${F}`; x.fillText(fit(x, d.ref || clip(d.nm, 24), w - 12), xx + w / 2, y + l.h / 2 + 12) }
        xx += w + gap;
      });
      y += l.h + gap;
    });
    return { blob: await new Promise(r => cv.toBlob(r, "image/jpeg", .93)), missing: imgs.filter(m => !m).length };
  }
  async function requestSheet(list) {
    const o = { budget: false };
    $("#sheetBd").innerHTML = `<div class="row sbar"><button class="tbtn" id="rqBack">‹ Sourcing</button><span style="flex:1"></span></div>
    <h1 style="margin:14px 0 4px">Sourcing request</h1><p class="small muted" style="margin:0 0 12px">${list.length} watch${list.length > 1 ? "es" : ""}. No client names are included.</p>
    <div class="rqimg" id="rqImg"><span class="small muted">Making the image…</span></div><p class="small muted" id="rqMiss" style="margin:6px 2px 0"></p>
    <div class="tsend" style="margin:12px 0 18px"><button class="btn" id="rqShareImg" disabled>Share image</button><button class="btn ghost" id="rqSave" type="button">Save to Photos</button></div>
    <label for="rqTxt">Request text</label><textarea id="rqTxt" class="tb" rows="7"></textarea>
    <label class="row small" style="gap:8px;margin:8px 2px 12px;align-items:center"><input type="checkbox" id="rqBudget" style="width:auto"> Include each client's budget as a target</label>
    <div class="tsend"><button class="btn" id="rqCopy">Copy text</button><button class="btn ghost" id="rqBoth" disabled>Share both</button></div>`;
    $("#sheet").classList.add("on"); $("#sheetBd").scrollTop = 0; $("#sheetBd").oninput = null; $("#sheetBd").onclick = null;
    $("#rqBack").onclick = () => { $("#sheet").classList.remove("on"); setMode(false) };
    const txt = () => $("#rqTxt").value; const setTxt = () => { $("#rqTxt").value = buildText(list, o) }; setTxt();
    $("#rqBudget").onchange = e => { o.budget = e.target.checked; setTxt() };
    $("#rqCopy").onclick = async () => { try { await navigator.clipboard.writeText(txt()); toast("Request text copied") } catch (e) { $("#rqTxt").select(); toast("Select all and copy") } };
    let file = null;
    try {
      const { blob, missing } = await buildImage(list), fname = `AA sourcing request ${new Date().toISOString().slice(0, 10)}.jpg`, url = URL.createObjectURL(blob);
      file = new File([blob], fname, { type: "image/jpeg" });
      $("#rqImg").innerHTML = `<img src="${url}" alt="Sourcing request image">`;
      if (missing) $("#rqMiss").textContent = `${missing} watch${missing > 1 ? "es don't" : " doesn't"} have a usable photo, so ${missing > 1 ? "they show" : "it shows"} the reference instead. Uploading a photo of that watch fixes it.`;
      const can = navigator.canShare && navigator.canShare({ files: [file] });
      $("#rqShareImg").disabled = !can; $("#rqBoth").disabled = !can;
      if (!can) $("#rqShareImg").textContent = "Share (not on this device)";
      $("#rqShareImg").onclick = () => navigator.share({ files: [file] }).catch(() => { });
      // iPhone web apps can't write to Photos directly; the share sheet's "Save Image" puts it straight in Photos
      $("#rqSave").onclick = e => { e.preventDefault(); if (can) { toast("Tap “Save Image” to put it in Photos"); navigator.share({ files: [file] }).catch(() => { }) } else { const a = document.createElement("a"); a.href = url; a.download = fname; a.click() } };
      $("#rqBoth").onclick = async () => { try { await navigator.clipboard.writeText(txt()) } catch (e) { } navigator.share({ files: [file], text: txt() }).catch(() => { }); toast("Text copied too, paste it if the app drops it") };
    } catch (e) { $("#rqImg").innerHTML = `<span class="small muted">Couldn't make the image: ${esc(e.message || String(e))}</span>` }
  }
})();

/* ---------- calendar: appointments, birthdays, Google Calendar sync ---------- */
let appts = [], apptT, members = [], gstat = null, calMode = "month", calPast = false, askBook = null;
const KINDS = [["Call", "Call", 30, "Phone or FaceTime"], ["Viewing", "Viewing", 60, "Where you're meeting"], ["Delivery", "Delivery", 60, "Handoff location"], ["Follow-up", "Follow-up", 15, ""]];
const KLONG = { Call: "Call", Viewing: "Viewing", Delivery: "Delivery", "Follow-up": "Follow-up", Other: "Appointment" };
const kdef = k => KINDS.find(x => x[0] === k) || KINDS[0];
const myEmail = () => String(me?.email || "").toLowerCase();
const ownerName = e => (members.find(m => m.email.toLowerCase() === String(e || "").toLowerCase()) || {}).display_name || String(e || "").split("@")[0];
const ownerEmail = dn => ((members.find(m => m.display_name === dn) || {}).email || "").toLowerCase();
const fmtTime = iso => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const fmtDay = d => new Date(d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
const localDate = d => new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const hhmm = d => String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
const durMin = a => Math.round((Date.parse(a.ends_at) - Date.parse(a.starts_at)) / 6e4);
const durLabel = m => m >= 60 ? (m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m / 60} hr`) : `${m} min`;
function apptTitle(a) { if (a.title) return a.title; const c = byId(a.client_id); return c ? `${KLONG[a.kind] || "Appointment"} with ${first(c)}` : (KLONG[a.kind] || "Appointment") }
function dayLabel(t) { const d = new Date(t); d.setHours(0, 0, 0, 0); const n = new Date(); n.setHours(0, 0, 0, 0); const diff = Math.round((d - n) / 864e5); return diff === 0 ? "Today" : diff === 1 ? "Tomorrow" : diff === -1 ? "Yesterday" : d.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", ...(d.getFullYear() !== n.getFullYear() ? { year: "numeric" } : {}) }) }
function agoShort(iso) { const m = Math.round((Date.now() - Date.parse(iso)) / 6e4); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} hr ago` : fmtDay(iso) }
async function gcalCall(action, extra = {}) { const { data, error } = await sb.functions.invoke("gcal", { body: { action, ...extra } }); if (error) throw error; return data }
function gcalReturn(g) { setTimeout(() => { toast({ connected: "✓ Google Calendar connected. Your birthdays and appointments are syncing.", denied: "Google access wasn't granted.", expired: "That sign-in link expired. Tap Connect again.", failed: "Couldn't connect Google. Try again.", ads_connected: "✓ Google Ads connected. Ad spend syncs daily.", ads_missing: "Google didn't grant Ads access. Tap Connect Google Ads again and allow it." }[g] || "Google Calendar"); if (me) { gcalStatus(); if (typeof adsStatus === "function") adsStatus() } }, 900) }
async function gcalStatus() { try { gstat = await gcalCall("status") } catch (e) { gstat = null } renderGcalBar() }

async function loadAppts() {
  if (!members.length) { const { data } = await sb.from("members").select("email,display_name"); members = data || []; $("#calOwn").innerHTML = '<option value="">Everyone</option>' + members.map(m => `<option value="${esc(m.email.toLowerCase())}">${esc(m.display_name)}${m.email.toLowerCase() === myEmail() ? " (you)" : ""}</option>`).join("") }
  if (!gstat) gcalStatus();
  const { data, error } = await sb.from("appointments").select("*").gte("starts_at", new Date(Date.now() - 180 * 864e5).toISOString()).order("starts_at");
  if (error) return;
  appts = data || []; renderCal(); renderToday();
  if (openId && $("#cAppts")) { const c = byId(openId); if (c) { $("#cAppts").outerHTML = clientApptsHtml(c); wireClientAppts(c) } }
}

function syncChip(a) { if (a.owner_email !== myEmail()) return ""; if (a.sync_state === "error") return `<span class="chip f" title="${esc(a.sync_error || "")}">Not on Google</span>`; return "" }
function apptRow(a, withDate) {
  const c = byId(a.client_id), when = withDate ? `<b>${esc(new Date(a.starts_at).toLocaleDateString("en-US", { month: "short", day: "numeric" }))}</b><span>${esc(fmtTime(a.starts_at))}</span>` : `<b>${esc(fmtTime(a.starts_at))}</b><span>${esc(durLabel(durMin(a)))}</span>`;
  const sub = [a.title ? (c ? (withDate ? "" : name(c) + " · ") + KLONG[a.kind] : KLONG[a.kind]) : "", ownerName(a.owner_email), a.location].filter(Boolean).join(" · ");
  return `<button class="irow arow ${a.status !== "Scheduled" ? "dim" : ""}" data-appt="${a.id}"><span class="atime">${when}</span><span class="it"><span class="in"><b>${esc(apptTitle(a))}</b>${a.status !== "Scheduled" ? `<span class="chip">${esc(a.status)}</span>` : ""}${a.invite_client ? '<span class="chip mail">Invited</span>' : ""}</span><span class="is">${esc(sub)}</span></span>${syncChip(a)}</button>`;
}
function renderGcalBar() {
  const b = $("#gcalBar"); if (!b) return; const g = gstat;
  if (!g) { b.innerHTML = ""; return }
  if (!g.configured) b.innerHTML = `<div class="gbar"><span class="gdot off"></span><span class="gt"><b>Google Calendar sync isn't on yet</b><span>Booking works now. Sync starts once the Google keys are added in Supabase.</span></span></div>`;
  else if (!g.connected) b.innerHTML = `<div class="gbar"><span class="gdot off"></span><span class="gt"><b>Connect your Google Calendar</b><span>Your appointments and your clients' birthdays sync both ways.</span></span><button class="btn pill" id="gConn">Connect</button></div>`;
  else b.innerHTML = `<div class="gbar"><span class="gdot ${g.last_error ? "bad" : ""}"></span><span class="gt"><b>${g.last_error ? "Google sync needs attention" : "Synced with Google"}</b><span>${esc(g.last_error || [g.google_email, g.last_sync_at && agoShort(g.last_sync_at)].filter(Boolean).join(" · "))}</span></span><button class="ic" id="gSync">Sync</button><button class="ic icon" id="gMenu" aria-label="Google Calendar options"><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg></button></div>`;
  const conn = async () => { try { const d = await gcalCall("start"); if (d?.url) location.href = d.url; else toast(d?.error === "google_not_configured" ? "Add the Google keys in Supabase first" : "Couldn't start: " + (d?.error || "unknown")) } catch (e) { toast("Couldn't reach the server") } };
  if ($("#gConn")) $("#gConn").onclick = conn;
  if ($("#gSync")) $("#gSync").onclick = async e => { const x = e.currentTarget; x.disabled = true; x.textContent = "Syncing…"; try { const r = await gcalCall("sync"); toast(`✓ Synced${r.pulled ? ` · ${r.pulled} change${r.pulled === 1 ? "" : "s"} from Google` : ""}`) } catch (er) { toast("Sync failed") } x.disabled = false; x.textContent = "Sync"; gcalStatus(); loadAppts() };
  if ($("#gMenu")) $("#gMenu").onclick = () => {
    $("#sheetBd").innerHTML = `<h2>Google Calendar</h2><p class="small muted" style="margin:4px 0 0">Connected as ${esc(g.google_email || myEmail())}. Each person connects their own Google account.</p><div class="mlist"><button class="btn ghost" data-g="re">Reconnect</button><button class="btn ghost danger" data-g="off">Disconnect</button><button class="btn ghost" data-g="x">Cancel</button></div>`;
    $("#sheet").classList.add("on"); $("#sheetBd").oninput = null;
    $("#sheetBd").onclick = async e => { const k = e.target.closest("[data-g]")?.dataset.g; if (!k) return; if (k === "x") { $("#sheet").classList.remove("on"); return } if (k === "re") { conn(); return }
      const btn = e.target.closest("[data-g]"); if (!btn.dataset.sure) { btn.dataset.sure = 1; btn.textContent = "Tap again: removes the birthday events and stops syncing"; return }
      btn.disabled = true; try { await gcalCall("disconnect"); toast("Google Calendar disconnected") } catch (er) { toast("Couldn't disconnect") } $("#sheet").classList.remove("on"); gcalStatus(); loadAppts() };
  };
}
function renderCal() {
  const box = $("#calList"); if (!box || !me) return;
  renderGcalBar();
  $("#calTools").style.display = calMode === "bdays" ? "none" : "";
  $("#calPast").style.display = calMode === "agenda" ? "" : "none";
  const mb = $("#calMonth"); if (mb) mb.innerHTML = "";
  if (calMode === "bdays") { box.innerHTML = bdaysHtml(); return }
  if (calMode === "month") { renderMonth(mb, box); return }
  const own = $("#calOwn").value, t0 = new Date(); t0.setHours(0, 0, 0, 0);
  const items = appts.filter(a => a.status !== "Cancelled" && (!own || a.owner_email === own) && (calPast ? Date.parse(a.starts_at) < +t0 : Date.parse(a.ends_at) >= +t0)).map(a => ({ t: Date.parse(a.starts_at), a }));
  if (!calPast) for (const c of clients) { if (own && ownerEmail(c.owner) !== own) continue; const b = bdayNext(c.birthday); if (b && b - t0 < 60 * 864e5) items.push({ t: +b, c }) }
  items.sort((x, y) => (calPast ? y.t - x.t : x.t - y.t) || (x.c ? -1 : 1));
  const groups = new Map(); for (const x of items) { const k = new Date(x.t).toDateString(); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(x) }
  box.innerHTML = items.length ? [...groups.values()].map(g => `<h3 class="ghead">${esc(dayLabel(g[0].t))}</h3><div class="ilist">${g.map(x => x.a ? apptRow(x.a) : `<button class="irow" data-bday="${x.c.id}"><span class="atime"><b class="cake">🎂</b></span><span class="it"><span class="in"><b>${esc(name(x.c))}'s birthday</b></span><span class="is">${esc([x.c.owner, watchOf(x.c) !== "watch" ? watchOf(x.c) : ""].filter(Boolean).join(" · "))}</span></span><span class="ia tint">Send</span></button>`).join("")}</div>`).join("")
    : `<div class="empty">${calPast ? "No past appointments." : "Nothing booked. Tap + to book a call, viewing, delivery or follow-up."}</div>`;
}
function bdaysHtml() {
  const t0 = new Date(); t0.setHours(0, 0, 0, 0);
  const list = clients.map(c => ({ c, b: bdayNext(c.birthday) })).filter(x => x.b).sort((x, y) => x.b - y.b);
  const missing = clients.length - list.length;
  const rows = list.map(({ c, b }) => { const d = Math.round((b - t0) / 864e5); return `<button class="irow" data-bday="${c.id}"><span class="atime"><b>${esc(b.toLocaleDateString("en-US", { month: "short", day: "numeric" }))}</b><span>${d === 0 ? "Today" : d === 1 ? "Tomorrow" : `in ${d} days`}</span></span><span class="it"><span class="in"><b>${esc(name(c))}</b></span><span class="is">${esc(c.owner)}</span></span><span class="ia">${d < 7 ? '<span class="tint">Send</span>' : ""}</span></button>` }).join("");
  return (list.length ? `<div class="ilist">${rows}</div>` : '<div class="empty">No client birthdays saved yet.</div>') + (missing > 0 ? `<p class="small muted" style="margin:12px 4px">${missing} client${missing === 1 ? " doesn't" : "s don't"} have a birthday saved. Add it under Preferences on their profile and it goes on the owner's Google Calendar every year.</p>` : "");
}
function openTpl(c, k) { tplSheet(c); setTimeout(() => { const d = $$("#sheetBd details.tpl")[TPL.findIndex(t => t.id === k)]; if (d) { d.open = true; d.scrollIntoView({ block: "center" }) } }, 60) }

$("#calSeg").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; calMode = b.dataset.m; $$("#calSeg button").forEach(x => x.classList.toggle("on", x === b)); renderCal() });
$("#calOwn").addEventListener("change", renderCal);
$("#calPast").onclick = e => { calPast = !calPast; e.currentTarget.classList.toggle("on", calPast); renderCal() };
$("#calAdd").onclick = () => apptSheet({});
$("#calList").addEventListener("click", e => { const ad = e.target.closest("[data-addday]"); if (ad) { apptSheet({ date: new Date(+ad.dataset.addday) }); return } const fu = e.target.closest("[data-fu]"); if (fu) { const c = byId(fu.dataset.fu); if (c) openClient(c); return } const a = e.target.closest("[data-appt]"); if (a) { apptSheet({ appt: appts.find(x => x.id === a.dataset.appt) }); return } const b = e.target.closest("[data-bday]"); if (b) { const c = byId(b.dataset.bday); if (c) openTpl(c, "bday") } });
addEventListener("hashchange", () => { if (location.hash.startsWith("#calendar") && me) { gcalStatus(); loadAppts() } });


/* ---------- month calendar ---------- */
let calCursor = (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })(), calSel = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d })();
const dkey = d => d.getFullYear() + "-" + d.getMonth() + "-" + d.getDate();
function dayStartFor(day) { const d = new Date(day); d.setHours(0, 0, 0, 0); const t = new Date(); t.setHours(0, 0, 0, 0); if (+d === +t) return defaultStart(); d.setHours(10, 0, 0, 0); return d }
function bdayIn(t, year) { const n = bdayNext(t); return n ? new Date(year, n.getMonth(), n.getDate()) : null }
function followDue(c) { const at = followAt(c); if (!at) return null; const d = new Date(at); d.setHours(0, 0, 0, 0); const t = new Date(); t.setHours(0, 0, 0, 0); return d < t ? t : d }
function monthEvents(from, to) {
  const own = $("#calOwn").value, ev = new Map(), add = (d, x) => { const k = dkey(d); if (!ev.has(k)) ev.set(k, []); ev.get(k).push(x) };
  for (const a of appts) { if (a.status === "Cancelled" || (own && a.owner_email !== own)) continue; const d = new Date(a.starts_at); if (d >= from && d < to) add(d, { k: "appt", t: +d, a }) }
  for (const c of clients) {
    if (own && ownerEmail(c.owner) !== own) continue;
    for (const y of new Set([from.getFullYear(), to.getFullYear()])) { const b = bdayIn(c.birthday, y); if (b && b >= from && b < to) add(b, { k: "bday", t: +b, c }) }
    const f = followDue(c); if (f && f >= from && f < to) add(f, { k: "fu", t: +f, c, late: needsFollow(c) });
  }
  for (const l of ev.values()) l.sort((x, y) => (x.k === "appt" ? 0 : x.k === "fu" ? 1 : 2) - (y.k === "appt" ? 0 : y.k === "fu" ? 1 : 2) || x.t - y.t);
  return ev;
}
function renderMonth(mb, box) {
  const y = calCursor.getFullYear(), m = calCursor.getMonth(), first = new Date(y, m, 1), start = new Date(y, m, 1 - first.getDay());
  const end = new Date(start); end.setDate(start.getDate() + 42);
  const ev = monthEvents(start, end), today = new Date(); today.setHours(0, 0, 0, 0);
  const weeks = Math.ceil((first.getDay() + new Date(y, m + 1, 0).getDate()) / 7);
  let cells = "";
  for (let i = 0; i < weeks * 7; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    const l = ev.get(dkey(d)) || [], cls = ["cd", d.getMonth() !== m && "out", +d === +today && "today", +d === +calSel && "sel"].filter(Boolean).join(" ");
    const marks = l.slice(0, 3).map(x => `<i class="mk ${x.k}${x.late ? " late" : ""}"></i>`).join("") + (l.length > 3 ? `<em>+${l.length - 3}</em>` : "");
    cells += `<button type="button" class="${cls}" data-day="${+d}" aria-label="${esc(d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }))}${l.length ? ", " + l.length + " event" + (l.length > 1 ? "s" : "") : ""}"><span class="dn">${d.getDate()}</span><span class="mks">${marks}</span></button>`;
  }
  mb.innerHTML = `<div class="mcal"><div class="mhead"><button type="button" class="ic icon" data-mv="-1" aria-label="Previous month"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="m15 5-7 7 7 7"/></svg></button><b>${esc(first.toLocaleDateString("en-US", { month: "long", year: "numeric" }))}</b><button type="button" class="ic" data-mv="0">Today</button><button type="button" class="ic icon" data-mv="1" aria-label="Next month"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="m9 5 7 7-7 7"/></svg></button></div><div class="mdow">${["S", "M", "T", "W", "T", "F", "S"].map(x => `<span>${x}</span>`).join("")}</div><div class="mgrid">${cells}</div><div class="mkey"><span><i class="mk appt"></i>Appointment</span><span><i class="mk fu"></i>Follow-up</span><span><i class="mk bday"></i>Birthday</span></div></div>`;
  const l = ev.get(dkey(calSel)) || [];
  box.innerHTML = `<h3 class="ghead">${esc(dayLabel(+calSel))}</h3>${l.length ? `<div class="ilist">${l.map(x => x.k === "appt" ? apptRow(x.a)
    : x.k === "bday" ? `<button class="irow" data-bday="${x.c.id}"><span class="atime"><b class="cake">🎂</b></span><span class="it"><span class="in"><b>${esc(name(x.c))}'s birthday</b></span><span class="is">${esc(x.c.owner || "")}</span></span><span class="ia tint">Send</span></button>`
    : `<button class="irow" data-fu="${x.c.id}"><span class="atime"><b class="fudot">↻</b></span><span class="it"><span class="in"><b>Follow up with ${esc(name(x.c))}</b>${x.late ? '<span class="chip">Overdue</span>' : ""}</span><span class="is">${esc([x.c.status, x.c.owner, watchOf(x.c) !== "watch" ? watchOf(x.c) : ""].filter(Boolean).join(" · "))}</span></span><span class="ia"><span class="fdone ckbtn" role="button" tabindex="0" data-fdone="${x.c.id}" aria-label="Mark ${esc(name(x.c))} as followed up"><i class="ck"></i></span></span></button>`).join("")}</div>` : '<p class="small muted" style="margin:0 4px 10px">Nothing on this day.</p>'}<button type="button" class="btn ghost addday" data-addday="${+calSel}">+ Add on ${esc(calSel.toLocaleDateString("en-US", { month: "short", day: "numeric" }))}</button>`;
}
document.addEventListener("click", e => {
  const mv = e.target.closest("#calMonth [data-mv]"); if (mv) { const n = +mv.dataset.mv; if (!n) { const t = new Date(); t.setHours(0, 0, 0, 0); calSel = t; calCursor = new Date(t.getFullYear(), t.getMonth(), 1) } else calCursor = new Date(calCursor.getFullYear(), calCursor.getMonth() + n, 1); renderCal(); return }
  const c = e.target.closest("#calMonth [data-day]"); if (!c) return;
  const d = new Date(+c.dataset.day);
  if (+d === +calSel) { apptSheet({ date: d }); return }  // second tap on the same day books on it
  calSel = d; if (d.getMonth() !== calCursor.getMonth()) calCursor = new Date(d.getFullYear(), d.getMonth(), 1); renderCal();
});
(() => { let x0 = null, y0 = 0; const el = () => $("#calMonth"); document.addEventListener("touchstart", e => { if (!e.target.closest("#calMonth .mgrid")) { x0 = null; return } x0 = e.touches[0].clientX; y0 = e.touches[0].clientY }, { passive: true }); document.addEventListener("touchend", e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null; if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) { calCursor = new Date(calCursor.getFullYear(), calCursor.getMonth() + (dx < 0 ? 1 : -1), 1); renderCal() } }, { passive: true }) })();

/* client profile: appointments list + "book a follow-up?" after a note */
function clientApptsHtml(c) {
  const now = Date.now(), mine = appts.filter(a => a.client_id === c.id && a.status !== "Cancelled");
  const up = mine.filter(a => Date.parse(a.ends_at) >= now), past = mine.filter(a => Date.parse(a.ends_at) < now).slice(-2).reverse();
  if (!up.length && !past.length) return '<div id="cAppts"></div>';
  return `<div id="cAppts">${up.length ? `<h3 class="ghead">Upcoming</h3><div class="ilist">${up.map(a => apptRow(a, true)).join("")}</div>` : ""}${past.length ? `<h3 class="ghead">Past appointments</h3><div class="ilist">${past.map(a => apptRow(a, true)).join("")}</div>` : ""}</div>`;
}
function wireClientAppts(c) {
  const back = () => openClient(byId(c.id) || c);
  const box = $("#cAppts"); if (box) box.onclick = e => { const r = e.target.closest("[data-appt]"); if (r) apptSheet({ appt: appts.find(x => x.id === r.dataset.appt), back }) };
  const ask = $("#bookAsk"); if (ask) ask.onclick = e => { const b = e.target.closest("[data-bk]"); if (!b) return; if (!b.dataset.bk) { ask.remove(); return } apptSheet({ client: c, kind: b.dataset.bk, back }) };
}
function bookPromptHtml(c) { return `<div class="sprompt" id="bookAsk"><b>Book a follow-up with ${esc(first(c))}?</b><div class="bkrow">${KINDS.map(([k, l]) => `<button type="button" class="btn ghost" data-bk="${k}">${l}</button>`).join("")}</div><button type="button" class="tbtn" data-bk="" style="margin-top:6px">Not now</button></div>` }

/* client list ••• menu */
function clientMenu(c) {
  if (!c) return; const d = digits(c.phone);
  $("#sheetBd").innerHTML = `<h2 style="margin-top:10px">${esc(name(c))}</h2><p class="small muted" style="margin:2px 0 0">${esc([c.status, c.watch_name || c.watch_requested].filter(Boolean).join(" · "))}</p><div class="mlist"><button class="btn" data-a="book">Book appointment</button><button class="btn ghost" data-a="open">Open profile</button>${d ? `<a class="btn ghost" href="sms:${esc(d)}">Text</a><a class="btn ghost" href="tel:${esc(d)}">Call</a>` : ""}${c.email ? '<button class="btn ghost" data-a="mail">Email</button>' : ""}<button class="btn ghost" data-a="x">Cancel</button></div>`;
  $("#sheet").classList.add("on"); $("#sheetBd").oninput = null; $("#sheetBd").scrollTop = 0;
  $("#sheetBd").onclick = e => { const k = e.target.closest("[data-a]")?.dataset.a; if (!k) return; if (k === "x") $("#sheet").classList.remove("on"); else if (k === "open") openClient(c); else if (k === "book") apptSheet({ client: c }); else if (k === "mail") composeSheet(c) };
}

/* book / edit sheet */
function defaultStart() { const d = new Date(); d.setMinutes(0, 0, 0); d.setHours(d.getHours() + 1); if (d.getHours() >= 19 || d.getHours() < 8) { if (d.getHours() >= 19) d.setDate(d.getDate() + 1); d.setHours(10) } return d }
function apptSheet(o = {}) {
  const a = o.appt || null; if (o.appt === undefined && "appt" in o) return;
  if (openId && dirty && !a && o.client) { toast("Save your changes to " + first(o.client) + " first"); return }
  let c = a ? byId(a.client_id) : (o.client || null), noClient = !!(a && !a.client_id);
  const mine = !a || a.owner_email === myEmail();
  let kind = a ? a.kind : (o.kind || "Call"), durTouched = !!a;
  const st = a ? new Date(a.starts_at) : o.date ? dayStartFor(o.date) : defaultStart(), dur = a ? durMin(a) : kdef(kind)[2];
  const DURS = [15, 30, 45, 60, 90, 120, 180]; if (!DURS.includes(dur)) DURS.push(dur), DURS.sort((x, y) => x - y);
  const close = () => { if (o.back) o.back(); else $("#sheet").classList.remove("on") };
  const syncLine = !a ? (gstat?.connected ? "Goes on your Google Calendar with reminders 1 day, 1 hour and 15 minutes before." : gstat?.configured ? "Saved here. Connect Google Calendar on the Calendar tab to sync it." : "")
    : a.owner_email !== myEmail() ? "" : a.sync_state === "synced" && a.google_event_id ? "✓ On your Google Calendar" : a.sync_state === "error" ? "Couldn't sync to Google: " + (a.sync_error || "") : a.sync_state === "local" ? "Not on Google Calendar (not connected)" : "Syncing to Google…";
  $("#sheetBd").innerHTML = `<div class="row sbar"><button class="tbtn" id="apBack">${o.back ? "Back" : "Close"}</button><span style="flex:1"></span>${mine ? `<button class="btn pill" id="apSave">${a ? "Save" : "Book"}</button>` : ""}</div>
  <h2 class="aph">${a ? (mine ? "Appointment" : "Appointment") : "Book an appointment"}</h2>
  ${!mine ? `<p class="small muted" style="margin:4px 0 0">Booked by ${esc(ownerName(a.owner_email))}. Only they can change it.</p>` : ""}
  <fieldset id="apF" class="apf" ${mine ? "" : "disabled"}>
  <label>Client</label><div id="apClient"></div>
  <label>Type</label><div class="segc" id="apKind" style="grid-template-columns:repeat(4,1fr)">${KINDS.map(([k, l]) => `<button type="button" data-kind="${k}" class="${k === kind ? "on" : ""}">${l}</button>`).join("")}</div>
  <div class="grid2"><div><label for="apDate">Date</label><input id="apDate" type="date" value="${localDate(st)}" required></div><div><label for="apTime">Time</label><input id="apTime" type="time" value="${hhmm(st)}" step="300" required></div></div>
  <div class="grid2"><div><label for="apDur">Length</label><select id="apDur">${DURS.map(m => `<option value="${m}" ${m === dur ? "selected" : ""}>${durLabel(m)}</option>`).join("")}</select></div><div><label for="apLoc">Location</label><input id="apLoc" value="${esc(a?.location || "")}" placeholder="${esc(kdef(kind)[3])}" autocomplete="off"></div></div>
  <label for="apTitle">Title <span class="muted">(optional)</span></label><input id="apTitle" value="${esc(a?.title || "")}" autocomplete="off">
  <label for="apNotes">Notes</label><textarea id="apNotes" style="min-height:70px">${esc(a?.notes || "")}</textarea>
  <div id="apInvite"></div>
  </fieldset>
  ${syncLine ? `<p class="small muted" style="margin:12px 2px 0">${esc(syncLine)}</p>` : ""}
  ${a && mine ? `<div class="mlist">${a.status === "Scheduled" ? '<button class="btn ghost" id="apDone">Mark as done</button><button class="btn ghost" id="apCancel">Cancel appointment</button>' : '<button class="btn ghost" id="apReopen">Set back to scheduled</button>'}<button class="btn ghost danger" id="apDel">Delete</button></div>` : ""}
  <p class="small muted" id="apMsg" style="margin-top:12px;text-align:center"></p>`;
  $("#sheet").classList.add("on"); $("#sheetBd").scrollTop = 0; $("#sheetBd").oninput = null; $("#sheetBd").onclick = null;
  const titlePh = () => { $("#apTitle").placeholder = c ? `${KLONG[kind]} with ${first(c)}` : KLONG[kind] };
  const drawInvite = () => {
    const box = $("#apInvite");
    if (!mine) { box.innerHTML = a.invite_client && c?.email ? `<p class="small muted" style="margin:12px 2px 0">Invite sent to ${esc(c.email)}</p>` : ""; return }
    if (!c || !c.email) { box.innerHTML = c && !c.email ? `<p class="small muted" style="margin:12px 2px 0">Add an email to ${esc(first(c))}'s profile to send them a calendar invite.</p>` : ""; return }
    box.innerHTML = `<label class="chk"><input type="checkbox" id="apInv" ${a?.invite_client ? "checked" : ""}><span>Email ${esc(first(c))} a Google Calendar invite<small>${esc(c.email)}${gstat?.connected ? "" : " · needs your Google Calendar connected"}</small></span></label>`;
  };
  const drawClient = () => {
    const box = $("#apClient");
    if (c || noClient) { box.innerHTML = `<div class="pickc">${c ? `<span class="av ${avClass(c)}">${esc(initials(c))}</span><b>${esc(name(c))}</b>` : `<span class="av a5">–</span><b>No client</b>`}${mine ? '<button type="button" class="tbtn" id="apChange">Change</button>' : ""}</div>`; if ($("#apChange")) $("#apChange").onclick = () => { c = null; noClient = false; drawClient(); drawInvite(); titlePh(); setTimeout(() => $("#apQ")?.focus(), 30) }; return }
    box.innerHTML = `<input id="apQ" type="search" placeholder="Search clients" autocomplete="off"><div class="ilist pickl" id="apList"></div>`;
    const list = () => { const q = $("#apQ").value.toLowerCase().trim(); const rs = clients.filter(x => !q || [name(x), x.email, x.phone, x.watch_requested, x.watch_name].join(" ").toLowerCase().includes(q)).sort((x, y) => (lastTouch(y) || 0) - (lastTouch(x) || 0)).slice(0, 8);
      $("#apList").innerHTML = rs.map(x => `<button type="button" class="irow" data-pick="${x.id}"><span class="av ${avClass(x)}">${esc(initials(x))}</span><span class="it"><span class="in"><b>${esc(name(x))}</b></span><span class="is">${esc([x.status, x.watch_name || x.watch_requested].filter(Boolean).join(" · "))}</span></span></button>`).join("") + `<button type="button" class="irow" data-pick=""><span class="av a5">–</span><span class="it"><span class="in"><b>No client</b></span><span class="is">Just for you</span></span></button>` };
    $("#apQ").oninput = list; list();
    $("#apList").onclick = e => { const r = e.target.closest("[data-pick]"); if (!r) return; if (r.dataset.pick) c = byId(r.dataset.pick); else noClient = true; drawClient(); drawInvite(); titlePh() };
  };
  drawClient(); drawInvite(); titlePh();
  $("#apKind").onclick = e => { const b = e.target.closest("[data-kind]"); if (!b || !mine) return; kind = b.dataset.kind; $$("#apKind button").forEach(x => x.classList.toggle("on", x === b)); if (!durTouched) $("#apDur").value = String(kdef(kind)[2]); $("#apLoc").placeholder = kdef(kind)[3]; titlePh() };
  $("#apDur").onchange = () => { durTouched = true };
  $("#apBack").onclick = close;
  const msg = t => { $("#apMsg").textContent = t };
  const push = (id, invited) => gcalCall("push", { id }).then(r => { if (r?.result === "error") toast("Saved, but Google sync failed. It retries every 15 minutes."); else if (r?.result === "synced" && invited) toast("✓ Invite emailed to " + first(c)) }).catch(() => { }).finally(loadAppts);
  if ($("#apSave")) $("#apSave").onclick = async () => {
    const dv = $("#apDate").value, tv = $("#apTime").value; if (!dv || !tv) { msg("Pick a date and time."); return }
    if (!c && !noClient) { msg("Pick a client, or choose No client."); return }
    const [y, mo, d] = dv.split("-").map(Number), [h, mi] = tv.split(":").map(Number), s = new Date(y, mo - 1, d, h, mi), e = new Date(+s + (+$("#apDur").value) * 6e4);
    const inv = !!($("#apInv") && $("#apInv").checked);
    const row = { client_id: c ? c.id : null, kind, title: $("#apTitle").value.trim(), starts_at: s.toISOString(), ends_at: e.toISOString(), location: $("#apLoc").value.trim(), notes: $("#apNotes").value.trim(), invite_client: inv, sync_state: "pending", sync_error: null };
    const btn = $("#apSave"); btn.disabled = true; msg("Saving…");
    const r = a ? await sb.from("appointments").update(row).eq("id", a.id).select().single() : await sb.from("appointments").insert(row).select().single();
    btn.disabled = false;
    if (r.error) { msg("Couldn't save: " + r.error.message); return }
    const i = appts.findIndex(x => x.id === r.data.id); if (i >= 0) appts[i] = r.data; else appts.push(r.data); appts.sort((x, y) => Date.parse(x.starts_at) - Date.parse(y.starts_at));
    if (!a && c) sb.from("timeline").insert({ client_id: c.id, kind: "Appointment", body: `Booked ${KLONG[kind].toLowerCase()}: ${fmtDay(s)}, ${fmtTime(s)}${row.location ? " · " + row.location : ""}`, happened_on: today() }).then(() => loadAll());
    toast(a ? "✓ Appointment updated" : `✓ Booked ${fmtDay(s)}, ${fmtTime(s)}`);
    push(r.data.id, inv && (!a || !a.invite_client || a.starts_at !== row.starts_at));
    renderCal(); renderToday(); close();
  };
  const setStatus = async (status, label) => { const r = await sb.from("appointments").update({ status, sync_state: status === "Done" ? (a.sync_state === "synced" ? "synced" : "pending") : "pending" }).eq("id", a.id).select().single(); if (r.error) { msg("Couldn't update: " + r.error.message); return } const i = appts.findIndex(x => x.id === a.id); if (i >= 0) appts[i] = r.data; toast(label); if (status !== "Done") push(a.id, false); else loadAppts(); renderCal(); close() };
  if ($("#apDone")) $("#apDone").onclick = () => setStatus("Done", "✓ Marked as done");
  if ($("#apReopen")) $("#apReopen").onclick = () => setStatus("Scheduled", "✓ Back on the calendar");
  if ($("#apCancel")) $("#apCancel").onclick = e => { const b = e.currentTarget; if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = a.invite_client ? "Tap again: cancels and emails the client" : "Tap again to cancel"; return } setStatus("Cancelled", "Appointment cancelled") };
  if ($("#apDel")) $("#apDel").onclick = async e => { const b = e.currentTarget; if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = "Tap again to delete"; return } b.disabled = true;
    try { const d = await gcalCall("delete", { id: a.id }); if (d?.error) throw new Error(d.error) } catch (er) { const { error } = await sb.from("appointments").delete().eq("id", a.id); if (error) { msg("Couldn't delete: " + error.message); b.disabled = false; return } }
    appts = appts.filter(x => x.id !== a.id); toast("Appointment deleted"); renderCal(); renderToday(); close(); loadAppts() };
}

/* ---------- expenses: categories, who paid, watch link, receipts, 50/50 tally, ad spend sync ---------- */
let expenses = [], expT, xPeriod = "month", adsStat = null;
const XCATS = [["Labels", "🏷️"], ["Authentication", "🔍"], ["Shipping", "📦"], ["Boxes", "🎁"], ["Tags", "🔖"], ["Booklets", "📘"], ["Links", "🔗"], ["Bracelets", "⌚"], ["Ad spend", "📣"], ["Polishing", "✨"], ["Lunch/dinner", "🍽️"], ["Trips", "✈️"], ["Gas", "⛽"], ["Other", "🧾"]];
const SETTLE = "Settle-up";
const xIcon = c => c === SETTLE ? "🤝" : (XCATS.find(x => x[0] === c) || XCATS[XCATS.length - 1])[1];
const usd2 = n => "$" + (Math.round((+n || 0) * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const SRCL = { meta: "Meta", tiktok: "TikTok", google: "Google" };
const receiptUrls = new Map();
$("#xCat").innerHTML = '<option value="">All categories</option>' + XCATS.map(([c]) => `<option>${esc(c)}</option>`).join("") + `<option>${SETTLE}</option>`;

async function loadExpenses() {
  const { data, error } = await sb.from("expenses").select("*").order("spent_on", { ascending: false }).order("created_at", { ascending: false });
  if (error) return;
  expenses = data || []; renderExpenses(); renderToday(); if (typeof renderStock === "function") renderStock();
}
function expFor(stockId) { return expenses.filter(x => x.stock_id === stockId && x.category !== SETTLE).reduce((a, x) => a + (+x.amount || 0), 0) }
function mondayOf(d = new Date()) { const m = new Date(d); m.setHours(0, 0, 0, 0); m.setDate(m.getDate() - ((m.getDay() + 6) % 7)); return m }
function weekTotal() { const since = localDate(mondayOf()); const w = expenses.filter(x => x.category !== SETTLE && x.spent_on >= since); return { n: w.length, t: w.reduce((a, x) => a + (+x.amount || 0), 0) } }
function balance() { let b = 0; for (const x of expenses) { const s = x.paid_by === "Alexander" ? 1 : -1; if (x.category === SETTLE) b += s * (+x.amount || 0); else if (x.split) b += s * (+x.amount || 0) / 2 } return Math.round(b * 100) / 100 } // + = Arturo owes Alexander
function periodStart() { const n = new Date(); n.setHours(0, 0, 0, 0); if (xPeriod === "week") return localDate(mondayOf()); if (xPeriod === "month") return localDate(new Date(n.getFullYear(), n.getMonth(), 1)); if (xPeriod === "year") return localDate(new Date(n.getFullYear(), 0, 1)); return "" }

function renderExpenses() {
  const list = $("#xList"); if (!list || !me) return;
  const meN = me.display || "Alexander", other = otherName();
  // 50/50 tally (all time)
  const b = balance(), owedToMe = meN === "Alexander" ? b : -b;
  $("#xTally").innerHTML = `<div class="tally"><span class="tl-ic">🤝</span><span class="gt"><b>${Math.abs(b) < 0.01 ? "All square" : owedToMe > 0 ? `${esc(other)} owes you ${usd2(owedToMe)}` : `You owe ${esc(other)} ${usd2(-owedToMe)}`}</b><span>Shared expenses split 50/50</span></span>${Math.abs(b) >= 0.01 ? '<button class="btn pill" id="xSettle">Settle up</button>' : ""}</div>`;
  if ($("#xSettle")) $("#xSettle").onclick = () => settleSheet(b);
  // filtered list
  const since = periodStart(), who = $("#xWho").value, cat = $("#xCat").value;
  const rows = expenses.filter(x => (!since || x.spent_on >= since) && (!who || x.paid_by === who) && (!cat || x.category === cat));
  const real = rows.filter(x => x.category !== SETTLE), tot = real.reduce((a, x) => a + (+x.amount || 0), 0);
  const byCat = new Map(); real.forEach(x => byCat.set(x.category, (byCat.get(x.category) || 0) + (+x.amount || 0)));
  const cats = [...byCat.entries()].sort((a, c) => c[1] - a[1]), mx = cats.length ? cats[0][1] : 1;
  const paid = n => real.filter(x => x.paid_by === n).reduce((a, x) => a + (+x.amount || 0), 0);
  $("#xSum").innerHTML = real.length ? xDash(real, tot, paid, cats) : "";
  const groups = new Map(); rows.forEach(x => { if (!groups.has(x.spent_on)) groups.set(x.spent_on, []); groups.get(x.spent_on).push(x) });
  list.innerHTML = rows.length ? [...groups.entries()].map(([d, xs]) => `<h3 class="ghead">${esc(dayLabel(Date.parse(d + "T12:00:00")))}<span class="gsum">${money(xs.filter(x => x.category !== SETTLE).reduce((a, x) => a + (+x.amount || 0), 0))}</span></h3><div class="ilist">${xs.map(xRow).join("")}</div>`).join("")
    : `<div class="empty">${expenses.length ? "No expenses in this view." : "No expenses yet. Tap + to log labels, shipping, authentication, meals and more."}</div>`;
  renderAdsBar();
}

/* ---------- expenses dashboard: big total, trend bars, who-paid gauge, by category ---------- */
function xSeries(real) {
  const n = new Date(); n.setHours(0, 0, 0, 0); const sum = (a, b) => real.filter(x => x.spent_on >= a && x.spent_on < b).reduce((t, x) => t + (+x.amount || 0), 0);
  const D = d => localDate(d), add = (d, k) => { const x = new Date(d); x.setDate(x.getDate() + k); return x };
  if (xPeriod === "week") { const m = mondayOf(); return [...Array(7)].map((_, k) => { const d = add(m, k); return { l: d.toLocaleDateString("en-US", { weekday: "short" }), v: sum(D(d), D(add(d, 1))), now: +d === +n } }) }
  if (xPeriod === "month") { const days = new Date(n.getFullYear(), n.getMonth() + 1, 0).getDate(); return [...Array(days)].map((_, k) => { const d = new Date(n.getFullYear(), n.getMonth(), k + 1); return { l: k === 0 || (k + 1) % 5 === 0 || +d === +n ? String(k + 1) : "", v: sum(D(d), D(add(d, 1))), now: +d === +n, future: d > n } }) }
  const months = xPeriod === "year" ? n.getMonth() + 1 : 12, y0 = xPeriod === "year" ? new Date(n.getFullYear(), 0, 1) : new Date(n.getFullYear(), n.getMonth() - 11, 1);
  return [...Array(months)].map((_, k) => { const a = new Date(y0.getFullYear(), y0.getMonth() + k, 1), b = new Date(a.getFullYear(), a.getMonth() + 1, 1); return { l: a.toLocaleDateString("en-US", { month: "narrow" }), v: sum(D(a), D(b)), now: a.getMonth() === n.getMonth() && a.getFullYear() === n.getFullYear() } });
}
function bigMoney(v) { const [d, c] = usd2(v).split("."); return `<span class="bigm s">${esc(d)}<small>.${esc(c)}</small></span>` }
function xDash(real, tot, paid, cats) {
  const lbl = { week: "this week", month: "this month", year: "this year", all: "all time" }[xPeriod];
  const ser = xSeries(real), mx = Math.max(1, ...ser.map(x => x.v));
  const bars = `<div class="xbars" style="--n:${ser.length}">${ser.map(x => `<div class="xb${x.now ? " now" : ""}${x.future ? " fut" : ""}"><i style="height:${x.v ? Math.max(4, x.v / mx * 100) : 0}%" title="${esc(money(x.v))}"></i><span>${esc(x.l)}</span></div>`).join("")}</div>`;
  const a = paid("Alexander"), r = paid("Arturo"), both = a + r || 1, pa = a / both * 100;
  const arc = "M 12 62 A 50 50 0 0 1 112 62";
  const gauge = `<svg class="xgauge" viewBox="0 0 124 70" aria-hidden="true"><path d="${arc}" pathLength="100" class="gt0"/><path d="${arc}" pathLength="100" class="ga" style="stroke-dasharray:${pa} 100"/><path d="${arc}" pathLength="100" class="gr" style="stroke-dasharray:0 ${pa} ${100 - pa} 100"/></svg>`;
  const shared = real.filter(x => x.split !== false).length, personal = real.length - shared;
  return `<div class="xcard xhero"><p class="xk">Total spent ${esc(lbl)}</p>${bigMoney(tot)}${bars}</div>
  <h3 class="ghead">Who paid</h3>
  <div class="xcard xwho"><div class="xg">${gauge}<b>${real.length}</b><span>expense${real.length === 1 ? "" : "s"}</span></div>
    <ul class="xleg"><li><i class="ga"></i><b class="s">${usd2(a)}</b><span>Alexander</span></li><li><i class="gr"></i><b class="s">${usd2(r)}</b><span>Arturo</span></li><li><i class="gs"></i><b>${shared}</b><span>Shared 50/50</span></li><li><i class="gp"></i><b>${personal}</b><span>Personal</span></li></ul></div>
  ${cats.length ? `<h3 class="ghead">Spending by category</h3><div class="xcard xbycat">${cats.map(([c, v]) => `<div class="xcat"><span class="xci">${xIcon(c)}</span><span class="xcn"><b>${esc(c)}</b><i><em style="width:${Math.max(3, v / cats[0][1] * 100)}%"></em></i></span><b class="s">${usd2(v)}</b></div>`).join("")}</div>` : ""}`;
}
function xRow(x) {
  const w = x.stock_id && stock.find(s => s.id === x.stock_id);
  const settle = x.category === SETTLE;
  const sub = settle ? `${x.paid_by} paid ${x.paid_by === "Alexander" ? "Arturo" : "Alexander"}` : [x.note, w && (w.brand_model + (w.reference ? " " + w.reference : "")), `${x.paid_by}${x.split ? "" : " · personal"}`].filter(Boolean).join(" · ");
  return `<button class="irow" data-xid="${x.id}"><span class="av xav">${xIcon(x.category)}</span><span class="it"><span class="in"><b>${esc(settle ? "Settled up" : x.category)}</b>${SRCL[x.source] ? `<span class="chip">${SRCL[x.source]} · auto</span>` : ""}${x.receipt_path ? '<span class="chip">Receipt</span>' : ""}</span><span class="is">${esc(sub)}</span></span><span class="ia xamt s">${usd2(x.amount)}</span></button>`;
}
function stockExpHtml(d) {
  const xs = expenses.filter(x => x.stock_id === d.id);
  return `<div class="sec" id="kExp"><h3>Expenses on this watch${xs.length ? ` · ${money(expFor(d.id))}` : ""}</h3>${xs.length ? `<div class="ilist">${xs.map(xRow).join("")}</div>` : '<p class="small muted" style="margin:0 0 8px">Polishing, shipping, authentication, a new bracelet… Linked costs come off this watch\'s profit.</p>'}<button class="btn ghost wide" id="kExpAdd" type="button" style="margin-top:8px">Add expense for this watch</button></div>`;
}

$("#xP").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; xPeriod = b.dataset.p; $$("#xP button").forEach(x => x.classList.toggle("on", x === b)); renderExpenses() });
["#xWho", "#xCat"].forEach(s => $(s).addEventListener("change", renderExpenses));
$("#xAdd").onclick = () => expSheet(null);
$("#xList").addEventListener("click", e => { const r = e.target.closest("[data-xid]"); if (r) expSheet(expenses.find(x => x.id === r.dataset.xid)) });
addEventListener("hashchange", () => { if (location.hash.startsWith("#expenses") && me) adsStatus() });

/* add / edit an expense */
function expSheet(x, o = {}) {
  const isNew = !x;
  const d = x ? { ...x } : { id: crypto.randomUUID(), spent_on: today(), amount: "", category: "", paid_by: me?.display || "Alexander", split: true, stock_id: o.stock_id || null, note: "", receipt_path: null };
  let file = null, removeReceipt = false;
  const close = () => { if (o.back) o.back(); else $("#sheet").classList.remove("on") };
  if (d.category === SETTLE) return settleSheet(balance(), x, o);
  const stockOpts = `<option value="">No watch</option>` + stock.filter(w => !isDone(w) || w.id === d.stock_id).concat(stock.filter(w => isDone(w) && w.id !== d.stock_id).slice(0, 30)).map(w => `<option value="${w.id}" ${w.id === d.stock_id ? "selected" : ""}>${esc(w.brand_model || "Untitled")}${w.reference ? " · " + esc(w.reference) : ""}${isDone(w) ? " (sold)" : ""}</option>`).join("");
  const draw = () => {
    $("#sheetBd").innerHTML = `<div class="row sbar"><button class="tbtn" id="xBack">${o.back ? "Back" : "Close"}</button><span style="flex:1"></span><button class="btn pill" id="xSave">${isNew ? "Add" : "Save"}</button></div>
    <h2 class="aph">${isNew ? "Add an expense" : "Expense"}</h2>
    ${SRCL[d.source] ? `<p class="small muted" style="margin:4px 0 0">Pulled automatically from ${SRCL[d.source]} Ads. The amount updates on its own; you can change who paid and the split.</p>` : ""}
    <div class="xamtbox"><span>$</span><input id="xAmt" type="number" inputmode="decimal" step="0.01" min="0" placeholder="0.00" value="${esc(d.amount)}" ${SRCL[d.source] ? "readonly" : ""}></div>
    <label>Category</label><div class="xcats" id="xCats">${XCATS.map(([c, i]) => `<button type="button" data-c="${esc(c)}" class="${d.category === c ? "on" : ""}"><span>${i}</span>${esc(c)}</button>`).join("")}</div>
    <div class="grid2"><div><label for="xDate">Date</label><input id="xDate" type="date" value="${esc(d.spent_on)}"></div><div><label for="xWatch">Watch</label><select id="xWatch">${stockOpts}</select></div></div>
    <label>Who paid</label><div class="segc" id="xPaid" style="grid-template-columns:1fr 1fr"><button type="button" data-n="Alexander" class="${d.paid_by === "Alexander" ? "on" : ""}">Alexander</button><button type="button" data-n="Arturo" class="${d.paid_by === "Arturo" ? "on" : ""}">Arturo</button></div>
    <div class="segc" id="xSplit" style="grid-template-columns:1fr 1fr"><button type="button" data-s="1" class="${d.split ? "on" : ""}">Split 50/50</button><button type="button" data-s="0" class="${d.split ? "" : "on"}">Personal</button></div>
    <p class="small muted" id="xSplitNote" style="margin:-4px 2px 0"></p>
    <label for="xNote">Note</label><input id="xNote" value="${esc(d.note || "")}" placeholder="What was it for?" autocomplete="off">
    <label>Receipt</label><div id="xRec"></div>
    ${isNew ? "" : '<button class="btn ghost wide danger" id="xDel">Delete expense</button>'}
    <p class="small muted" id="xMsg" style="margin-top:12px;text-align:center"></p>`;
    $("#sheet").classList.add("on"); $("#sheetBd").oninput = null; $("#sheetBd").onclick = null;
    const note = () => { const a = +$("#xAmt").value || 0, o2 = d.paid_by === "Alexander" ? "Arturo" : "Alexander"; $("#xSplitNote").textContent = d.split ? (a ? `${o2} owes ${d.paid_by} ${usd2(a / 2)} for this` : `${o2} covers half`) : "Doesn't count toward the 50/50 tally" };
    note(); $("#xAmt").oninput = note;
    const drawRec = async () => {
      const box = $("#xRec");
      if (file) { box.innerHTML = `<div class="recbox"><img src="${URL.createObjectURL(file)}" alt="Receipt"><button type="button" class="tbtn" id="xRecX">Remove</button></div>`; $("#xRecX").onclick = () => { file = null; drawRec() }; return }
      if (d.receipt_path && !removeReceipt) {
        box.innerHTML = `<div class="recbox"><span class="small muted">Loading receipt…</span></div>`;
        let u = receiptUrls.get(d.receipt_path); if (!u) { const { data } = await sb.storage.from("watch-photos").createSignedUrl(d.receipt_path, 3600); u = data?.signedUrl; if (u) receiptUrls.set(d.receipt_path, u) }
        if (!$("#xRec")) return;
        box.innerHTML = `<div class="recbox">${u ? `<a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="Receipt"></a>` : '<span class="small muted">Couldn\'t load the receipt.</span>'}<button type="button" class="tbtn" id="xRecX">Remove</button></div>`; $("#xRecX").onclick = () => { removeReceipt = true; drawRec() }; return }
      box.innerHTML = `<label class="btn ghost wide recadd">📎 Add receipt photo<input type="file" accept="image/*" id="xRecF" hidden></label>`;
      $("#xRecF").onchange = e => { file = e.target.files[0] || null; drawRec() };
    };
    drawRec();
    $("#xCats").onclick = e => { const b = e.target.closest("[data-c]"); if (!b) return; d.category = b.dataset.c; $$("#xCats button").forEach(y => y.classList.toggle("on", y === b)) };
    $("#xPaid").onclick = e => { const b = e.target.closest("[data-n]"); if (!b) return; d.paid_by = b.dataset.n; $$("#xPaid button").forEach(y => y.classList.toggle("on", y === b)); note() };
    $("#xSplit").onclick = e => { const b = e.target.closest("[data-s]"); if (!b) return; d.split = b.dataset.s === "1"; $$("#xSplit button").forEach(y => y.classList.toggle("on", y === b)); note() };
    $("#xBack").onclick = close;
    $("#xSave").onclick = async () => {
      const amt = Math.round((+$("#xAmt").value || 0) * 100) / 100;
      if (!amt) { $("#xMsg").textContent = "Enter the amount."; return }
      if (!d.category) { $("#xMsg").textContent = "Pick a category."; return }
      const btn = $("#xSave"); btn.disabled = true; $("#xMsg").textContent = "Saving…";
      let receipt = removeReceipt ? null : d.receipt_path || null;
      if (file) { const blob = await shrink(file), path = `receipts/${d.id}/${Date.now()}.jpg`; const up = await sb.storage.from("watch-photos").upload(path, blob, { contentType: "image/jpeg" }); if (up.error) { $("#xMsg").textContent = "Receipt upload failed: " + up.error.message; btn.disabled = false; return } receipt = path }
      const row = { spent_on: $("#xDate").value || today(), amount: amt, category: d.category, paid_by: d.paid_by, split: d.split, stock_id: $("#xWatch").value || null, note: $("#xNote").value.trim(), receipt_path: receipt };
      const r = isNew ? await sb.from("expenses").insert({ id: d.id, ...row }).select().single() : await sb.from("expenses").update(row).eq("id", d.id).select().single();
      btn.disabled = false;
      if (r.error) { $("#xMsg").textContent = "Couldn't save: " + r.error.message; return }
      if (x?.receipt_path && x.receipt_path !== receipt) sb.storage.from("watch-photos").remove([x.receipt_path]);
      const i = expenses.findIndex(y => y.id === r.data.id); if (i >= 0) expenses[i] = r.data; else expenses.unshift(r.data);
      expenses.sort((a, c) => c.spent_on.localeCompare(a.spent_on));
      toast(isNew ? `✓ Added ${usd2(amt)} · ${d.category}` : "✓ Expense saved"); renderExpenses(); renderStock(); close();
    };
    if ($("#xDel")) $("#xDel").onclick = async e => { const b = e.currentTarget; if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = SRCL[d.source] ? "Tap again (the next ad sync may add it back)" : "Tap again to delete"; return }
      const { error } = await sb.from("expenses").delete().eq("id", d.id); if (error) { $("#xMsg").textContent = "Couldn't delete: " + error.message; return }
      if (d.receipt_path) sb.storage.from("watch-photos").remove([d.receipt_path]);
      expenses = expenses.filter(y => y.id !== d.id); toast("Expense deleted"); renderExpenses(); renderStock(); close() };
  };
  draw(); $("#sheetBd").scrollTop = 0;
  if (isNew) setTimeout(() => $("#xAmt")?.focus(), 80);
}
function settleSheet(b, x, o = {}) {
  const close = () => { if (o.back) o.back(); else $("#sheet").classList.remove("on") };
  const payer = x ? x.paid_by : (b > 0 ? "Arturo" : "Alexander"), payee = payer === "Alexander" ? "Arturo" : "Alexander";
  $("#sheetBd").innerHTML = `<div class="row sbar"><button class="tbtn" id="stBack">${o.back ? "Back" : "Close"}</button><span style="flex:1"></span><button class="btn pill" id="stGo">${x ? "Save" : "Record"}</button></div>
  <h2 class="aph">Settle up</h2><p class="muted" style="margin:4px 0 0">${esc(payer)} paid ${esc(payee)} back for shared expenses.</p>
  <div class="xamtbox"><span>$</span><input id="stAmt" type="number" inputmode="decimal" step="0.01" min="0" value="${esc(x ? x.amount : Math.abs(b).toFixed(2))}"></div>
  <label for="stDate">Date</label><input id="stDate" type="date" value="${esc(x ? x.spent_on : today())}">
  <label for="stNote">Note</label><input id="stNote" value="${esc(x?.note || "")}" placeholder="Zelle, cash, Venmo…">
  ${x ? '<button class="btn ghost wide danger" id="stDel">Delete</button>' : ""}<p class="small muted" id="stMsg" style="margin-top:12px;text-align:center"></p>`;
  $("#sheet").classList.add("on"); $("#sheetBd").oninput = null; $("#sheetBd").onclick = null; $("#sheetBd").scrollTop = 0;
  $("#stBack").onclick = close;
  $("#stGo").onclick = async () => { const amt = Math.round((+$("#stAmt").value || 0) * 100) / 100; if (!amt) { $("#stMsg").textContent = "Enter the amount."; return }
    const row = { spent_on: $("#stDate").value || today(), amount: amt, category: SETTLE, paid_by: payer, split: false, note: $("#stNote").value.trim() };
    const r = x ? await sb.from("expenses").update(row).eq("id", x.id) : await sb.from("expenses").insert(row);
    if (r.error) { $("#stMsg").textContent = "Couldn't save: " + r.error.message; return }
    toast("✓ Settled up"); close(); loadExpenses() };
  if ($("#stDel")) $("#stDel").onclick = async () => { const { error } = await sb.from("expenses").delete().eq("id", x.id); if (error) { $("#stMsg").textContent = error.message; return } toast("Deleted"); close(); loadExpenses() };
}

/* ad spend sync status + settings */
async function adsStatus() { try { const { data, error } = await sb.functions.invoke("expenses", { body: { action: "status" } }); adsStat = error ? null : data } catch (e) { adsStat = null } renderAdsBar() }
function renderAdsBar() {
  const box = $("#xAds"); if (!box) return;
  if (!adsStat) { if (me && adsStat === null && !renderAdsBar.asked) { renderAdsBar.asked = 1; adsStatus() } box.innerHTML = ""; return }
  const paid = String(settings.ads_paid_by || "Alexander").replace(/"/g, "");
  const line = (k, label) => { const s = adsStat[k] || {}; const st = !s.ready ? '<span class="muted">Not set up</span>' : s.error ? `<span class="bad">${esc(s.error)}</span>` : k === "google" && !s.connected ? '<span class="muted">Keys added. Connect your Google Ads login.</span>' : s.last ? `Synced ${esc(agoShort(s.last))}` : "Ready, syncs tonight";
    return `<div class="adrow"><b>${label}</b><span class="small">${st}</span>${k === "google" && s.ready && s.oauth && !s.connected ? '<button class="ic" id="adsG">Connect</button>' : ""}</div>` };
  const any = ["meta", "tiktok", "google"].some(k => adsStat[k]?.ready);
  box.innerHTML = `<h3 class="ghead">Ad spend sync</h3><div class="panel adbox">${line("meta", "Meta")}${line("tiktok", "TikTok")}${line("google", "Google Ads")}
  <div class="frow" style="margin-top:10px"><label for="adsPaid" style="margin:0;flex:none">Ads are paid by</label><select id="adsPaid"><option ${paid === "Alexander" ? "selected" : ""}>Alexander</option><option ${paid === "Arturo" ? "selected" : ""}>Arturo</option></select>${any ? '<button class="ic" id="adsSync">Sync now</button>' : ""}</div>
  <p class="small muted" style="margin:8px 0 0">Spend is added once a day as "Ad spend", split 50/50. Every Friday morning you both get an email reminder to log the week's expenses.</p></div>`;
  $("#adsPaid").onchange = async e => { const v = e.target.value; const { error } = await sb.from("app_settings").upsert({ key: "ads_paid_by", value: v, updated_at: new Date().toISOString() }); if (error) toast("Couldn't save: " + error.message); else { settings.ads_paid_by = v; toast("✓ New ad spend will be logged as paid by " + v) } };
  if ($("#adsSync")) $("#adsSync").onclick = async e => { const b = e.currentTarget; b.disabled = true; b.textContent = "Syncing…"; try { const { data } = await sb.functions.invoke("expenses", { body: { action: "sync", days: 30 } }); const add = Object.values(data || {}).reduce((a, r) => a + (r.added || 0), 0), errs = Object.entries(data || {}).filter(([, r]) => r.error); toast(errs.length ? `${SRCL[errs[0][0]]}: ${errs[0][1].error}` : `✓ Synced${add ? ` · ${add} new day${add === 1 ? "" : "s"} of ad spend` : ""}`) } catch (er) { toast("Sync failed") } b.disabled = false; b.textContent = "Sync now"; adsStatus(); loadExpenses() };
  if ($("#adsG")) $("#adsG").onclick = async () => { try { const d = await gcalCall("start", { ads: true }); if (d?.url) location.href = d.url; else toast("Couldn't start: " + (d?.error || "unknown")) } catch (e) { toast("Couldn't reach the server") } };
}

/* ---------- push notifications ---------- */
const b64u = s => { const p = "=".repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(b, c => c.charCodeAt(0)) };
const pushOK = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isApp = () => navigator.standalone || matchMedia("(display-mode: standalone)").matches;
async function pushState() {
  if (!pushOK()) return isApp() ? "unsupported" : "install";
  if (Notification.permission === "denied") return "blocked";
  const r = await navigator.serviceWorker.ready, s = await r.pushManager.getSubscription();
  return s ? "on" : "off";
}
async function pushOn() {
  if (await Notification.requestPermission() !== "granted") throw new Error("Notifications weren't allowed");
  const { data, error } = await sb.functions.invoke("push", { body: { action: "vapid" } });
  if (error || !data?.publicKey) throw new Error(error?.message || "No key from server");
  const r = await navigator.serviceWorker.ready;
  let s = await r.pushManager.getSubscription();
  if (!s) s = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(data.publicKey) });
  const j = s.toJSON();
  const { error: e2 } = await sb.from("push_subscriptions").upsert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, ua: navigator.userAgent.slice(0, 200) }, { onConflict: "endpoint" });
  if (e2) throw new Error(e2.message);
}
async function pushOff() {
  const r = await navigator.serviceWorker.ready, s = await r.pushManager.getSubscription(); if (!s) return;
  await sb.from("push_subscriptions").delete().eq("endpoint", s.endpoint); await s.unsubscribe();
}
async function renderPush() {
  const box = $("#pushBox"); if (!box) return; const st = await pushState();
  const msg = { install: "On iPhone, notifications only work from the Home Screen app. Tap Share, then Add to Home Screen, and open it from there.", unsupported: "This device doesn't support notifications. iPhone needs iOS 16.4 or later.", blocked: "Notifications are blocked for this app. Turn them on in your phone's Settings, under Notifications.", off: "Get a popup for new sourcing and sell requests, follow-ups that come due, and watches that haven't moved in a week.", on: "On for this device. You'll get new requests, follow-ups and stock reminders (8am–8pm)." }[st];
  box.innerHTML = `<h3 style="margin-top:18px">Notifications</h3><p class="small muted" style="margin:0 0 8px">${msg}</p>${st === "off" ? '<button class="btn wide" id="pushOn">Turn on notifications</button>' : st === "on" ? '<div class="row"><button class="btn ghost" id="pushTest" style="flex:1">Send a test</button><button class="btn ghost" id="pushOff" style="flex:1">Turn off</button></div>' : ""}`;
  const on = $("#pushOn"), off = $("#pushOff"), test = $("#pushTest");
  if (on) on.onclick = async () => { on.disabled = true; on.textContent = "Turning on…"; try { await pushOn(); toast("✓ Notifications on"); await sb.functions.invoke("push", { body: { action: "test" } }) } catch (e) { toast("Couldn't turn on: " + e.message) } renderPush() };
  if (off) off.onclick = async () => { await pushOff(); toast("Notifications off for this device"); renderPush() };
  if (test) test.onclick = async () => { const { data, error } = await sb.functions.invoke("push", { body: { action: "test" } }); toast(error ? "Couldn't send: " + error.message : data?.sent ? "✓ Test sent" : "No device got it. Try turning notifications off and on.") };
}

/* ---------- Home dashboard (v4 redesign) ---------- */
const HSTAGE = [["New Lead", "#5AA9FF"], ["Awaiting Response", "#A4B8FF"], ["In Conversation", "#F5B83D"], ["Quoted", "#E8A0BF"], ["Sourcing", "#3DBE7E"], ["Bought", "#E4E6E4"]];
const kfmt = n => n >= 1e6 ? "$" + (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M" : n >= 1e4 ? "$" + (n / 1e3).toFixed(1).replace(/\.0$/, "") + "k" : "$" + Math.round(n).toLocaleString("en-US");
let homeT, homeFollow = false;
addEventListener("hashchange", () => { if (homeFollow && !location.hash.startsWith("#clients")) { homeFollow = false; if (onlyFollow) $("#followBtn").click() } });
function renderHome() { clearTimeout(homeT); homeT = setTimeout(drawHome, 30) }
function drawHome() {
  const box = $("#home"); if (!box || !me) return;
  const now = Date.now(), hr = new Date().getHours();
  const greet = hr < 12 ? "Good morning" : hr < 18 ? "Good afternoon" : "Good evening";
  const due = clients.filter(needsFollow).length, fresh = clients.filter(c => now - (dval(c.created_at) || 0) < 864e5).length;
  const open = ["New Lead", "Awaiting Response", "In Conversation", "Quoted", "Sourcing"];
  const pipeVal = clients.filter(c => open.includes(c.status)).reduce((a, c) => a + (value(c).v || 0), 0);
  const counts = HSTAGE.map(([s, col]) => ({ s, col, n: clients.filter(c => c.status === s).length })).filter(x => x.n);
  const totOpen = clients.filter(c => open.includes(c.status)).length, srcN = clients.filter(c => c.status === "Sourcing").length;
  const frac = totOpen ? Math.min(1, srcN / totOpen) : 0, ang = Math.PI * (1 - frac);
  const ex = (60 + 50 * Math.cos(ang)).toFixed(1), ey = (62 - 50 * Math.sin(ang)).toFixed(1);
  // profit by week (last 8 weeks) from sold stock
  const wk = 7 * 864e5, start = now - 8 * wk, weeks = Array(8).fill(0);
  (typeof stock !== "undefined" ? stock : []).forEach(w => {
    const sd = w.status_dates || {}, t = dval(sd.Sold || sd["Paid out"] || ""); if (!t || t < start) return;
    const e = econ(w), cost = typeof expFor === "function" ? expFor(w.id) : 0, p = (e.ours || 0) - (w.kind === "consigned" ? 0 : cost);
    weeks[Math.min(7, Math.floor((t - start) / wk))] += p;
  });
  const maxW = Math.max(...weeks, 0), thisWk = weeks[7], anySales = weeks.some(x => x);
  const bars = weeks.map((v, i) => `<div class="hb"><i style="height:${anySales ? Math.max(6, v / (maxW || 1) * 100) : [30, 45, 38, 60, 50, 42, 55, 35][i]}%"${anySales ? "" : ' class="ghost"'}></i><span>${i === 7 ? "Now" : (7 - i) + "w"}</span></div>`).join("");
  const live = (typeof stock !== "undefined" ? stock : []).filter(w => ["owned", "consigned"].includes(w.kind) && !isDone(w));
  const stale = live.filter(w => { const ds = Object.values(w.status_dates || {}).map(dval).filter(Boolean); return now - Math.max(dval(w.created_at) || 0, ...ds) >= 7 * 864e5 }).length;
  const ms = new Date(); ms.setDate(1); ms.setHours(0, 0, 0, 0);
  const spent = (typeof expenses !== "undefined" ? expenses : []).filter(x => (dval(x.spent_on) || 0) >= +ms).reduce((a, x) => a + (num(x.amount) || 0), 0);
  const photo = $("#photo1")?.src;
  box.innerHTML = `<div class="hhead"><span class="hav"${photo ? ` style="background-image:url('${esc(photo)}')"` : ""}>${photo ? "" : esc((me.display || "A")[0])}</span><div><div class="hsub">${greet}</div><h1>${esc(me.display || "Alexander")}</h1></div></div>
  <div class="hgrid2">
    <button class="htile" data-h="follow"><span class="hl">Follow-ups due<i style="background:#F5B83D"></i></span><b>${due}</b><span class="hf ${due ? "go" : ""}">${due ? "Tap to clear" : "All caught up"}</span></button>
    <button class="htile" data-h="leads"><span class="hl">New leads<i style="background:#5AA9FF"></i></span><b>${fresh}</b><span class="hf">Last 24 hours</span></button>
  </div>
  <button class="hcard" data-h="pipeline"><div class="hrow"><h2>Pipeline</h2><span class="hlink">View all</span></div>
    <div class="hpipe"><div class="gauge"><svg viewBox="0 0 120 70" aria-hidden="true"><path d="M10 62 A50 50 0 0 1 110 62" fill="none" stroke="#1E2220" stroke-width="10" stroke-linecap="round"/>${frac > 0.005 ? `<path d="M10 62 A50 50 0 ${frac > .5 ? 0 : 0} 1 ${ex} ${ey}" fill="none" stroke="#3DBE7E" stroke-width="10" stroke-linecap="round"/>` : ""}</svg><b>${pipeVal ? kfmt(pipeVal) : totOpen}</b><span>${pipeVal ? "open value" : "open deals"}</span></div>
    <div class="hstages">${counts.map(x => `<div><i style="background:${x.col}"></i><span>${esc(x.s)}</span><b>${x.n}</b></div>`).join("") || '<div><span>No open deals</span></div>'}</div></div></button>
  <div class="hcard"><div class="hrow"><span class="hl">Profit, last 8 weeks</span><span class="hsub">${anySales ? "From sold stock" : "No sales logged yet"}</span></div>
    <div class="hbig">${anySales ? usd2(thisWk).replace(/\.00$/, "") : "$0"}<small> this week</small></div><div class="hbars">${bars}</div></div>
  <div class="hgrid2">
    <button class="htile" data-h="stock"><span class="hl">Stock</span><b class="m">${live.length} watch${live.length === 1 ? "" : "es"}</b><span class="hf ${stale ? "warn" : ""}">${stale ? stale + " unmoved 7+ days" : "All moving"}</span></button>
    <button class="htile" data-h="expenses"><span class="hl">Expenses</span><b class="m">${usd2(spent).replace(/\.00$/, "")}</b><span class="hf">This month</span></button>
  </div>
  <div class="hgrid3"><a class="hshort" href="#calendar"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>Calendar</a><a class="hshort" href="#expenses"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18M7 15h4"/></svg>Expenses</a><a class="hshort" href="#source"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/></svg>Sourcing</a></div>`;
}
document.addEventListener("click", e => {
  const t = e.target.closest("#home [data-h]"); if (!t) return;
  const h = t.dataset.h;
  if (h === "follow") { if (!onlyFollow) { $("#followBtn").click(); homeFollow = true } location.hash = "clients" }
  else if (h === "leads") { location.hash = "pipeline"; setTimeout(() => { const col = $('#board .col[data-s="New Lead"]'), bd = $("#board"); if (bd) bd.scrollTo({ left: 0, behavior: "smooth" }); if (col) { col.classList.remove("flash"); void col.offsetWidth; col.classList.add("flash") } }, 60) }
  else if (h === "stock") { location.hash = "stock"; setTimeout(() => { const b = $('#kF [data-f="joint"]'); if (b) b.click() }) }
  else location.hash = h;
});

/* ---------- swipe between tabs (not on Pipeline, which scrolls sideways) ---------- */
(function () {
  const ORDER = ["home", "pipeline", "clients", "stock", "card"];
  let sx = 0, sy = 0, st = 0, ok = false;
  const sc = () => $("#scroller");
  document.addEventListener("touchstart", e => {
    ok = false; if (e.touches.length !== 1 || !sc() || !sc().contains(e.target)) return;
    if (cur === "pipeline" || $("#sheet").classList.contains("on")) return;
    // leave sideways-scrolling strips, fields and sliders alone
    for (let el = e.target; el && el !== sc(); el = el.parentElement) {
      if (el.matches("input,textarea,select,[contenteditable],.board,.vc-revs,#kF,.segc,.mgrid")) return;
      if (el.scrollWidth > el.clientWidth + 4 && /(auto|scroll)/.test(getComputedStyle(el).overflowX)) return;
    }
    const t = e.touches[0]; sx = t.clientX; sy = t.clientY; st = Date.now(); ok = true;
  }, { passive: true });
  document.addEventListener("touchend", e => {
    if (!ok) return; ok = false; const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
    if (Date.now() - st > 600 || Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.8) return;
    const base = ["calendar", "expenses"].includes(cur) ? "home" : cur, i = ORDER.indexOf(base); if (i < 0) return;
    const n = ORDER[i + (dx < 0 ? 1 : -1)]; if (!n) return;
    document.documentElement.dataset.swipe = dx < 0 ? "l" : "r"; location.hash = n;
    setTimeout(() => delete document.documentElement.dataset.swipe, 300);
  }, { passive: true });
})();

/* ---------- tap the top of the screen to jump to the top ---------- */
(function () {
  const target = () => { const sh = $("#sheet"); if (sh && sh.classList.contains("on")) return $("#sheetBd") || sh; return $("#scroller") };
  const toTop = () => { const el = target(); if (el) el.scrollTo({ top: 0, behavior: "smooth" }) };
  // and tapping the empty part of the top bar does the same
  document.addEventListener("click", e => { const h = e.target.closest("header.top"); if (h && !e.target.closest("button,a,input,select")) toTop() });
})();

/* ---------- iOS Home Screen app: heal the shrunken viewport ----------
   After the keyboard has been open once (and sometimes at launch), iOS can leave the app's
   viewport ~60px short, with a dead black strip at the bottom and the tab bar floating too high.
   Briefly hiding and showing the full-height app shell makes WebKit re-measure it. */
(function () {
  const standalone = navigator.standalone || matchMedia("(display-mode: standalone)").matches; if (!standalone) return;
  let peak = innerHeight;
  const full = () => { const p = innerHeight >= innerWidth; return p ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height) };
  addEventListener("resize", () => { peak = Math.max(peak, innerHeight) });
  function heal() {
    if (document.activeElement && document.activeElement.matches("input,textarea,select,[contenteditable]")) return;
    const short = Math.max(peak, full()) - innerHeight; if (short <= 8) return;
    const app = $("#app"), sc = $("#scroller"); if (!app || app.hidden) return;
    const top = sc ? sc.scrollTop : 0;
    app.style.display = "none"; void app.offsetHeight; app.style.display = "";
    if (sc) sc.scrollTop = top;
    setTimeout(() => dispatchEvent(new Event("resize")), 60);
  }
  document.addEventListener("focusout", e => { if (e.target.matches && e.target.matches("input,textarea,select")) setTimeout(heal, 160) });
  addEventListener("load", () => setTimeout(heal, 300));
  addEventListener("pageshow", () => setTimeout(heal, 300));
  document.addEventListener("visibilitychange", () => { if (!document.hidden) setTimeout(heal, 300) });
  addEventListener("hashchange", () => setTimeout(heal, 50));
  setTimeout(heal, 1200);
})();
