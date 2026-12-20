/**
 * Browser check for the storefront promo pop-up, emailed random discount
 * codes, cart/checkout discount totals and the admin member-discount tools.
 *
 * Requires a dev server whose mail is captured by scripts/mock-mail.mjs:
 *   RESEND_API_KEY=qa-key RESEND_API_URL=http://127.0.0.1:3099
 *   node scripts/mock-mail.mjs
 *
 * Run:
 *   QA_BASE=http://localhost:3100 QA_ADMIN_PASSWORD=... QA_ENGINE=Chrome node scripts/qa-promo-ui.mjs
 *
 * Optional: QA_SHOTS=<folder> saves screenshots; KCP_MOCK_MAIL_FILE points at
 * the capture file (default .local-db/qa-mail.json); QA_ALLOW_MISSING_ASSETS=1
 * ignores 404 image errors on a sparse checkout without public/img.
 */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { DatabaseSync } from "node:sqlite";

const base = process.env.QA_BASE ?? "http://localhost:3100";
const password = process.env.QA_ADMIN_PASSWORD;
if (!password) throw new Error("Set QA_ADMIN_PASSWORD for an isolated development server.");
const shots = process.env.QA_SHOTS ?? "";
if (shots) mkdirSync(shots, { recursive: true });
const mailFile = process.env.KCP_MOCK_MAIL_FILE ?? ".local-db/qa-mail.json";
const allowMissingAssets = process.env.QA_ALLOW_MISSING_ASSETS === "1";

const db = new DatabaseSync(process.env.LOCAL_DB_PATH ?? ".local-db/store.sqlite");
db.exec("PRAGMA foreign_keys = ON;");

const heading = "QA PROMO 25% OFF";
const description = "Sign up to receive 25% off your next purchase.";
const prefix = "PROMOQA";
const codePattern = new RegExp(`^${prefix}-[A-Z0-9]{6}$`);
const memberPattern = /^MEMBER-[A-Z0-9]{6}$/;
const stamp = Date.now();
const subscriber = `qa-promo-${stamp}@example.test`;
const memberEmail = `qa-member-${stamp}@example.test`;
const memberName = "QA Member";

db.prepare(
  "INSERT INTO customer_accounts (email, name, password_hash, email_verified) VALUES (?, ?, ?, 1)"
).run(memberEmail, memberName, "scrypt:00:00");
const memberId = db.prepare("SELECT id FROM customer_accounts WHERE email = ?").get(memberEmail).id;

async function readMail(predicate) {
  let lastError;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const mail = JSON.parse(await readFile(mailFile, "utf8"));
      if (predicate(mail)) return mail;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Expected email was not captured: ${lastError?.message ?? "no matching mail"}`);
}

const cartItem = {
  id: `qa-item-${stamp}`,
  productId: 1,
  productSlug: "crown-classic-tee",
  productName: "Crown Classic Tee",
  productKind: "tee",
  saleMode: "customizable",
  colorSlug: "white",
  colorName: "White",
  colorHex: "#FFFFFF",
  sidesUsed: [],
  design: { front: [], back: [] },
  designNotes: "",
  previewFront: null,
  previewBack: null,
  lines: [{ label: "M", qty: 2 }],
  surcharges: { M: 0 },
  unitPrice: 9.5,
  total: 19,
  quantity: 2,
  createdAt: stamp,
};

const engineName = process.env.QA_ENGINE ?? "Chrome";
const engine = engineName === "Edge" ? { channel: "msedge" } : { channel: "chrome" };
const browser = await chromium.launch({ ...engine, headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
const pageErrors = [];
const consoleErrors = [];
const page = await context.newPage();
page.on("pageerror", (error) => pageErrors.push(error.message));
page.on("console", (message) => {
  if (message.type() !== "error") return;
  if (allowMissingAssets && /Failed to load resource/i.test(message.text())) return;
  consoleErrors.push(message.text());
});

const original = await (async () => {
  const login = await context.request.post(`${base}/api/admin/login`, { data: { password } });
  assert.equal(login.ok(), true, "admin sign in");
  const response = await context.request.get(`${base}/api/admin/settings`);
  assert.equal(response.ok(), true, "settings load");
  return response.json();
})();

const savePromo = async (promoPopup) => {
  const response = await context.request.put(`${base}/api/admin/settings`, { data: { promoPopup } });
  assert.equal(response.status(), 200, `save promo pop-up: ${await response.text()}`);
};

let failures = 0;
const check = (label, condition, detail = "") => {
  console.log(`${condition ? "PASS" : "FAIL"} ${label}${!condition && detail ? ` — ${detail}` : ""}`);
  if (!condition) failures += 1;
};

try {
  await savePromo({
    ...original.promoPopup,
    enabled: true,
    discountActive: true,
    image: "",
    imageAlt: "",
    heading,
    description,
    buttonText: "SIGN ME UP!",
    dismissText: "NO, THANKS",
    codePrefix: prefix,
    discountType: "percent",
    discountValue: 25,
    minSubtotal: 0,
    expiresAt: "",
  });

  // ---- Pop-up on the storefront -----------------------------------------
  await page.goto(`${base}/?qa=${stamp}`, { waitUntil: "domcontentloaded", timeout: 60000 });
  const dialog = page.getByRole("dialog");
  await dialog.waitFor({ state: "visible", timeout: 15000 });
  check("the promo pop-up opens on the storefront", await dialog.isVisible());
  check("the pop-up shows the configured heading", (await dialog.getByRole("heading", { level: 2 }).innerText()).trim() === heading);
  check("the pop-up shows the configured description", await dialog.getByText(description).isVisible());
  check("the built-in banner shows the offer label", (await dialog.locator(".promo-pop-banner-label").innerText()).trim().toLowerCase() === "25% off");
  check("the email field is focused for typing", await dialog.getByLabel("Email address").evaluate((el) => el === document.activeElement));
  check("the page behind the pop-up cannot scroll", await page.evaluate(() => document.body.classList.contains("promo-pop-open") && getComputedStyle(document.body).overflow === "hidden"));
  if (shots) await page.screenshot({ path: `${shots}/promo-popup-desktop.png` });

  // Escape dismisses and is remembered.
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden", timeout: 5000 });
  check("Escape closes the pop-up", !(await dialog.isVisible()));
  check("the closed pop-up unlocks page scrolling", await page.evaluate(() => !document.body.classList.contains("promo-pop-open")));
  check("dismissing stores the \"no thanks\" choice", await page.evaluate(() => Number(localStorage.getItem("kcp.promoPopup.v1")) > 0));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2600);
  check("a dismissed pop-up does not return on the next page view", !(await dialog.isVisible()));

  // Remove the dismissal so the sign-up flow can be checked.
  await page.evaluate(() => localStorage.removeItem("kcp.promoPopup.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await dialog.waitFor({ state: "visible", timeout: 15000 });

  // Invalid email gives an honest error and keeps the pop-up open.
  await dialog.getByLabel("Email address").fill("not-an-email");
  await dialog.getByRole("button", { name: "SIGN ME UP!" }).click();
  const alert = dialog.getByRole("alert");
  await alert.waitFor({ timeout: 5000 });
  check("an invalid email shows a clear error", /valid email address/i.test(await alert.innerText()));
  check("the invalid email keeps the pop-up open", await dialog.isVisible());

  // Valid sign-up emails a random code; the screen never shows the code.
  await dialog.getByLabel("Email address").fill(subscriber);
  await dialog.getByRole("button", { name: "SIGN ME UP!" }).click();
  await dialog.getByRole("heading", { name: "Check your inbox!" }).waitFor({ timeout: 10000 });
  const successText = (await dialog.innerText()).replace(/\s+/g, " ");
  check(
    "the confirmation says the code was emailed and never shows it on screen",
    successText.includes(`We emailed your code to ${subscriber}.`) &&
      !/PROMOQA-[A-Z0-9]{6}/i.test(successText) &&
      (await dialog.locator(".promo-pop-code").count()) === 0 &&
      (await dialog.getByRole("button", { name: /Copy/i }).count()) === 0,
    successText
  );
  check("the code is not placed in the browser's cart", (await page.evaluate(() => localStorage.getItem("kcp.promo.v1"))) === null);
  const signupMail = await readMail((mail) => Array.isArray(mail.to) && mail.to[0] === subscriber);
  const issuedCode = String(signupMail.text ?? "").match(/PROMOQA-[A-Z0-9]{6}/)?.[0] ?? "";
  check("the random code is delivered only by email", codePattern.test(issuedCode) && /25% off/i.test(signupMail.subject ?? ""), String(signupMail.subject));
  if (shots) await page.screenshot({ path: `${shots}/promo-popup-success.png` });

  await dialog.getByRole("button", { name: "Continue shopping" }).click();
  await dialog.waitFor({ state: "hidden", timeout: 5000 });
  await page.waitForTimeout(2000);
  check("the pop-up stays closed after signing up", !(await dialog.isVisible()));

  // ---- Cart: enter the emailed code, validation and removal ---------------
  await page.evaluate((item) => {
    localStorage.setItem("kcp.cart.v1", JSON.stringify([item]));
  }, cartItem);
  await page.goto(`${base}/cart`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.getByRole("heading", { name: "Your cart", exact: true }).waitFor({ timeout: 20000 });
  const summary = page.locator(".cart-summary .summary-list");
  const promoInput = page.getByLabel("Promo code", { exact: true });
  await promoInput.waitFor({ timeout: 15000 });
  const initialText = (await summary.innerText()).replace(/\s+/g, " ");
  check(
    "the cart starts without a discount ($25.95 total)",
    initialText.includes("Subtotal $19.00") && initialText.includes("Total $25.95") && !initialText.includes("Discount"),
    initialText
  );

  await promoInput.fill("nope");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await page.locator(".promo-code-error").waitFor({ timeout: 10000 });
  check("an unknown code shows a helpful error", /isn't valid/i.test(await page.locator(".promo-code-error").innerText()));
  check("a rejected code does not change the total", (await summary.innerText()).replace(/\s+/g, " ").includes("Total $25.95"));

  await promoInput.fill(` ${issuedCode.toLowerCase()} `);
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await page.locator(".promo-code-status").waitFor({ timeout: 10000 });
  const cartText = (await summary.innerText()).replace(/\s+/g, " ");
  check("entering the emailed code by hand (case and spaces ignored) applies it", (await page.locator(".promo-code-status").innerText()).includes(`${issuedCode} applied — 25% off`));
  check("the cart lists the discount against the subtotal ($4.75 off $19.00)", cartText.includes("Subtotal $19.00") && cartText.includes(`Discount (${issuedCode}) −$4.75`), cartText);
  check("the cart total reflects the discount ($21.20 with $6.95 shipping)", cartText.includes("Shipping $6.95") && cartText.includes("Total $21.20"), cartText);
  if (shots) await page.screenshot({ path: `${shots}/promo-cart-desktop.png`, fullPage: true });

  await page.locator(".promo-code").getByRole("button", { name: "Remove", exact: true }).click();
  await promoInput.waitFor({ timeout: 5000 });
  await page.waitForTimeout(300);
  const plainText = (await summary.innerText()).replace(/\s+/g, " ");
  check("removing the code restores the full total ($25.95)", plainText.includes("Total $25.95") && !plainText.includes("Discount"), plainText);

  await promoInput.fill(issuedCode);
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await page.locator(".promo-code-status").waitFor({ timeout: 10000 });

  // ---- Checkout summary --------------------------------------------------
  await page.goto(`${base}/checkout`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.getByRole("heading", { name: "Order summary", exact: true }).waitFor({ timeout: 20000 });
  const checkoutSide = page.locator(".checkout-side");
  await page.locator(".promo-code-status").waitFor({ timeout: 15000 });
  const checkoutText = (await checkoutSide.innerText()).replace(/\s+/g, " ");
  check("checkout carries the discount and net total ($4.75 off, $21.20 total)", checkoutText.includes(`Discount (${issuedCode}) −$4.75`) && checkoutText.includes("Total $21.20"), checkoutText);

  // ---- Phone layout ------------------------------------------------------
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`${base}/cart`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.locator(".promo-code-status").waitFor({ timeout: 15000 });
  check("the cart fits a phone screen without sideways scrolling", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  if (shots) await page.screenshot({ path: `${shots}/promo-cart-mobile.png`, fullPage: true });

  // A fresh visitor on a phone: clear both the saved code and the
  // "already dismissed" memory so the pop-up can be checked at this size.
  await page.evaluate(() => {
    localStorage.removeItem("kcp.promo.v1");
    localStorage.removeItem("kcp.promoPopup.v1");
  });
  await page.goto(`${base}/?qa=mobile-${stamp}`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await dialog.waitFor({ state: "visible", timeout: 15000 });
  check("the pop-up fits a phone screen without sideways scrolling", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  const dialogBox = await dialog.boundingBox();
  check("the pop-up card stays inside the phone viewport", Boolean(dialogBox) && dialogBox.x >= 0 && dialogBox.x + dialogBox.width <= 375 && dialogBox.y >= 0 && dialogBox.y + dialogBox.height <= 812, JSON.stringify(dialogBox));
  if (shots) await page.screenshot({ path: `${shots}/promo-popup-mobile.png` });
  await dialog.getByRole("button", { name: "Close offer" }).click();
  await dialog.waitFor({ state: "hidden", timeout: 5000 });
  check("the close button dismisses the pop-up", !(await dialog.isVisible()));

  // ---- Admin settings and subscriber list --------------------------------
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${base}/admin?tab=settings`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.getByRole("heading", { name: "Site settings", exact: true }).waitFor({ timeout: 30000 });
  check("the admin shows the promo pop-up enabled", await page.getByLabel("Show the promo pop-up on the storefront").isChecked());
  check("the admin shows the saved heading", (await page.getByLabel("Heading", { exact: true }).inputValue()) === heading);
  check("the admin shows the saved code prefix", (await page.getByLabel("Code prefix", { exact: true }).inputValue()) === prefix);
  check("the admin shows the percentage discount", (await page.getByLabel("Percent off (1–100)").inputValue()) === "25");
  const subscribers = page.locator(".admin-promo-subscribers");
  await subscribers.locator("summary").click();
  const subscriberRow = subscribers.locator("tr", { hasText: subscriber });
  await subscriberRow.waitFor({ timeout: 5000 });
  const subscriberRowText = (await subscriberRow.innerText()).replace(/\s+/g, " ");
  check("the subscriber row shows their random code, offer and status", subscriberRowText.includes(issuedCode) && subscriberRowText.includes("25% off") && subscriberRowText.includes("Active"), subscriberRowText);
  if (shots) await page.screenshot({ path: `${shots}/promo-admin-settings.png`, fullPage: true });

  // ---- Save through the admin form --------------------------------------
  await page.getByLabel("Heading", { exact: true }).fill("QA SAVED 25% OFF");
  await page.getByRole("button", { name: "Save settings", exact: true }).click();
  await page.getByText(/Settings saved/i).first().waitFor({ timeout: 15000 });
  const saved = await (await context.request.get(`${base}/api/admin/settings`)).json();
  check("saving in the admin form stores the promo pop-up", saved.promoPopup.heading === "QA SAVED 25% OFF" && saved.promoPopup.codePrefix === prefix);

  // ---- Admin: issue and revoke a member discount -------------------------
  await page.goto(`${base}/admin?tab=customers`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.getByRole("heading", { name: "Member discounts", exact: true }).waitFor({ timeout: 30000 });
  await page.getByLabel("Registered member", { exact: true }).selectOption(String(memberId));
  await page.getByLabel("Percent off (1–100)", { exact: true }).fill("20");
  await page.getByRole("button", { name: "Issue discount code", exact: true }).click();
  const issuedNotice = page.locator(".admin-member-discounts .banner-note.is-ok");
  await issuedNotice.waitFor({ timeout: 15000 });
  const noticeText = await issuedNotice.innerText();
  const memberCode = noticeText.match(/MEMBER-[A-Z0-9]{6}/)?.[0] ?? "";
  check("the admin issues a random code to the selected member", memberPattern.test(memberCode), noticeText);
  check("the notice confirms the code was emailed to the member", noticeText.includes(`issued to ${memberEmail}`) && noticeText.includes("emailed to the member"), noticeText);
  const memberMail = await readMail((mail) => Array.isArray(mail.to) && mail.to[0] === memberEmail);
  check("the member receives their code by email", String(memberMail.text ?? "").includes(memberCode) && /20% off/i.test(memberMail.subject ?? ""), String(memberMail.subject));
  const memberRow = page.locator(".member-discount-table tbody tr", { hasText: memberCode });
  await memberRow.waitFor({ timeout: 5000 });
  const memberRowText = (await memberRow.innerText()).replace(/\s+/g, " ");
  check("the issued member code is listed as active", memberRowText.includes(memberEmail) && memberRowText.includes("20% off") && memberRowText.includes("Active"), memberRowText);
  if (shots) await page.screenshot({ path: `${shots}/promo-admin-members.png`, fullPage: true });

  await memberRow.getByRole("button", { name: "Revoke", exact: true }).click();
  await page.locator(".admin-member-discounts .banner-note.is-ok", { hasText: "revoked" }).waitFor({ timeout: 10000 });
  await page.waitForTimeout(200);
  const revokedText = (await memberRow.innerText()).replace(/\s+/g, " ");
  check("revoking the member code updates its status", revokedText.includes("Revoked") && !revokedText.includes("Active"), revokedText);

  check("no browser script errors were raised", pageErrors.length === 0, pageErrors.join(" | "));
  check("no console errors were raised", consoleErrors.length === 0, consoleErrors.join(" | "));
} finally {
  await savePromo(original.promoPopup).catch(() => {});
  await context.request.post(`${base}/api/admin/logout`).catch(() => {});
  await browser.close();
  try {
    db.prepare("DELETE FROM promo_codes WHERE email = ?").run(memberEmail);
    db.prepare("DELETE FROM customer_accounts WHERE email = ?").run(memberEmail);
  } catch {
    // Cleanup is best-effort.
  }
  db.close();
}

if (failures) {
  console.error(`\n${failures} promo pop-up browser check(s) failed.`);
  process.exit(1);
}
console.log(`\nAll promo pop-up browser checks passed (${engineName}).`);
