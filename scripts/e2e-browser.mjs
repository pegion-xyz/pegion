// Browser end-to-end runs. Playwright comes from PLAYWRIGHT_PATH (absolute path to the package) or normal resolution.
//   public:  the site built and started normally on :7500. The one-click check and RFC vectors in the browser, wallet dialog with
//            a fake EIP-6963 MetaMask + Phantom, no sideways scroll 320-1440.
//            node scripts/e2e-browser.mjs --public
//   anvil:   1. node scripts/rpc-relay.mjs 49501
//            2. anvil --port 7501 --chain-id 4663 --hardfork osaka --fork-url http://127.0.0.1:49501
//            3. node scripts/e2e-setup.mjs <dir> > <dir>/e2e.json
//            4. seller kit: PEGION_ESCROW, PEGION_SERVICE_ID=1, PEGION_KEYS_DIR=<dir>/keys, PEGION_DATA_DIR=<dir>/data,
//               PEGION_WALLET_KEY_FILE=<dir>/gas-wallet.key, PEGION_RPC_URL=http://127.0.0.1:7501, PORT=48787 node seller-kit/server.ts
//               The setup has signed 22 credits without the kit, so it refuses to start; it names the number for --accept-lost-list.
//            5. site built and started with NEXT_PUBLIC_ROBINHOOD_RPC_URL=http://127.0.0.1:7501, NEXT_PUBLIC_PEGION_LOCAL_ESCROW,
//               NEXT_PUBLIC_PEGION_LOCAL_SERVICE=1 and NEXT_PUBLIC_PEGION_SELLER_URL=http://127.0.0.1:48787 (process environment only)
//            6. node scripts/e2e-browser.mjs --anvil <dir>/e2e.json
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");
const PUBLIC = process.argv.includes("--public");
const E = PUBLIC ? { wallet: "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65" } : JSON.parse(readFileSync(process.argv.find((a) => a.endsWith(".json")) ?? "e2e.json", "utf8"));
const BASE = process.env.E2E_BASE ?? "http://localhost:7500";
const ANVIL = "http://127.0.0.1:7501";
const results = [];
const ok = (name, cond, detail = "") => {
  results.push([cond ? "PASS" : "FAIL", name, detail]);
  console.log(cond ? "PASS" : "FAIL", name, detail);
};
const rpc = async (method, params = []) => {
  const j = await fetch(ANVIL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((r) => r.json());
  if (j.error) throw new Error(`anvil ${method}: ${j.error.message}`);
  return j.result;
};

const wallet = (acct) => `(() => {
  const ANVIL = ${JSON.stringify(ANVIL)}; const acct = ${JSON.stringify(acct)};
  let chain = localStorage.getItem("e2e-chain") || "0x1"; const listeners = {};
  const emit = (ev, v) => (listeners[ev] || []).forEach((f) => f(v));
  const fwd = async (method, params) => { const r = await fetch(ANVIL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((x) => x.json()); if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code, data: r.error.data }); return r.result; };
  const mm = { isMetaMask: true, on(ev, f) { (listeners[ev] = listeners[ev] || []).push(f); }, removeListener() {}, async request({ method, params }) {
    window.__log = window.__log || []; window.__log.push(method);
    if (method === "eth_requestAccounts" || method === "eth_accounts") return [acct];
    if (method === "eth_chainId") return chain;
    if (method === "wallet_switchEthereumChain") { if (params[0].chainId !== "0x1237" || !window.__added) throw Object.assign(new Error("Unrecognized chain"), { code: 4902 }); chain = "0x1237"; emit("chainChanged", chain); return null; }
    if (method === "wallet_addEthereumChain") { window.__added = params[0]; chain = params[0].chainId; localStorage.setItem("e2e-chain", chain); emit("chainChanged", chain); return null; }
    if (method === "wallet_revokePermissions") return null;
    if (method === "wallet_getCapabilities") throw Object.assign(new Error("not supported"), { code: 4200 });
    if (method === "eth_sendTransaction") { window.__sent = (window.__sent || 0) + 1; return fwd(method, [{ ...params[0], from: acct }]); }
    return fwd(method, params || []);
  } };
  const ph = { isPhantom: true, on() {}, removeListener() {}, async request() { throw new Error("no"); } };
  const icon = "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>";
  const announce = () => {
    window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info: { uuid: "1", name: "MetaMask", icon, rdns: "io.metamask" }, provider: mm }) }));
    window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info: { uuid: "2", name: "Phantom", icon, rdns: "app.phantom" }, provider: ph }) }));
  };
  window.addEventListener("eip6963:requestProvider", announce); announce();
})();`;

const clippedText = (page, root) =>
  page.evaluate((sel) => {
    const out = [];
    for (const rootEl of document.querySelectorAll(sel)) {
      const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const text = n.textContent.trim();
        const el = n.parentElement;
        if (!text || !el || el.closest("[hidden],.sr-only,[aria-hidden=true],.pg-gallery")) continue;
        const cs = getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden") continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        const rects = [...range.getClientRects()].filter((r) => r.width > 0);
        if (!rects.length) continue;
        const box = { l: Math.min(...rects.map((r) => r.left)), r: Math.max(...rects.map((r) => r.right)), t: Math.min(...rects.map((r) => r.top)), b: Math.max(...rects.map((r) => r.bottom)) };
        for (let a = el; a && a !== document.documentElement; a = a.parentElement) {
          const s = getComputedStyle(a);
          if (s.textOverflow === "ellipsis" && a.scrollWidth > a.clientWidth) out.push(`ellipsis "${text.slice(0, 40)}" ${a.scrollWidth}>${a.clientWidth}`);
          const clipX = s.overflowX !== "visible";
          const clipY = s.overflowY !== "visible";
          if (!clipX && !clipY) continue;
          const c = a.getBoundingClientRect();
          const bl = c.left + a.clientLeft;
          const bt = c.top + a.clientTop;
          if ((clipX && (box.l < bl - 1 || box.r > bl + a.clientWidth + 1)) || (clipY && (box.t < bt - 1 || box.b > bt + a.clientHeight + 1)))
            out.push(`clipped "${text.slice(0, 40)}" text ${Math.round(box.l)}-${Math.round(box.r)} box ${Math.round(bl)}-${Math.round(bl + a.clientWidth)} (${a.className || a.tagName})`);
        }
      }
    }
    return [...new Set(out)];
  }, root);


// Page errors, console errors (CSP refusals show up there) and every request with its body.
const troubles = [];
const requests = [];
const watch = (page) => {
  page.on("pageerror", (e) => troubles.push(`${page.url()} ${e.message}`));
  page.on("console", (m) => m.type() === "error" && !/status of (404|409|400)/.test(m.text()) && troubles.push(`${page.url()} ${m.text().slice(0, 200)}`));
  page.on("request", (r) => requests.push({ page: page.url(), url: r.url(), body: r.postData() ?? "", headers: JSON.stringify(r.headers()) }));
};

const browser = await chromium.launch({ channel: "chrome" });
async function actor(width = 1280, withWallet = true) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  if (withWallet) await ctx.addInitScript(wallet(E.wallet));
  const page = await ctx.newPage();
  watch(page);
  return { ctx, page };
}
const visibleConnect = (page) => page.locator("[data-testid=nav-connect]:visible").first();
async function connect(page) {
  await visibleConnect(page).click();
  await page.waitForSelector("[data-testid=wallet-dialog]");
  const phantom = page.locator('[data-testid="wallet-app.phantom"]');
  const phantomOff = (await phantom.count()) > 0 && (await phantom.first().isDisabled());
  await page.locator('[data-testid="wallet-io.metamask"]').click();
  await page.waitForSelector("[data-testid=account-chip]:visible", { timeout: 20000 });
  return phantomOff;
}

const PAGES = ["/", "/buy", "/buy/1", "/redeem", "/orders", "/sellers", "/keys", "/how-it-works", "/evidence", "/roadmap", "/token", "/no-such-page"];

async function proofs(page, live) {
  await page.goto(BASE + "/evidence", { waitUntil: "networkidle" });
  await page.click("[data-testid=proof-run]");
  await page.waitForSelector(live ? "[data-testid=proof-live]" : "[data-testid=proof-done]", { timeout: 60000 });
  const rows = await page.locator("[data-testid=proof-row]").evaluateAll((e) => e.map((x) => [x.getAttribute("data-ok"), x.textContent.slice(0, 60)]));
  ok("Verify a credit: signed accepted, changed byte refused", rows.length >= (live ? 6 : 4) && rows.every((r) => r[0] === "true"), `${rows.length} rows`);
  await page.click("[data-testid=vectors-run]");
  await page.waitForSelector("[data-testid=vectors-done]", { timeout: 60000 });
  const v = await page.locator("[data-testid=vector]").evaluateAll((e) => e.map((x) => x.getAttribute("data-ok")));
  ok("RFC 9474: all four published vectors pass in the browser", v.length === 4 && v.every((x) => x === "true"), v.join(","));
}

async function fits() {
  for (const w of [320, 360, 390, 768, 1024, 1280, 1440]) {
    const { ctx, page } = await actor(w);
    const bad = [];
    for (const path of PAGES) {
      await page.goto(BASE + path, { waitUntil: "networkidle" });
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (over > 0) bad.push(`${path} ${over}px`);
      const clip = await clippedText(page, "main");
      // The footer is uncovered by scrolling, so it is measured at the end of the page.
      await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
      await page.waitForTimeout(700);
      clip.push(...(await clippedText(page, "footer")));
      if (clip.length) bad.push(`${path} ${clip.slice(0, 2).join(" | ")}`);
    }
    ok(`every page fits, no clipped text @${w}`, bad.length === 0, bad.slice(0, 6).join(" ; "));
    await page.goto(BASE + "/buy", { waitUntil: "networkidle" });
    await connect(page);
    const after = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll("header")].map((h) => h.scrollWidth - h.clientWidth), document.documentElement.scrollWidth - document.documentElement.clientWidth));
    ok(`header fits after connect @${w}`, after <= 0, `${after}px`);
    await ctx.close();
  }
}

if (PUBLIC) {
  {
    const { ctx, page } = await actor(1280, false);
    await page.goto(BASE + "/", { waitUntil: "networkidle" });
    await page.click("[data-testid=hero-verify]");
    ok("hero check answers without a wallet", await page.waitForSelector("[data-testid=hero-proof][data-state=done]", { timeout: 60000 }).then(() => true, () => false));
    await proofs(page, false);
    await page.goto(BASE + "/buy", { waitUntil: "networkidle" });
    ok("no service yet is said, demo seller not configured is said", await page.waitForFunction(() => /No service is registered yet/.test(document.querySelector("main").innerText) && /Demo seller not configured/i.test(document.querySelector("main").innerText), null, { timeout: 20000 }).then(() => true, () => false));
    await page.goto(BASE + "/buy/1", { waitUntil: "networkidle" });
    ok("no buy button before deployment", (await page.locator("[data-testid=buy]").count()) === 0);
    await ctx.close();
  }
  {
    const { ctx, page } = await actor(1280, true);
    await page.goto(BASE + "/buy", { waitUntil: "networkidle" });
    ok("Phantom listed and disabled", await connect(page));
    ok("chain added on connect (0x1237)", await page.evaluate(() => window.__added?.chainId === "0x1237"));
    await page.locator("[data-testid=account-chip]:visible").first().click();
    ok("account menu opens", await page.locator("[data-testid=account-menu]").waitFor({ state: "visible", timeout: 5000 }).then(() => true, () => false));
    await page.locator("[data-testid=account-disconnect]").click();
    ok("disconnect returns the Connect button", await visibleConnect(page).isVisible().catch(() => false));
    await ctx.close();
  }
  {
    const { ctx, page } = await actor(390, false);
    await page.goto(BASE + "/", { waitUntil: "networkidle" });
    await page.locator("[data-testid=menu-open]").click();
    ok("mobile menu opens", await page.locator("[data-testid=mobile-menu]").isVisible());
    await page.keyboard.press("Escape");
    ok("Escape closes it", await page.locator("[data-testid=mobile-menu]").waitFor({ state: "hidden", timeout: 3000 }).then(() => true, () => false));
    await ctx.close();
  }
  {
    const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    await page.goto(BASE + "/");
    const hidden = await page.evaluate(() => [...document.querySelectorAll("main h1, main h2, main h3, main p")].filter((e) => { for (let a = e; a; a = a.parentElement) if (getComputedStyle(a).opacity === "0" || getComputedStyle(a).visibility === "hidden") return true; return false; }).map((e) => e.textContent.slice(0, 40)));
    ok("home is readable without JavaScript", hidden.length === 0, hidden.slice(0, 5).join(" | "));
    await ctx.close();
  }
  {
    const live = /DOMAIN_LIVE = true/.test(readFileSync(new URL("../src/config/brand.ts", import.meta.url), "utf8"));
    const wrong = [];
    for (const path of PAGES) if (/<meta name="robots" content="noindex/.test(await (await fetch(BASE + path)).text()) === (live && path !== "/no-such-page")) wrong.push(path);
    ok(live ? "pages can be indexed" : "every page carries noindex until the domain is live", wrong.length === 0, wrong.join(" "));
  }
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    await page.goto(BASE + "/", { waitUntil: "networkidle" });
    await page.evaluate(() => scrollTo(0, 2600));
    await page.waitForTimeout(600);
    const moving = await page.evaluate(() => [document.querySelectorAll("animate, animateTransform, animateMotion").length, document.getAnimations().filter((a) => a.playState === "running").length]);
    ok("nothing keeps moving under reduced motion", moving.every((n) => n === 0), moving.join(" "));
    await ctx.close();
  }
  await fits();
  ok("the owner's deploy page is gone", (await fetch(BASE + "/deploy")).status === 404);
} else {
  await rpc("anvil_setBalance", [E.wallet, "0x8ac7230489e80000"]);
  await rpc("anvil_impersonateAccount", [E.wallet]);
  await rpc("anvil_impersonateAccount", [E.seller]);
  const { ctx, page } = await actor(1280, true);
  const usdgOf = async (a) => Number(BigInt(await rpc("eth_call", [{ to: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168", data: "0x70a08231" + a.slice(2).toLowerCase().padStart(64, "0") }, "latest"]))) / 1e6;
  const start = await usdgOf(E.wallet);

  // 1. A seller registers a second service in the browser. Nobody signs for it, so it is also the refund case.
  await page.goto(BASE + "/sellers", { waitUntil: "networkidle" });
  ok("Phantom disabled, MetaMask connected", await connect(page));
  await page.fill("[data-testid=reg-url]", "https://seller.example");
  await page.fill("[data-testid=reg-price]", "2");
  await page.fill("[data-testid=reg-modulus]", E.spareModulus.slice(0, -1) + "0");
  await page.click("[data-testid=reg-submit]");
  ok("an even modulus is refused before the wallet opens", (await page.evaluate(() => window.__sent ?? 0)) === 0 && /odd|even/i.test(await page.locator("main").innerText()));
  await page.fill("[data-testid=reg-modulus]", E.spareModulus);
  await page.click("[data-testid=reg-submit]");
  ok("service 2 registered from the browser", await page.waitForSelector("[data-testid=manage-2]", { timeout: 60000 }).then(() => true, () => false));

  // 2. Buy two credits of the team's service; the running kit signs them.
  const buy = async (id, extra) => {
    await page.goto(BASE + `/buy/${id}`, { waitUntil: "networkidle" });
    if (await page.locator("[data-testid=connect-here]").count()) await connect(page);
    await page.waitForSelector("[data-testid=read-limits]", { timeout: 30000 });
    ok(`service ${id}: buying is off until the limits are read`, await page.locator("[data-testid=approve]").isDisabled());
    await page.check("[data-testid=read-limits]");
    for (let i = 0; i < extra; i++) await page.click("[data-testid=qty-more]");
    await page.locator("[data-testid=approve]:not([disabled])").click({ timeout: 30000 });
    await page.locator("[data-testid=buy]:not([disabled])").click({ timeout: 60000 });
  };
  await buy(1, 2);
  ok("crowd warning shown for a small crowd", /Few buyers, easy to guess/.test(await page.locator("[data-testid=crowd]").first().innerText()));
  ok("three credits signed by the kit and finished in the browser", await page.waitForSelector("[data-testid=credits-ready]", { timeout: 60000 }).then(async () => /3 credits/.test(await page.locator("[data-testid=credits-ready]").innerText()), () => false));
  ok("the wallet paid exactly 3 USDG", start - (await usdgOf(E.wallet)) === 3);
  await page.screenshot({ path: (process.env.E2E_SHOTS ?? ".") + "/e2e-buy.png", fullPage: true });

  // 3. Use one. No request on the page may carry the wallet address.
  await page.goto(BASE + "/redeem", { waitUntil: "networkidle" });
  await page.waitForSelector("[data-testid=credit]");
  ok("three credits in the vault", (await page.locator("[data-testid=credit]").count()) === 3);
  const token = await page.evaluate(() => new Promise((res) => { const seen = []; const orig = navigator.clipboard?.writeText; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t) => { seen.push(t); res(t); } } }); void orig; document.querySelector("[data-testid=credit] button:last-of-type").click(); setTimeout(() => res(""), 3000); }));
  ok("a credit can be copied", /^pegion1_[A-Za-z0-9_-]+$/.test(token), `${token.length} characters`);
  const from = requests.length;
  await page.locator("[data-testid=use-credit]").first().click();
  ok("credit accepted, stock data shown", await page.waitForSelector("[data-testid=stocks]", { timeout: 60000 }).then(async () => (await page.locator("[data-testid=stocks] li").count()) === 5, () => false));
  const mine = requests.slice(from).filter((r) => r.page.includes("/redeem"));
  const addr = E.wallet.slice(2).toLowerCase();
  ok("no request while using a credit carries the wallet address", mine.length > 0 && !mine.some((r) => (r.url + r.body + r.headers).toLowerCase().includes(addr)), `${mine.length} requests`);
  await page.screenshot({ path: (process.env.E2E_SHOTS ?? ".") + "/e2e-redeem.png", fullPage: true });
  const again = await page.evaluate(async ([u, credit]) => { const r = await fetch(u + "/redeem", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ credit, passHash: "ab".repeat(32) }) }); return [r.status, (await r.json()).error]; }, [E.seller_url ?? "http://127.0.0.1:48787", token]);
  ok("the same credit a second time is refused", again[1] === "already_used", again.join(" "));

  // 3b. The same credit used in two tabs at once, with slow answers: both open the service, and the pass that won is kept.
  const openPasses = (p) => p.locator("[data-testid=open-pass]").count();
  const credits = (p) => p.locator("[data-testid=credit]").count();
  const tab = await ctx.newPage();
  watch(tab);
  await Promise.all([page, tab].map((p) => p.goto(BASE + "/redeem", { waitUntil: "networkidle" })));
  await Promise.all([page, tab].map((p) => p.waitForSelector("[data-testid=use-credit]")));
  await ctx.route("**/redeem", async (r) => { if (r.request().method() === "POST") await new Promise((s) => setTimeout(s, 700)); await r.continue(); });
  await Promise.all([page, tab].map((p) => p.locator("[data-testid=use-credit]").first().click()));
  const both = await Promise.all([page, tab].map((p) => p.waitForSelector("[data-testid=stocks]", { timeout: 60000 }).then(() => true, () => false)));
  await ctx.unroute("**/redeem");
  await tab.close();
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector("[data-testid=open-pass]");
  ok("one credit used in two tabs at once: both open, one credit gone", both.every(Boolean) && (await credits(page)) === 1 && (await openPasses(page)) === 2, `${await credits(page)} left, ${await openPasses(page)} open`);
  let opened = 0;
  for (let i = 0; i < 2; i++) {
    await page.locator("[data-testid=open-data]").nth(i).click();
    if (await page.waitForSelector("[data-testid=stocks]", { timeout: 60000 }).then(() => true, () => false)) opened++;
    if (i === 0) { await page.reload({ waitUntil: "networkidle" }); await page.waitForSelector("[data-testid=open-pass]"); }
  }
  ok("both kept passes still open the service after a reload", opened === 2);

  // 4. Backup into another browser, which has no wallet at all, and use the third credit there.
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("[data-testid=export]")]);
  const file = await dl.path();
  const other = await actor(390, false);
  await other.page.goto(BASE + "/redeem", { waitUntil: "networkidle" });
  await other.page.setInputFiles("[data-testid=import]", file);
  await other.page.waitForSelector("[data-testid=use-credit]", { timeout: 20000 });
  await other.page.locator("[data-testid=use-credit]").first().click();
  ok("a backup opened on a phone without a wallet works", await other.page.waitForSelector("[data-testid=stocks]", { timeout: 60000 }).then(() => true, () => false));
  const overM = await other.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok("the used page fits a phone", overM <= 0);
  await other.page.screenshot({ path: (process.env.E2E_SHOTS ?? ".") + "/e2e-phone.png", fullPage: true });
  await other.page.fill("[data-testid=paste]", token.slice(0, -6) + "AAAAAA");
  await other.page.click("[data-testid=add-credit]");
  await other.page.waitForSelector("[data-testid=redeem-note].bad", { timeout: 20000 });
  ok("a changed credit cannot be added", true, await other.page.locator("[data-testid=redeem-note]").innerText());
  await other.ctx.close();

  await page.setInputFiles("[data-testid=import]", file);
  await page.waitForSelector("[data-testid=redeem-note]", { timeout: 20000 });
  ok("opening an older backup changes nothing that is here", /^0 new/.test(await page.locator("[data-testid=redeem-note]").innerText()) && (await openPasses(page)) === 2 && (await credits(page)) === 1, await page.locator("[data-testid=redeem-note]").innerText());

  // 5. An order nobody signs: no refund before 24 hours, full refund after.
  const before = await usdgOf(E.wallet);
  await buy(2, 0);
  await page.waitForSelector("[data-testid=pending-order]", { timeout: 60000 });
  await page.waitForFunction(() => /Order \d+/.test(document.querySelector("[data-testid=pending-order]")?.textContent ?? ""), null, { timeout: 60000 });
  await page.goto(BASE + "/orders", { waitUntil: "networkidle" });
  if (await page.locator("[data-testid=connect-here]").count()) await connect(page);
  await page.waitForSelector("[data-testid=wallet-orders] [data-status='1']", { timeout: 30000 });
  ok("open order listed, no refund button yet", (await page.locator("[data-testid^=refund-]").count()) === 0 && /refund opens in/i.test(await page.locator("main").innerText()));
  // Rotation of the team's key is announced now, so that the same time jump covers it.
  const { encodeFunctionData } = await import("viem");
  const abi = JSON.parse(readFileSync(new URL("../src/lib/contracts/escrow-abi.json", import.meta.url)));
  await rpc("eth_sendTransaction", [{ from: E.seller, to: E.escrow, data: encodeFunctionData({ abi, functionName: "announceKey", args: [1n, E.nextModulus] }) }]);
  await page.goto(BASE + "/keys", { waitUntil: "networkidle" });
  ok("an announced key is visible before it counts", await page.waitForFunction(() => /Announced/i.test(document.querySelector("[data-testid=keys]")?.textContent ?? ""), null, { timeout: 40000 }).then(() => true, () => false));
  await rpc("evm_increaseTime", [48 * 3600 + 5]);
  await rpc("evm_mine", []);
  const chainNow = Number(BigInt((await rpc("eth_getBlockByNumber", ["latest", false])).timestamp));
  await page.clock.install({ time: chainNow * 1000 });
  await page.goto(BASE + "/orders", { waitUntil: "networkidle" });
  if (await page.locator("[data-testid=connect-here]").count()) await connect(page);
  await page.locator("[data-testid^=refund-]").first().click({ timeout: 30000 });
  await page.waitForSelector("[data-testid=wallet-orders] [data-status='3']", { timeout: 60000 });
  ok("the refund returned the full 2 USDG", (await usdgOf(E.wallet)) === before, `${before} USDG`);

  // 6. After the rotation the page seals for the new key and the kit signs with it.
  await buy(1, 0);
  ok("a purchase after the rotation is signed with the new key", await page.waitForSelector("[data-testid=credits-ready]", { timeout: 60000 }).then(() => true, () => false));
  await page.goto(BASE + "/redeem", { waitUntil: "networkidle" });
  ok("the new credit belongs to the new key (key 3; key 2 is the other service)", /key 3/i.test(await page.locator("[data-testid=credit]").first().innerText()), (await page.locator("[data-testid=credit]").first().innerText()).split("\n").slice(0, 2).join(" "));
  await page.locator("[data-testid=use-credit]").first().click();
  ok("and is accepted", await page.waitForSelector("[data-testid=stocks]", { timeout: 60000 }).then(() => true, () => false));

  // 6b. Sixty-one cheap registrations push older services out of the list; each is still reached by its number.
  const { randomBytes } = await import("node:crypto");
  for (let i = 0; i < 61; i++) {
    const n = randomBytes(256);
    n[0] |= 0x80;
    n[255] |= 1;
    await rpc("eth_sendTransaction", [{ from: E.seller, to: E.escrow, gas: "0x7a1200", data: encodeFunctionData({ abi, functionName: "addService", args: [10_000n, "0x" + n.toString("hex"), "https://flood.example"] }) }]);
  }
  await new Promise((r) => setTimeout(r, 11_000));
  await page.goto(BASE + "/buy", { waitUntil: "networkidle" });
  ok("the list says that it is not complete", await page.waitForSelector("[data-testid=listed]", { timeout: 30000 }).then(async () => (await page.locator("[data-testid=service-2]").count()) === 0 && /61 of 63/.test(await page.locator("[data-testid=listed]").innerText()), () => false), await page.locator("[data-testid=listed]").innerText().catch(() => ""));
  await page.fill("[data-testid=find-service] input", "2");
  await page.click("[data-testid=find-service] button");
  await page.waitForURL("**/buy/2");
  ok("a buried service opens by its number", await page.waitForSelector("[data-testid=qty]", { timeout: 30000 }).then(() => true, () => false));
  await page.goto(BASE + "/buy/64", { waitUntil: "networkidle" });
  ok("a number that does not exist is said to not exist", /There is no service 64/.test(await page.locator("main").innerText()));
  await page.goto(BASE + "/keys", { waitUntil: "networkidle" });
  await page.fill("[data-testid=find-service] input", "2");
  await page.click("[data-testid=find-service] button");
  ok("and its key is shown by number", await page.waitForSelector("[data-testid=keys-2]", { timeout: 30000 }).then(() => true, () => false));
  await page.goto(BASE + "/sellers", { waitUntil: "networkidle" });
  if (await page.locator("[data-testid=connect-here]").count()) await connect(page);
  ok("its seller can still manage it", await page.waitForSelector("[data-testid=manage-2]", { timeout: 30000 }).then(() => true, () => false));
  const second = await actor(1280, true);
  await second.page.goto(BASE + "/sellers", { waitUntil: "networkidle" });
  await connect(second.page);
  await second.page.fill("[data-testid=find-service] input", "2");
  await second.page.click("[data-testid=find-service] button");
  ok("also from a browser that never saw it", await second.page.waitForSelector("[data-testid=manage-2]", { timeout: 30000 }).then(() => true, () => false));
  await second.page.fill("[data-testid=find-service] input", "1");
  await second.page.click("[data-testid=find-service] button");
  ok("somebody else's service cannot be opened there", await second.page.waitForFunction(() => /Service 1 belongs to another wallet/.test(document.querySelector("main")?.textContent ?? ""), null, { timeout: 30000 }).then(() => true, () => false));
  await second.ctx.close();

  // 7. Evidence against the live contract, and the money invariant.
  await proofs(page, true);
  await page.goto(BASE + "/evidence", { waitUntil: "networkidle" });
  ok("escrow balance covers the open orders", await page.waitForFunction(() => /Covered in full/.test(document.querySelector("[data-testid=escrow-balance]")?.textContent ?? ""), null, { timeout: 30000 }).then(() => true, () => false));

  await ctx.close();
  await fits();
  // The site's own server must not learn a wallet from anything above: buying, orders, refunds, registering, deploying.
  const here = requests.filter((r) => r.url.startsWith(BASE));
  const told = here.filter((r) => (r.url + r.body + r.headers).toLowerCase().includes(addr));
  const direct = requests.filter((r) => r.url.startsWith(ANVIL) && r.body.toLowerCase().includes(addr));
  ok("in the whole run, no request to this site carries the wallet address", here.length > 500 && direct.length > 10 && told.length === 0, `${here.length} requests here, ${direct.length} direct to the RPC, ${told.length} leaks ${told.slice(0, 2).map((r) => r.url + r.body.slice(0, 120)).join(" ")}`);
}
{
  const r = await fetch(BASE + "/api/rpc", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: 1, method: "eth_getBalance", params: [E.wallet, "latest"] }) });
  ok("the relay refuses a read that names a wallet", r.status === 400);
}

ok("no page error, console error or CSP refusal", troubles.length === 0, [...new Set(troubles)].slice(0, 5).join(" ; "));
await browser.close();
const fails = results.filter((r) => r[0] === "FAIL").length;
console.log(`\n${results.length - fails} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
