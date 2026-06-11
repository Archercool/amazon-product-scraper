#!/usr/bin/env node
/**
 * Scrape Amazon product page using Playwright (headless Chromium).
 * Extracts: title, ASIN, images, price, bullet points,
 * description, features, specifications.
 *
 * Usage:
 *   node scrape_amazon.cjs --url <product_url> --output <data.json> [--zip <zipcode>]
 *
 * Examples:
 *   node scrape_amazon.cjs --url "https://www.amazon.com/dp/B0BS1RT9S2" --output product.json
 *   node scrape_amazon.cjs --url "https://www.amazon.com/dp/B0BS1RT9S2" --output product.json --zip 10010
 */

const path = require("path");
const fs = require("fs");
const { execSync } = require("child_process");

// ---- Resolve Playwright module -------------------------------------------
function resolvePlaywright() {
  const candidates = [
    path.join(process.env.APPDATA, "..", "Roaming", "npm", "node_modules", "playwright"),
    path.join(__dirname, "..", "node_modules", "playwright"),
    "/usr/local/lib/node_modules/playwright",
  ];
  for (const p of candidates) {
    const resolved = path.resolve(p);
    try { if (fs.statSync(resolved)) return require(resolved); } catch (_) {}
  }
  return null;
}

let pw = resolvePlaywright();
if (!pw) {
  console.log("Playwright not found. Installing...");
  try {
    execSync("npm install -g playwright", { stdio: "inherit" });
    pw = resolvePlaywright();
  } catch (e) {
    console.error("Failed to install Playwright:", e.message);
    console.error("Install manually: npm install -g playwright");
    process.exit(1);
  }
}
if (!pw) { console.error("Could not resolve Playwright module."); process.exit(1); }

const { chromium } = pw;

// ---- US cookies for bypassing geo-blocking --------------------------------
const US_COOKIES = [
  { name: "i18n-prefs", value: "USD", domain: ".amazon.com", path: "/" },
  { name: "session-id",   value: "135-1234567-1234567", domain: ".amazon.com", path: "/" },
  { name: "session-id-time", value: "2082787201", domain: ".amazon.com", path: "/" },
  { name: "ubid-main",   value: "135-1234567-1234567", domain: ".amazon.com", path: "/" },
];

// ---- Extract product data from the rendered page -------------------------
function extractData() {
  return {
    title: document.getElementById("productTitle")?.textContent?.trim() || null,

    asin: document.querySelector('input[name="ASIN"]')?.value || null,

    main_image_urls: (() => {
      const li = document.getElementById("landingImage");
      if (!li) return [];
      const dyn = li.getAttribute("data-a-dynamic-image");
      if (!dyn) return li.src ? [li.src] : [];
      try { return Object.keys(JSON.parse(dyn)); } catch(e) { return [li.src].filter(Boolean); }
    })(),

    additional_image_urls: (() => {
      const alt = document.getElementById("altImages");
      if (!alt) return [];
      const urls = new Set();
      alt.querySelectorAll("img").forEach(img => {
        const dyn = img.getAttribute("data-a-dynamic-image");
        if (dyn) { try { const k = Object.keys(JSON.parse(dyn))[0]; if (k) urls.add(k); } catch(e) {} }
        else if (img.src?.includes("media-amazon")) {
          urls.add(img.src.replace(/\._AC_US\d+\.(jpg|webp|png)/, ".$1"));
        }
      });
      return [...urls];
    })(),

    price: (() => {
      const ps = document.querySelector(".a-price-symbol");
      const pw = document.querySelector(".a-price-whole");
      const pf = document.querySelector(".a-price-fraction");
      if (!pw) return null;
      const symbol = ps?.textContent?.trim() || "";
      const whole = pw.textContent.trim();
      const frac = pf ? "." + pf.textContent.trim() : "";
      return symbol + whole.replace(/[^0-9]/g, "") + frac;
    })(),

    bullet_points: (() => {
      const items = document.querySelectorAll("#feature-bullets .a-list-item");
      return items.length ? Array.from(items).map(b => b.textContent.trim()) : [];
    })(),

    description: (() => {
      const desc = document.getElementById("productDescription")
        || document.getElementById("aplus")
        || document.getElementById("aplus_feature_div");
      return desc?.textContent?.trim() || null;
    })(),

    features: (() => {
      const sel = "#productFactsDesktopExpander li, #aboutFactsDesktopExpander li";
      const items = document.querySelectorAll(sel);
      return items.length ? Array.from(items).map(i => i.textContent.trim()).filter(Boolean) : [];
    })(),

    specifications: (() => {
      const r = {};
      const sel = "#productDetails_techSpec_section_1 table, #productDetails_detailBullets_sections1 table, #productOverview_feature_div table";
      const tbl = document.querySelector(sel);
      if (tbl) {
        tbl.querySelectorAll("tr").forEach(row => {
          const cells = row.querySelectorAll("td, th");
          if (cells.length >= 2) r[cells[0].textContent.trim().replace(/:$/, "")] = cells[1].textContent.trim();
        });
      }
      if (!Object.keys(r).length) {
        const ov = document.getElementById("productOverview_feature_div");
        if (ov) {
          ov.querySelectorAll("tr, .a-row").forEach(row => {
            const cells = row.querySelectorAll("td, th");
            if (cells.length >= 2) r[cells[0].textContent.trim().replace(/:$/, "")] = cells[1].textContent.trim();
          });
        }
      }
      return r;
    })(),
  };
}

// ---- Extract ASIN from URL -----------------------------------------------
function extractAsin(url) {
  const m = url.match(/\/dp\/([A-Z0-9]{10})/);
  return m ? m[1] : null;
}

// ---- Main ----------------------------------------------------------------
async function main() {
  // Parse args
  const args = process.argv.slice(2);
  let url, outputPath, zipCode;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--url" && i + 1 < args.length) url = args[i + 1];
    if (args[i] === "--output" && i + 1 < args.length) outputPath = args[i + 1];
    if (args[i] === "--zip" && i + 1 < args.length) zipCode = args[i + 1];
  }
  if (!url || !outputPath) {
    console.error("Usage: node scrape_amazon.cjs --url <URL> --output <data.json> [--zip <zipcode>]");
    process.exit(1);
  }

  const asin = extractAsin(url);
  if (!asin) console.log("WARNING: Could not extract ASIN from URL");

  // Launch browser
  const browser = await chromium.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-blink-features=AutomationControlled"],
  });

  const context = await browser.newContext({
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36",
    viewport: { width: 1280, height: 800 },
    locale: "en-US",
    timezoneId: "America/New_York",
  });

  // Set US cookies to bypass geo-blocking
  if (url.includes("amazon.com")) {
    await context.addCookies(US_COOKIES);
  }

  const page = await context.newPage();
  await page.addInitScript(() => { Object.defineProperty(navigator, "webdriver", { get: () => false }); });

  console.log("Navigating to:", url);
  await page.goto(url, { waitUntil: "load", timeout: 30000 }).catch(() => {});
  await page.waitForSelector("#productTitle", { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(2000);

  // Handle geo-blocking interstitial (fallback if cookies don't work)
  const contBtn = await page.$("text=Continue shopping");
  if (contBtn) {
    console.log("Geo-blocking detected, clicking Continue shopping...");
    await contBtn.click();
    await page.waitForTimeout(4000);
    await page.waitForSelector("#productTitle", { timeout: 15000 }).catch(() => {});
  }

  // ---- Set delivery zip code (optional) ----
  if (zipCode) {
    console.log(`Setting delivery zip code to ${zipCode}...`);
    await page.evaluate(() => {
      const btn = document.querySelector("#nav-global-location-popover-link");
      if (btn) btn.click();
    });
    await page.waitForTimeout(2000);

    const zipInput = await page.$("#GLUXZipUpdateInput");
    if (zipInput) {
      await zipInput.click({ force: true });
      await zipInput.fill(zipCode);
      await page.waitForTimeout(500);
      // Try clicking the Apply/Update button
      const applyBtn = await page.$("#GLUXZipUpdate, #GLUXZipUpdate > input, #GLUXZipUpdate > button");
      if (applyBtn) {
        await applyBtn.click({ force: true }).catch(() => {});
        await page.waitForTimeout(2000);
      }
      console.log("Zip code set to", zipCode);
    } else {
      console.log("Could not find zip code input (may need to be logged in)");
    }
  }

  // ---- Extract data ----
  console.log("Extracting product data...");
  const data = await page.evaluate(extractData);
  data.product_url = page.url();
  data.asin = data.asin || asin;
  data.asin_guessed = !data.asin;

  // Add clean main_image URL (remove size suffix - use largest)
  if (data.main_image_urls && data.main_image_urls.length > 0) {
    const largest = data.main_image_urls.reduce((a, b) => (a.length > b.length ? a : b));
    data.main_image = largest.replace(/\._(AC|SL)\w+\.jpg/g, ".jpg");
  }

  // ---- Save ----
  const outputFullPath = path.resolve(outputPath);
  const outDir = path.dirname(outputFullPath);
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

  fs.writeFileSync(outputFullPath, JSON.stringify(data, null, 2), "utf-8");
  console.log(`Product data saved: ${outputFullPath}`);
  console.log(`ASIN: ${data.asin}`);
  console.log(`Title: ${data.title?.substring(0, 60)}...`);
  console.log(`Price: ${data.price}`);
  console.log(`Images: ${(data.main_image_urls || []).length} main + ${(data.additional_image_urls || []).length} additional`);

  await browser.close();
}

main().catch(e => { console.error("Error:", e.message); process.exit(1); });
