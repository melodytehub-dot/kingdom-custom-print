/**
 * Shop page layout + storefront alignment regression.
 *
 * Covers the sliding category tabs, filter toolbar, product-card swatches,
 * mobile cart ordering, real-image fallbacks, wishlist header, contact notice
 * and related-products header on desktop and phone widths.
 */
import { chromium } from "playwright";

const base = process.env.QA_BASE ?? "http://localhost:3100";
const allowMissing = process.env.QA_ALLOW_MISSING_ASSETS === "1";
const browser = await chromium.launch({ channel: process.env.QA_BROWSER ?? "chrome", headless: true });
let failures = 0;
let passes = 0;
const check = (name, ok, detail = "") => {
  if (ok) passes += 1;
  else failures += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};
const cartItem = {
  id: "qa-shop-layout-item",
  productId: 1,
  productSlug: "crown-classic-tee",
  productName: "Crown Classic Tee",
  productKind: "tee",
  saleMode: "customizable",
  colorSlug: "white",
  colorName: "White",
  colorHex: "#FFFFFF",
  sidesUsed: ["front"],
  design: { front: [], back: [] },
  designNotes: "",
  previewFront: null,
  previewBack: null,
  lines: [{ label: "M", qty: 2 }],
  surcharges: {},
  unitPrice: 14,
  total: 28,
  quantity: 2,
  createdAt: Date.now(),
};
const tinyPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lP2tAAAAAElFTkSuQmCC";

async function open(viewport, options = {}) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript(({ cart, preview }) => {
    localStorage.setItem("kcp.promoPopup.v1", String(Date.now()));
    if (cart) {
      const item = { ...cart, previewFront: preview ? preview : null };
      localStorage.setItem("kcp.cart.v1", JSON.stringify([item]));
    }
  }, { cart: options.cart ? cartItem : null, preview: options.preview ?? null });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return { context, page, errors };
}

async function tabsReady(page) {
  await page.locator(".shop-tabs.is-ready").waitFor({ state: "visible", timeout: 20000 });
  await page.waitForTimeout(120);
}

async function indicatorAligned(page) {
  return page.evaluate(() => {
    const active = document.querySelector(".shop-tab.is-active")?.getBoundingClientRect();
    const pill = document.querySelector(".shop-tab-indicator")?.getBoundingClientRect();
    return Boolean(
      active &&
        pill &&
        Math.abs(active.left - pill.left) <= 2 &&
        Math.abs(active.right - pill.right) <= 2 &&
        active.width > 40
    );
  });
}

try {
  /* 1. Shop layout across widths */
  for (const width of [320, 390, 768, 820, 1024, 1440]) {
    const { context, page, errors } = await open({ width, height: 900 });
    await page.goto(`${base}/shop`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await tabsReady(page);
    await page.locator(".mm-card").first().waitFor();
    const layout = await page.evaluate(() => {
      const vw = window.innerWidth;
      const head = document.querySelector(".shop-head")?.getBoundingClientRect();
      const hero = document.querySelector(".shop-hero")?.getBoundingClientRect();
      const grid = document.querySelector(".shop-grid")?.getBoundingClientRect();
      const tools = document.querySelector(".shop-tools")?.getBoundingClientRect();
      const selects = [...document.querySelectorAll(".shop-select")].map((el) => el.getBoundingClientRect());
      const cards = [...document.querySelectorAll(".mm-card")];
      const firstTop = cards[0]?.getBoundingClientRect().top;
      const firstRow = cards.filter((card) => Math.abs(card.getBoundingClientRect().top - firstTop) < 2);
      const bottoms = firstRow.map((card) => card.querySelector(".mm-card-bottom-btn")?.getBoundingClientRect().bottom ?? 0);
      let swatchOverflow = 0;
      let swatchCut = 0;
      cards.forEach((card) => {
        const wrap = card.querySelector(".mm-card-swatches");
        if (!wrap) return;
        if (wrap.scrollWidth > wrap.clientWidth + 1) swatchOverflow += 1;
        const cr = card.getBoundingClientRect();
        wrap.querySelectorAll(".mm-swatch-dot, span").forEach((dot) => {
          const r = dot.getBoundingClientRect();
          if (r.width > 0 && (r.right > cr.right - 1 || r.left < cr.left + 1)) swatchCut += 1;
        });
      });
      return {
        overflow: document.documentElement.scrollWidth - vw,
        headLeft: head ? Math.round(head.left) : -1,
        headRight: head ? Math.round(head.right) : -1,
        headHeight: head ? Math.round(head.height) : 0,
        heroLeft: hero ? Math.round(hero.left) : -1,
        heroRight: hero ? Math.round(hero.right) : -1,
        heroHeight: hero ? Math.round(hero.height) : 0,
        heroBelowHead: Boolean(hero && head && hero.bottom <= head.top + 1),
        heroHeadline: document.querySelector(".shop-hero h1")?.textContent?.trim() ?? "",
        heroActions: document.querySelectorAll(".shop-hero-actions a").length,
        h1Count: document.querySelectorAll("h1").length,
        selectRight: selects.length ? Math.round(Math.max(...selects.map((s) => s.right))) : -1,
        selectLeft: selects.length ? Math.round(Math.min(...selects.map((s) => s.left))) : -1,
        selectBottom: selects.length ? Math.round(Math.max(...selects.map((s) => s.bottom))) : 0,
        gridTop: grid ? Math.round(grid.top) : 0,
        toolsBottom: tools ? Math.round(tools.bottom) : 0,
        rowCards: firstRow.length,
        aligned: bottoms.length > 0 && bottoms.every((b) => Math.abs(b - bottoms[0]) < 1.5),
        swatchOverflow,
        swatchCut,
      };
    });
    const tiles = await page.locator(".shop-directory > a").evaluateAll(links =>
      links.map(link => {
        const { x, y, width } = link.getBoundingClientRect();
        return { x, y, width, name: link.textContent.trim() };
      })
    );
    check("Shop starts with T-Shirts and hides totals", tiles[0]?.name === "T-Shirts" &&
      await page.locator(".shop-tab-count, .shop-head-facts").count() === 0);
    if (width < 800) {
      check(`Full-width lead tile with paired categories at ${width}px`,
        tiles.length >= 3 && tiles[0].width >= 2 * tiles[1].width &&
        tiles[1].y === tiles[2].y && tiles[1].x < tiles[2].x);
    }
    check(`shop has no horizontal overflow at ${width}px`, layout.overflow <= 1, `${layout.overflow}px`);
    check(`shop hero header shows one headline and two actions at ${width}px`,
      /Find Your Next Favorite/.test(layout.heroHeadline) && layout.heroActions === 2 && layout.h1Count === 1,
      `${layout.heroHeadline} / ${layout.heroActions} actions / ${layout.h1Count} h1`);
    check(`shop hero header keeps side gutters and sits above the catalog at ${width}px`,
      layout.heroLeft >= 12 && layout.heroRight <= width - 12 && layout.heroBelowHead && layout.heroHeight > 200 && layout.heroHeight <= (width < 800 ? 360 : 430),
      `${layout.heroLeft}..${layout.heroRight}, ${layout.heroHeight}px`);
    check(`shop header keeps side gutters at ${width}px`, layout.headLeft >= 12 && layout.headRight <= width - 12, `${layout.headLeft}..${layout.headRight}`);
    check(`shop header stays compact at ${width}px`, width >= 820 ? layout.headHeight <= 230 : layout.headHeight <= 300, `${layout.headHeight}px`);
    check(`shop controls fit above grid at ${width}px`, layout.selectLeft >= 12 && layout.selectRight <= width - 12 && layout.toolsBottom <= layout.gridTop + 1, `selects ${layout.selectLeft}..${layout.selectRight}, tools ${layout.toolsBottom}, grid ${layout.gridTop}`);
    check(`shop active tab indicator aligns at ${width}px`, await indicatorAligned(page));
    check(`shop first-row card buttons align at ${width}px`, layout.aligned, `${layout.rowCards} cards`);
    check(`product swatches are not clipped at ${width}px`, layout.swatchOverflow === 0 && layout.swatchCut === 0, `${layout.swatchOverflow} scrollers, ${layout.swatchCut} cut dots`);
    check(`shop renders without script errors at ${width}px`, errors.length === 0, errors[0] ?? "");
    await context.close();
  }

  /* 2. Sliding tabs + filters on desktop */
  {
    const { context, page, errors } = await open({ width: 1440, height: 900 });
    await page.goto(`${base}/shop`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await tabsReady(page);
    check("All Products is the initial active tab", (await page.locator(".shop-tab.is-active").innerText()).includes("All Products"));
    await page.locator(".shop-tab").filter({ hasText: "Sweatshirts" }).click();
    await page.waitForURL(/category=sweatshirts/, { timeout: 15000 });
    await page.waitForFunction(() => document.querySelector(".shop-tab.is-active")?.textContent?.includes("Sweatshirts"));
    await page.waitForTimeout(450);
    check("clicking a category tab updates the URL and active pill", page.url().includes("category=sweatshirts"));
    check("sliding indicator lands on the selected tab", await indicatorAligned(page));
    check("category tab filters the product grid", (await page.locator(".mm-card").count()) === 2, `${await page.locator(".mm-card").count()} cards`);
    check("category header reflects the active collection", (await page.locator(".shop-head h1").innerText()) === "Shop Sweatshirts" && (await page.locator(".shop-head .kcp-eyebrow").innerText()) === "Sweatshirts");
    check("category view hides the main hero header", (await page.locator(".shop-hero").count()) === 0);
    check("Product counts are hidden", await page.locator(".shop-tab-count, .shop-head-facts").count() === 0);
    await page.locator(".shop-tab").filter({ hasText: "T-Shirts" }).click();
    await page.waitForURL(/category=t-shirts/, { timeout: 15000 });
    await page.waitForFunction(() => document.querySelectorAll(".mm-card").length === 14);
    await page.waitForTimeout(450);
    check("sliding indicator follows a second tab change", await indicatorAligned(page));
    check("T-Shirts tab fits in one line", await page.locator(".shop-tab.is-active").evaluate((el) => el.scrollWidth <= el.clientWidth + 1));

    // Style source resets when changing category through a tab.
    await page.goto(`${base}/shop?kind=tee`, { waitUntil: "domcontentloaded" });
    await tabsReady(page);
    check("legacy kind links select the matching Style value", (await page.locator(".shop-filter-style select").inputValue()) === "tee" && (await page.locator(".mm-card").count()) === 13);
    await page.locator(".shop-tab").filter({ hasText: "Sweatshirts" }).click();
    await page.waitForURL(/category=sweatshirts/, { timeout: 15000 });
    await page.waitForFunction(
      () => document.querySelectorAll(".mm-card").length === 2 && !location.search.includes("kind="),
      undefined,
      { timeout: 15000 }
    ).catch(() => {});
    await page.waitForTimeout(450);
    check("changing category clears a conflicting style filter", !page.url().includes("kind=") && (await page.locator(".mm-card").count()) === 2);

    // Brand, style, sort and clear.
    await page.goto(`${base}/shop`, { waitUntil: "domcontentloaded" });
    await tabsReady(page);
    await page.locator(".shop-filter-brand select").selectOption("gildan");
    await page.waitForURL(/brand=gildan/, { timeout: 15000 });
    await page.waitForFunction(() => document.querySelectorAll(".mm-card").length === 4);
    check("brand filter narrows the grid", (await page.locator(".shop-filter-brand select").inputValue()) === "gildan" && (await page.locator(".mm-card").count()) === 4);
    await page.locator(".shop-filter-style select").selectOption("longsleeve");
    await page.waitForURL(/kind=longsleeve/, { timeout: 15000 });
    await page.locator(".shop-empty h2").waitFor({ timeout: 15000 });
    check("combined filters show a friendly empty state", (await page.locator(".shop-empty h2").innerText()).toLowerCase().includes("no blanks match"));
    await page.locator(".shop-filter-style select").selectOption("");
    await page.waitForFunction(() => document.querySelectorAll(".mm-card").length === 4);
    await page.locator("#shop-sort").selectOption("name");
    await page.waitForURL(/sort=name/, { timeout: 15000 });
    await page.waitForFunction(() => document.querySelector(".shop-filter-brand select")?.value === "gildan");
    const sortedNames = await page.locator(".mm-card-title").allTextContents();
    check("sort keeps brand filter and orders products", page.url().includes("brand=gildan") && JSON.stringify(sortedNames) === JSON.stringify([...sortedNames].sort((a, b) => a.localeCompare(b))), sortedNames.join(" | "));
    await page.locator(".shop-clear").click();
    await page.waitForURL((url) => url.pathname === "/shop" && url.search === "", { waitUntil: "commit", timeout: 30000 });
    await page.waitForFunction(() => document.querySelectorAll(".mm-card").length === 20);
    const cleared = await page.evaluate(() => ({
      brand: document.querySelector(".shop-filter-brand select")?.value,
      style: document.querySelector(".shop-filter-style select")?.value,
      sort: document.querySelector("#shop-sort")?.value,
      results: document.querySelector(".shop-results")?.textContent?.replace(/\s+/g, " ").trim(),
    }));
    check("Clear filters resets the URL, grid and controls", cleared.brand === "" && cleared.style === "" && cleared.sort === "featured" && cleared.results === "Shop all styles", JSON.stringify(cleared));

    for (const [kind, count] of [["fleece", 2], ["hoodie", 1], ["cap", 1], ["tote", 1], ["mug", 1], ["polo", 1]]) {
      await page.goto(`${base}/shop?kind=${kind}`, { waitUntil: "domcontentloaded" });
      await tabsReady(page);
      const ok = (await page.locator(".shop-filter-style select").inputValue()) === kind && (await page.locator(".mm-card").count()) === count;
      check(`deep link kind=${kind} stays selectable and filtered`, ok);
    }

    await page.goto(`${base}/shop?q=hoodie`, { waitUntil: "domcontentloaded" });
    await tabsReady(page);
    check("search results show a matching heading and clear link", (await page.locator(".mm-card").count()) === 1 && /Results for/i.test(await page.locator(".shop-head h1").innerText()) && (await page.locator(".shop-clear").count()) === 1);
    await page.goto(`${base}/shop?q=zzzznotfound`, { waitUntil: "domcontentloaded" });
    await tabsReady(page);
    check("empty search shows a search-specific empty state", (await page.locator(".shop-empty h2").count()) === 1);
    await page.goto(`${base}/shop?sort=bogus&kind=bogus&category=bogus`, { waitUntil: "domcontentloaded" });
    await tabsReady(page);
    check("unknown query values fall back safely", (await page.locator(".mm-card").count()) === 20 && (await page.locator("#shop-sort").inputValue()) === "featured" && (await page.locator(".shop-filter-style select").inputValue()) === "");
    check("shop interactions raise no script errors", errors.length === 0, errors[0] ?? "");
    await context.close();
  }

  /* 3. Phone tab strip and active-tab visibility */
  {
    const { context, page } = await open({ width: 390, height: 844 });
    await page.goto(`${base}/shop?category=accessories`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await tabsReady(page);
    await page.waitForTimeout(450);
    const mobile = await page.evaluate(() => {
      const active = document.querySelector(".shop-tab.is-active")?.getBoundingClientRect();
      const viewport = document.querySelector(".shop-tabs-viewport")?.getBoundingClientRect();
      const vp = document.querySelector(".shop-tabs-viewport");
      const arrow = document.querySelector(".shop-tabs-arrow");
      return {
        inside: Boolean(active && viewport && active.left >= viewport.left - 1 && active.right <= viewport.right + 1),
        scrollable: Boolean(vp && vp.scrollWidth > vp.clientWidth + 10),
        arrowsHidden: !arrow || getComputedStyle(arrow).display === "none",
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    check("phone tab strip scrolls horizontally", mobile.scrollable);
    check("active category tab scrolls fully into view on load", mobile.inside);
    check("phone tab strip hides arrow buttons and avoids page overflow", mobile.arrowsHidden && mobile.overflow <= 1, JSON.stringify(mobile));
    await context.close();
  }

  /* 4. Shared fixes: home tabs, wishlist, contact, related products, cart */
  {
    const { context, page } = await open({ width: 1440, height: 900 });
    await page.goto(base, { waitUntil: "domcontentloaded", timeout: 60000 });
    const tabsUnderline = await page.evaluate(() => {
      const active = document.querySelector(".mm-tab-btn.active");
      return active ? getComputedStyle(active, "::after").display : null;
    });
    check("home category tabs use a single underline", tabsUnderline === "none", String(tabsUnderline));

    await page.goto(`${base}/wishlist`, { waitUntil: "domcontentloaded" });
    const wishlist = await page.evaluate(() => {
      const card = document.querySelector(".page-head")?.getBoundingClientRect();
      const h1 = document.querySelector(".page-head h1")?.getBoundingClientRect();
      return { padded: Boolean(card && h1 && h1.left >= card.left + 16 && h1.top >= card.top + 12), weight: document.querySelector(".page-head h1") ? getComputedStyle(document.querySelector(".page-head h1")).fontWeight : "" };
    });
    check("wishlist header uses the padded storefront panel style", wishlist.padded && wishlist.weight === "750", JSON.stringify(wishlist));

    await page.goto(`${base}/contact`, { waitUntil: "domcontentloaded" });
    const notice = await page.evaluate(() => {
      const bar = document.querySelector(".contact-form > .banner-note")?.getBoundingClientRect();
      const fields = document.querySelector(".contact-form .field-grid")?.getBoundingClientRect();
      return bar && fields ? Math.abs(bar.width - fields.width) : -1;
    });
    check("contact notice spans the form width", notice >= 0 && notice <= 2, `${notice}px difference`);
    await context.close();
  }
  {
    const { context, page } = await open({ width: 390, height: 844 });
    await page.goto(`${base}/product/crown-classic-tee`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.locator(".pdp-related-head").waitFor({ timeout: 30000 });
    const related = await page.evaluate(() => {
      const head = document.querySelector(".pdp-related-head");
      const h2 = head?.querySelector("h2")?.getBoundingClientRect();
      const btn = head?.querySelector(".mm-btn")?.getBoundingClientRect();
      return {
        stacked: Boolean(h2 && btn && btn.top >= h2.bottom - 1),
        fits: Boolean(h2 && btn && h2.left >= 0 && btn.right <= window.innerWidth),
        btnHeight: btn ? Math.round(btn.height) : 0,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    check("related products heading stacks cleanly on a phone", related.stacked && related.fits && related.btnHeight >= 40 && related.overflow <= 1, JSON.stringify(related));
    await context.close();
  }

  /* 5. Mobile cart order + real image fallbacks */
  {
    const { context, page } = await open({ width: 390, height: 844 }, { cart: true });
    await page.goto(`${base}/cart`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.locator(".cart-row").waitFor({ timeout: 20000 });
    if (!allowMissing) {
      await page.waitForFunction(() => {
        const img = document.querySelector(".cart-thumb img");
        return Boolean(img && img.complete && img.naturalWidth > 0);
      }, undefined, { timeout: 15000 }).catch(() => {});
    }
    const order = await page.evaluate(() => {
      const top = (selector) => Math.round(document.querySelector(selector)?.getBoundingClientRect().top ?? -1);
      const img = document.querySelector(".cart-thumb img");
      return {
        head: top(".cart-head"),
        row: top(".cart-row"),
        summary: top(".cart-summary"),
        thumbSrc: img ? img.src : "",
        thumbComplete: img ? img.complete && img.naturalWidth > 0 : false,
      };
    });
    check("phone cart lists items before the summary", order.head < order.row && order.row < order.summary, JSON.stringify({ head: order.head, row: order.row, summary: order.summary }));
    check("cart thumbnail falls back to the real product photo", order.thumbSrc.includes("/img/printed-catalog/crown-classic-tee/white.webp"), order.thumbSrc.slice(0, 90));
    if (!allowMissing) check("cart fallback product photo loads", order.thumbComplete);
    await context.close();
  }
  {
    const { context, page } = await open({ width: 1440, height: 900 }, { cart: true, preview: tinyPng });
    await page.goto(`${base}/cart`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.locator(".cart-row").waitFor({ timeout: 20000 });
    const preview = await page.evaluate(() => {
      const img = document.querySelector(".cart-thumb img");
      return { src: img?.getAttribute("src") ?? "", weight: getComputedStyle(document.querySelector(".cart-head h1")).fontWeight };
    });
    check("cart uses the saved design preview when one exists", preview.src === tinyPng);
    check("cart title matches storefront heading weight", preview.weight === "750", preview.weight);
    await page.goto(`${base}/checkout`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.locator(".checkout-side").waitFor({ timeout: 20000 });
    const checkout = await page.evaluate(() => {
      const img = document.querySelector(".co-thumb img");
      return { src: img?.getAttribute("src") ?? "", weight: getComputedStyle(document.querySelector(".checkout-main h1")).fontWeight };
    });
    check("checkout summary uses the saved design preview", checkout.src === tinyPng);
    check("checkout title matches storefront heading weight", checkout.weight === "750", checkout.weight);
    await context.close();
  }
  {
    // Back-print-only items show the back proof (where the artwork is), not a blank front.
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.addInitScript(({ item }) => {
      localStorage.setItem("kcp.promoPopup.v1", String(Date.now()));
      localStorage.setItem("kcp.cart.v1", JSON.stringify([item]));
    }, { item: { ...cartItem, sidesUsed: ["back"], design: { front: [], back: [{ id: "back-art", type: "text" }] }, previewFront: "data:image/png;base64,FRONT", previewBack: tinyPng } });
    const page = await context.newPage();
    await page.goto(`${base}/cart`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.locator(".cart-row").waitFor({ timeout: 20000 });
    const backPreview = await page.locator(".cart-thumb img").first().getAttribute("src");
    check("back-print-only cart items show the back proof", backPreview === tinyPng);
    await context.close();
  }
} finally {
  await browser.close();
}

if (failures) {
  console.log(`\n${failures} shop layout check(s) failed; ${passes} passed.`);
  process.exit(1);
}
console.log(`\nAll shop layout checks passed (${passes}).`);
