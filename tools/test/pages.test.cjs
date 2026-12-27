// Browser test of every hypixel.aceclan.lol page with no clan PC and no internet: each page is opened in headless
// Chromium from a small local server that behaves like GitHub Pages; requests to other sites get stand-in answers.
// Fails on any page error (an uncaught exception in a page's script).
//
//   node tools/test/pages.test.cjs          (needs Playwright: npm install in tools/test/, or the cloud's copy)
//   SHOTDIR=/tmp/hy-shots node tools/test/pages.test.cjs      # also keep a screenshot of each page
//
// Three visits per page:
//   "guest"     not logged in (Skip on the login box), every outside site unreachable: the PC is off and Hypixel,
//               lb.tricked.pro and coflnet are down. Pages that only need the repo's data must still work.
//   "profile"   logged in as a made-up player whose profile is the tiny fixture in scripts/fixtures/max_profile.json,
//               served by a stand-in for Jerry's Hypixel relay (jerry.aceclan.lol/mc/hypixel). A brand-new or
//               sparse profile must not crash a page.
//   "phone"     the guest visit at phone size.
// Plus: Codex item and set pages show their item, 404.html sends hand-typed links on.
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "../..");
const SHOTS = process.env.SHOTDIR || "";
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

// The tools, straight from shared/nav.js (so a new tool is tested without editing this file).
const nav = fs.readFileSync(path.join(ROOT, "shared/nav.js"), "utf8");
const TOOLS = [...nav.slice(nav.indexOf("SECTIONS"), nav.indexOf("];", nav.indexOf("SECTIONS"))).matchAll(/\['([a-z0-9-]+)', '/g)].map(m => m[1]);
const PAGES = ["/", ...TOOLS.map(t => `/${t}/`)];

// ---- a tiny GitHub Pages ----------------------------------------------------------------------------------------
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon",
  ".woff2": "font/woff2", ".svg": "image/svg+xml", ".gz": "application/gzip" };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  let f = path.join(ROOT, url);
  if (!f.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) {
    if (!url.endsWith("/")) { res.writeHead(301, { Location: url + "/" }); return res.end(); }
    f = path.join(f, "index.html");
  }
  if (!fs.existsSync(f)) { res.writeHead(404, { "Content-Type": TYPES[".html"] }); return fs.createReadStream(path.join(ROOT, "404.html")).pipe(res); }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
}).listen(0, "127.0.0.1");
const BASE = () => `http://127.0.0.1:${server.address().port}`;

// ---- the made-up player for the "profile" visit ------------------------------------------------------------------
const FIX = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/fixtures/max_profile.json"), "utf8"));
const UUID = "0123456789abcdef0123456789abcdef", PROFILE = "11111111-2222-3333-4444-555555555555";
const LOGIN = { name: "TestAce", uuid: UUID, profileId: PROFILE, cuteName: "Apple" };
const profile = { profile_id: PROFILE, cute_name: "Apple", selected: true, members: { [UUID]: FIX.member }, banking: { balance: 1000 } };
function relayAnswer(url) {
  const p = new URL(url).pathname.replace(/^\/mc\/hypixel/, "");
  if (p === "/v2/skyblock/profile") return { success: true, profile };
  if (p === "/v2/skyblock/profiles") return { success: true, profiles: [profile] };
  if (p === "/v2/skyblock/garden") return { success: true, garden: FIX.garden || {} };
  if (p === "/v2/skyblock/museum") return { success: true, members: {} };
  return { success: true };
}

async function world(ctx, mode) {
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => {
    const u = route.request().url();
    if (mode === "profile" && /jerry\.aceclan\.lol\/mc\/hypixel\//.test(u))
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(relayAnswer(u)) });
    if (route.request().method() !== "GET" && /jerry\.aceclan\.lol/.test(u)) throw new Error("a test tried to write to Jerry: " + u);
    return route.abort("internetdisconnected");
  });
}

let failures = 0;
const check = (ok, what) => { console.log(`${ok ? "  ok  " : "  FAIL"} ${what}`); if (!ok) failures++; };

async function visit(browser, url, { mode = "guest", width = 1280, height = 800, shot = "", wait = 1800 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  await ctx.addInitScript(([mode, login]) => {
    // Tool pages send you home to log in first: "guest" pressed Skip, "profile" is logged in.
    if (mode === "profile") localStorage.setItem("ace-hypixel.login.v1", JSON.stringify(login));
    else localStorage.setItem("ace-hypixel.skiplogin", "1");
  }, [mode, LOGIN]);
  await world(ctx, mode);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message.split("\n")[0]));
  await page.goto(BASE() + url, { waitUntil: "load" });
  await page.waitForTimeout(wait);
  const info = await page.evaluate(() => ({ path: location.pathname + location.hash, text: document.body.innerText }));
  if (shot) await page.screenshot({ path: shot });
  await ctx.close();
  return { errors, ...info };
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const [mode, w, h] of [["guest", 1280, 800], ["phone", 390, 844], ["profile", 1280, 800]]) {
      console.log(`Every page, ${mode}:`);
      for (const url of PAGES) {
        const shot = SHOTS ? path.join(SHOTS, `${mode}-${url.replace(/\W+/g, "_") || "home"}.png`) : "";
        const r = await visit(browser, url, { mode: mode === "phone" ? "guest" : mode, width: w, height: h, shot });
        check(!r.errors.length, `${url}: no page errors${r.errors.length ? ": " + [...new Set(r.errors)].join(" | ") : ""}`);
        check(r.path.startsWith(url), `${url}: stays on its page (got ${r.path})`);
      }
    }

    console.log("Codex:");
    let r = await visit(browser, "/codex/#HYPERION", { wait: 3000 });
    check(/Hyperion/i.test(r.text) && !r.errors.length, "Codex item page #HYPERION shows the item");
    r = await visit(browser, "/codex/?set=CRIMSON", { wait: 3000 });
    check(/Crimson/i.test(r.text) && !r.errors.length, "Codex set page ?set=CRIMSON shows the set");

    console.log("404.html:");
    for (const [from, to] of [["/Codex", "/codex/"], ["/item/HYPERION", "/codex/#HYPERION"], ["/craft", "/ironman/"]]) {
      r = await visit(browser, from, { wait: 800 });
      check(r.path === to, `${from} -> ${to} (got ${r.path})`);
    }
  } finally {
    await browser.close();
    server.close();
  }
  console.log(failures ? `${failures} check(s) failed` : "all page checks passed");
  process.exit(failures ? 1 : 0);
})().catch(e => { console.log("HARNESS FAIL " + (e.stack || e)); process.exit(1); });
