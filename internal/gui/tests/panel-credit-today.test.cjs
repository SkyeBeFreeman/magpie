// Run with Node's test runner and Playwright on the module path; see README.md.
// The tray panel's Allowances card says what each credits pool used today,
// a line a pool under the rings, counted and worded as the Usage page's
// credits a day (#568, #3321): today alone, by the computer's own day,
// whatever period the window's Usage page or the panel's Usage tab is on;
// a pool whose row the Usage page hides goes with it; none in Minimal.
// Every language, both engines, 440 and 360px, the browser in UTC and in
// UTC+14 with its clock held. The API is faked: no vendor or account is
// used. MAGPIE_QUOTA_ASSETS points at older assets to see it fail.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { test } = require("node:test");
const { chromium, webkit } = require("playwright");

const assets = process.env.MAGPIE_QUOTA_ASSETS || path.resolve(__dirname, "../assets");
const ZONES = [{ tz: "UTC", off: 0 }, { tz: "Pacific/Kiritimati", off: 14 }];
const LANGS = ["en", "zh", "zh-TW", "ja", "de"];
const H = 3600e3, D = 24 * H;
// a wall-clock time in the zone, as an instant
const at = (z, day, hour, min = 0) => Date.UTC(2026, 11, day, hour, min) - z.off * H;
// the zone's day of an instant, as Go's credits-daily.json keys it
const dayOf = (z, ms) => new Date(ms + z.off * H).toISOString().slice(0, 10);

// the cards as /api/usage/quotas sends them, windows and days in the shapes
// the plugins and withDailyCredits write (credit-days.test.cjs,
// usage-daily-hide.test.cjs)
function quotas(z, now) {
  const today = dayOf(z, now), yday = dayOf(z, now - D), since = dayOf(z, now - 5 * D);
  const readAt = new Date(now - 60e3).toISOString(), resetsAt = new Date(now + 20 * D).toISOString();
  const month = (name, amount, limit, extra) => ({ name, used: (100 * amount) / limit, display: `${amount} / ${limit}`, amount, limit, unit: "credits", span: 30 * 24 * 3600, resetsAt, ...extra });
  const days = (window, list, unit) => ({ since, days: list, window, ...(unit ? { unit } : {}) });
  return [
    { provider: "workbuddy", name: "WorkBuddy", icon: "workbuddy-color", plan: "Free", user: "lei@example.com", readAt,
      windows: [{ name: "Credits", used: 8.9, display: "500.52 / 5600", resetsAt }],
      daily: days("Credits", [{ day: yday, used: 40 }, { day: today, used: 12.5 }]) },
    { provider: "qoder", name: "Qoder", plan: "Pro", user: "q@example.com", readAt,
      windows: [{ name: "Credits", used: 10, display: "300 / 3000 credits", resetsAt }, { name: "Add-on credits", used: 50, display: "50 / 100 credits", resetsAt }],
      daily: days("Credits", [{ day: today, used: 4 }]), moreDaily: [days("Add-on credits", [{ day: today, used: 1.5 }])] },
    { provider: "cursor", name: "Cursor", plan: "Pro", user: "c@example.com", readAt,
      windows: [{ name: "On-demand", used: 25, display: "$5 / $20", resetsAt }],
      daily: days("On-demand", [{ day: today, used: 3.2 }], "usd") },
    { provider: "trae-cn", name: "Trae CN", plan: "Pro", user: "trae@example.com", readAt,
      windows: [month("Credits", 100, 1000)],
      daily: days("Credits", [{ day: yday, used: 7 }]) },
    { provider: "open-design", name: "Open Design", plan: "Plus", user: "od@example.com", readAt,
      windows: [month("Credits", 0, 500)],
      daily: days("Credits", []) },
    { provider: "zcode", name: "ZCode", plan: "Lite", user: "z@example.com", readAt,
      windows: [month("Credits", 20, 200)] },
    // as the Kiro plugin draws an account with overage on and one region
    // enabled, the region's rows hidden on the Usage page (Will on Discord)
    { provider: "kiro", name: "Kiro", icon: "kiro-color", plan: "Power", user: "will@example.com", readAt,
      windows: [month("Credits", 10000, 10000, { aside: true }), month("Overage", 2589.24, 37500), month("Credits (us-east-1)", 10000, 10000, { aside: true }), month("Overage (us-east-1)", 2589.24, 37500, { aside: true })],
      daily: days("Credits", [{ day: today, used: 400 }]),
      moreDaily: [days("Overage", [{ day: today, used: 90 }]), days("Credits (us-east-1)", [{ day: today, used: 400 }]), days("Overage (us-east-1)", [{ day: today, used: 90 }])] },
    // Qoder CN with its Add-on credits row hidden: one pool left
    { provider: "qoder-cn", name: "Qoder CN", plan: "Pro", user: "qcn@example.com", readAt,
      windows: [{ name: "Credits", used: 20, display: "600 / 3000 credits", resetsAt }, { name: "Add-on credits", used: 10, display: "10 / 100 credits", resetsAt }],
      daily: days("Credits", [{ day: today, used: 6 }]), moreDaily: [days("Add-on credits", [{ day: today, used: 2 }])] },
  ];
}
const HIDDEN = ["kiro|Credits (us-east-1)", "kiro|Overage (us-east-1)", "qoder-cn|Add-on credits"];

function serve(lang, data) {
  const settings = { theme: "light", lang, tray: "panel", quotaLeft: false, currency: "usd", usageWindowsHidden: HIDDEN };
  return async (route) => {
    const url = new URL(route.request().url()), json = (body) => route.fulfill({ json: body });
    if (url.pathname === "/boot.js") return route.fulfill({ contentType: "text/javascript", body: `window.bootPrefs = ${JSON.stringify({ lang, theme: "light", web: true })};` });
    if (url.pathname === "/wails/runtime.js") return route.fulfill({ contentType: "text/javascript", body: "export const Window = {};" });
    if (url.pathname === "/api/state" && url.searchParams.get("last")) return json({ agents: [], profiles: [], settings, last: true });
    if (url.pathname === "/api/state") return json({ agents: [], profiles: [], settings });
    if (url.pathname === "/api/settings") return json(settings);
    if (url.pathname === "/api/providers") return json({ providers: [], presets: [], excluded: [], gateway: { running: true, window: true } });
    if (url.pathname === "/api/usage/quotas") return json(data);
    if (url.pathname === "/api/usage/quotas/history") return json([]);
    if (url.pathname === "/api/usage") return json({ calls: 0, cost: 0, days: [], agents: [], models: [], keys: [] });
    if (url.pathname === "/api/groups") return json({ groups: [], models: [] });
    if (url.pathname === "/api/plugins") return json({ plugins: [] });
    if (url.pathname.startsWith("/api/")) return json({});
    const file = path.join(assets, url.pathname === "/" ? "index.html" : url.pathname);
    const contentType = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" }[path.extname(file)];
    try { await route.fulfill({ body: await fs.readFile(file), contentType }); }
    catch { await route.fulfill({ status: 404, body: "" }); }
  };
}

const card = (id) => `#panelQuota .pq-card[data-card="${id}"]`;

async function open(t, browser, { lang, width, z, now, stored = {} }) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce", timezoneId: z.tz });
  t.after(() => ctx.close());
  const page = await ctx.newPage();
  page.setDefaultTimeout(5000);
  page.setDefaultNavigationTimeout(60000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.clock.setFixedTime(now);
  await page.addInitScript((kv) => { try { for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v); } catch {} }, { "magpie.panelTab": "usage", ...stored });
  await page.route("**/*", serve(lang, quotas(z, now)));
  await page.goto("http://magpie.test/?mode=panel");
  // every card is drawn in one pass: the last one's there, so are the rest
  await page.locator(`${card("kiro|will@example.com")} ${stored["magpie.panelCompact"] ? ".pc-name" : ".pq-ring"}`).first().waitFor();
  return { page, errors };
}

// what each card's credits lines say: [name, figure, tooltip] a line
const lines = (page, id) => page.locator(`${card(id)} > .credit-days`).evaluateAll((ls) => ls.map((l) => [l.querySelector(".cd-head > span").textContent, l.querySelector(".cd-head > b").textContent, l.querySelector(".cd-head > span").title, !!l.querySelector(".cd-bars, .cd-note")]));
// what the Usage page would say for the same pool, in the page's language
const want = (page, rows) => page.evaluate((rows) => rows.map(([title, pool, n, unit, since]) => {
  const num = unit ? new Intl.NumberFormat(intlLang(), { style: "currency", currency: unit.toUpperCase() }).format(n) : n.toLocaleString(intlLang());
  const date = new Date(since + "T12:00:00").toLocaleDateString(intlLang(), { month: "short", day: "numeric" });
  return [t(title) + (pool ? " · " + t(pool) : ""), t("{n} today", { n: num }), t("Counted from magpie's readings of the vendor's meter, since {date}: what is used while magpie isn't reading it is counted on the day it next does", { date }), false];
}), rows);

for (const engine of (process.env.BROWSER ? [process.env.BROWSER] : ["chromium", "webkit"])) {
  for (const lang of LANGS) {
    for (const width of [440, 360]) {
      test(`${engine} ${lang} ${width}px: each allowance card says what its credits pools used today`, async (t) => {
        const browser = await (engine === "webkit" ? webkit.launch() : chromium.launch({ channel: "chromium" }));
        t.after(() => browser.close());
        for (const z of ZONES) {
          const now = at(z, 5, 15), since = dayOf(z, now - 5 * D);
          const { page, errors } = await open(t, browser, { lang, width, z, now });
          const say = async (id) => lines(page, id);
          assert.deepEqual(await say("workbuddy|lei@example.com"), await want(page, [["Credits used per day", "", 12.5, "", since]]), `${z.tz}: WorkBuddy says today's 12.5, not yesterday's 40`);
          assert.deepEqual(await say("qoder|q@example.com"), await want(page, [["Credits used per day", "Credits", 4, "", since], ["Credits used per day", "Add-on credits", 1.5, "", since]]), `${z.tz}: Qoder says each pool, named`);
          assert.deepEqual(await say("cursor|c@example.com"), await want(page, [["Spent per day", "", 3.2, "usd", since]]), `${z.tz}: Cursor's pool counts money`);
          assert.deepEqual(await say("trae-cn|trae@example.com"), await want(page, [["Credits used per day", "", 0, "", since]]), `${z.tz}: a pool used only yesterday says 0 today`);
          assert.deepEqual(await say("open-design|od@example.com"), await want(page, [["Credits used per day", "", 0, "", since]]), `${z.tz}: a pool with no day used says 0 today`);
          assert.deepEqual(await say("zcode|z@example.com"), [], `${z.tz}: a card with no days counted has no line`);
          assert.deepEqual(await say("kiro|will@example.com"), await want(page, [["Credits used per day", "Credits", 400, "", since], ["Credits used per day", "Overage", 90, "", since]]), `${z.tz}: Kiro's hidden region rows take their lines`);
          assert.deepEqual(await say("qoder-cn|qcn@example.com"), await want(page, [["Credits used per day", "", 6, "", since]]), `${z.tz}: Qoder CN's hidden Add-on row takes its line, and the pool left is not named`);
          if (lang !== "en") assert.ok(!(await say("workbuddy|lei@example.com"))[0][0].includes("Credits used per day"), `said in ${lang}`);
          // each line spans the card under the rings, its figure whole
          const fit = await page.locator("#panelQuota .pq-card:has(> .credit-days)").evaluateAll((cs) => cs.flatMap((c) => {
            const s = getComputedStyle(c), inner = c.getBoundingClientRect(), who = c.querySelector(".pq-who").getBoundingClientRect();
            const right = inner.right - parseFloat(s.paddingRight);
            return [...c.querySelectorAll(":scope > .credit-days")].map((l) => {
              const r = l.getBoundingClientRect(), b = l.querySelector(".cd-head > b"), br = b.getBoundingClientRect();
              const bad = [];
              if (Math.abs(r.left - who.left) > 1) bad.push(`starts at ${r.left}, the name at ${who.left}`);
              if (Math.abs(r.right - right) > 1) bad.push(`ends at ${r.right}, the card's room at ${right}`);
              if (br.right > right + 0.5 || b.scrollWidth > b.clientWidth + 1) bad.push(`its figure is cut (${b.textContent})`);
              if (c.scrollWidth > c.clientWidth + 1) bad.push("the card runs over");
              return bad.length ? `${c.dataset.card}: ${bad.join("; ")}` : "";
            }).filter(Boolean);
          }));
          assert.deepEqual(fit, [], `${z.tz}: every line spans its card`);
          assert.deepEqual(errors, []);
        }
      });
    }
    test(`${engine} ${lang} 360px: today alone, at local midnight and whatever the periods`, async (t) => {
      const browser = await (engine === "webkit" ? webkit.launch() : chromium.launch({ channel: "chromium" }));
      t.after(() => browser.close());
      for (const z of ZONES) {
        // five minutes into the zone's day, which in UTC+14 is still
        // yesterday in UTC: today is the computer's own day
        const now = at(z, 5, 0, 5), since = dayOf(z, now - 5 * D);
        const { page, errors } = await open(t, browser, { lang, width: 360, z, now });
        assert.deepEqual(await lines(page, "workbuddy|lei@example.com"), await want(page, [["Credits used per day", "", 12.5, "", since]]), `${z.tz}: at 00:05 today is the new day, not yesterday's 40`);
        assert.deepEqual(await lines(page, "trae-cn|trae@example.com"), await want(page, [["Credits used per day", "", 0, "", since]]), `${z.tz}: at 00:05 a pool used only yesterday says 0`);
        assert.deepEqual(errors, []);
      }
      // the window's Usage page and the panel's Usage tab on 7 days
      const z = ZONES[0], now = at(z, 5, 15), since = dayOf(z, now - 5 * D);
      const week = await open(t, browser, { lang, width: 360, z, now, stored: { "magpie.usagePeriod": "7d", "magpie.panelUsePeriod": "7d" } });
      assert.deepEqual(await lines(week.page, "workbuddy|lei@example.com"), await want(week.page, [["Credits used per day", "", 12.5, "", since]]), "the periods picked elsewhere don't reach the panel's line");
      assert.deepEqual(week.errors, []);
      // Minimal: one line a window, no credits line
      const minimal = await open(t, browser, { lang, width: 360, z, now, stored: { "magpie.panelCompact": "true" } });
      assert.equal(await minimal.page.locator("#panelQuota .credit-days").count(), 0, "Minimal draws no credits line");
      assert.deepEqual(minimal.errors, []);
    });
  }
}
