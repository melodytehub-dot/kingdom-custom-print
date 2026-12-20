/**
 * Promo pop-up sign-ups, random one-time codes, emailed delivery, member
 * discounts and discounted order totals.
 *
 * Runs against a throwaway SQLite database built from db/schema.sqlite.sql and
 * a local mail capture server (no real emails, no payment provider).
 */
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { createHarness, enableInventory } from "./qa-harness.mjs";

const mails = [];
const mailServer = createServer((request, response) => {
  let raw = "";
  request.on("data", (chunk) => {
    raw += chunk;
  });
  request.on("end", () => {
    if (request.method === "POST" && request.url === "/emails") {
      try {
        mails.push(JSON.parse(raw));
      } catch {
        mails.push({ raw });
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ id: `qa-mail-${mails.length}` }));
      return;
    }
    response.writeHead(404, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: "not found" }));
  });
});
await new Promise((resolve) => mailServer.listen(0, "127.0.0.1", resolve));
const mailPort = mailServer.address().port;
process.env.RESEND_API_KEY = "re_qa_test_key";
process.env.RESEND_API_URL = `http://127.0.0.1:${mailPort}`;
process.env.RESEND_FROM = "Kingdom Custom Print <orders@example.test>";

const harness = await createHarness({ name: "promo-popup" });
const { db, load, one } = harness;
enableInventory(db, false);

process.env.ADMIN_PASSWORD = "local-dashboard-test-password";

const catalog = await load("/lib/catalog.ts");
const promo = await load("/lib/promo.ts");
const promoTypes = await load("/lib/promo-types.ts");
const orders = await load("/lib/orders.ts");
const auth = await load("/lib/admin-auth.ts");
const settingsRoute = await load("/app/api/admin/settings/route.ts");
const validateRoute = await load("/app/api/promo/validate/route.ts");
const subscribeRoute = await load("/app/api/promo/subscribe/route.ts");
const memberRoute = await load("/app/api/admin/member-discounts/route.ts");

let failures = 0;
const check = (label, condition, detail = "") => {
  console.log(`${condition ? "PASS" : "FAIL"} ${label}${!condition && detail ? ` — ${detail}` : ""}`);
  if (!condition) failures += 1;
};

const item = (overrides = {}) => ({
  productId: null,
  productName: "QA Promo Tee",
  productKind: "tee",
  colorName: "Black",
  colorHex: "#111111",
  unitPrice: 20,
  total: 40,
  quantity: 2,
  lines: [{ label: "M", qty: 2 }],
  design: { front: [], back: [] },
  previewFront: null,
  previewBack: null,
  designNotes: "",
  ...overrides,
});

const orderInput = (overrides = {}) => ({
  checkoutAttemptId: randomUUID(),
  accountId: null,
  email: "qa-order@example.test",
  name: "QA Promo Buyer",
  phone: "",
  addressLine1: "1 QA Lane",
  addressLine2: "",
  city: "Austin",
  region: "TX",
  postal: "78701",
  country: "US",
  notes: "",
  items: [item()],
  ...overrides,
});

const jsonRequest = (url, body, extraHeaders = {}) =>
  new Request(url, {
    method: "POST",
    headers: { origin: new URL(url).origin, "content-type": "application/json", ...extraHeaders },
    body: JSON.stringify(body),
  });

const popupDefaults = (overrides = {}) => ({
  ...catalog.DEFAULT_SETTINGS.promoPopup,
  ...overrides,
});

/** The sign-up flow never returns the code, so tests read it from the database. */
const codeFor = (email) =>
  one(
    "SELECT code FROM promo_codes WHERE source = 'popup' AND email = ? ORDER BY created_at DESC, rowid DESC LIMIT 1",
    email
  )?.code;

try {
  const original = await catalog.getSettings();
  check(
    "the promo pop-up starts switched off with a 25% offer and random-code prefix ready to edit",
    original.promoPopup.enabled === false &&
      original.promoPopup.discountActive === true &&
      original.promoPopup.codePrefix === "WELCOME" &&
      original.promoPopup.discountType === "percent" &&
      original.promoPopup.discountValue === 25 &&
      original.promoPopup.minSubtotal === 0
  );
  check("the offer prefix defaults to WELCOME", popupDefaults().codePrefix === "WELCOME");

  check("the default holiday banner is accepted for the pop-up image", promoTypes.parsePromoPopup(popupDefaults())?.image === "/promo/promo-banner.webp");
  check("a too-short code prefix is refused", promoTypes.parsePromoPopup(popupDefaults({ codePrefix: "A" })) === null);
  check("a code prefix with symbols is refused", promoTypes.parsePromoPopup(popupDefaults({ codePrefix: "WEL-COME" })) === null);
  check("a percentage over 100 is refused", promoTypes.parsePromoPopup(popupDefaults({ discountValue: 120 })) === null);
  check(
    "a banner image outside the media library is refused",
    promoTypes.parsePromoPopup(popupDefaults({ image: "https://example.test/banner.png" })) === null
  );
  check("an impossible expiry date is refused", promoTypes.parsePromoPopup(popupDefaults({ expiresAt: "2026-02-31" })) === null);
  check(
    "stored settings from the single-code version load with the default prefix",
    promoTypes.parsePromoPopup({ ...popupDefaults(), code: "WELCOME25", codePrefix: undefined })?.codePrefix === "WELCOME"
  );

  const enableOffer = async (overrides = {}) => {
    const current = await catalog.getSettings();
    await catalog.saveSettings({
      ...current,
      promoPopup: { ...current.promoPopup, enabled: true, discountActive: true, image: "", ...overrides },
    });
  };
  await enableOffer({ codePrefix: "WELCOME" });
  const saved = await catalog.getSettings();
  check(
    "promo pop-up settings save and reload from site_settings",
    saved.promoPopup.enabled === true && saved.promoPopup.codePrefix === "WELCOME" && saved.promoPopup.discountValue === 25
  );

  // Pop-up sign-up: random code delivered only by email ---------------------
  mails.length = 0;
  const firstSignup = await promo.subscribeToPromo("qa-promo@example.test");
  check(
    "a pop-up sign-up succeeds without returning the code to the browser",
    firstSignup.ok === true && !("code" in firstSignup),
    JSON.stringify(firstSignup)
  );
  const firstCode = codeFor("qa-promo@example.test");
  check("the sign-up issues a random code with the configured prefix", /^WELCOME-[A-Z0-9]{6}$/.test(firstCode ?? ""), firstCode);
  check("exactly one email was sent for the sign-up", mails.length === 1, String(mails.length));
  const firstMail = mails[0] ?? {};
  check(
    "the email is addressed to the shopper and carries the code and offer",
    Array.isArray(firstMail.to) && firstMail.to[0] === "qa-promo@example.test" &&
      /25% off/i.test(firstMail.subject ?? "") &&
      String(firstMail.text ?? "").includes(firstCode) &&
      String(firstMail.html ?? "").includes(firstCode)
  );
  check(
    "the email explains the terms and expiry-free offer",
    String(firstMail.text ?? "").includes("Valid on any purchase") &&
      String(firstMail.text ?? "").includes("used once")
  );
  const firstCodeRow = one(
    "SELECT source, email, account_id, discount_type, discount_value, min_subtotal, expires_at, used_at FROM promo_codes WHERE code = ?",
    firstCode
  );
  check(
    "the issued code is stored as a pop-up code bound to the shopper's email",
    firstCodeRow?.source === "popup" && firstCodeRow.email === "qa-promo@example.test" &&
      firstCodeRow.account_id === null && firstCodeRow.discount_type === "percent" &&
      firstCodeRow.discount_value === 25 && firstCodeRow.min_subtotal === 0 && firstCodeRow.expires_at === null
  );

  const repeatSignup = await promo.subscribeToPromo("QA-Promo@Example.test");
  check(
    "signing up again with the same address resends the same unused code",
    repeatSignup.ok === true && codeFor("qa-promo@example.test") === firstCode && mails.length === 2 &&
      String(mails[1]?.text ?? "").includes(firstCode) &&
      one("SELECT count(*) AS n FROM promo_codes WHERE email = ?", "qa-promo@example.test")?.n === 1
  );
  const secondSignup = await promo.subscribeToPromo("second-shopper@example.test");
  const secondCode = codeFor("second-shopper@example.test");
  check(
    "a different shopper receives a different random code",
    secondSignup.ok === true && /^WELCOME-[A-Z0-9]{6}$/.test(secondCode ?? "") && secondCode !== firstCode
  );
  check(
    "sign-ups keep one subscriber row per email",
    one("SELECT count(*) AS n FROM promo_subscribers WHERE email = ?", "qa-promo@example.test")?.n === 1
  );

  // If the email cannot be sent, the shopper is told to try again and the
  // code is still never returned to the browser.
  process.env.RESEND_API_KEY = "";
  const failedSignup = await promo.subscribeToPromo("mailfail@example.test");
  process.env.RESEND_API_KEY = "re_qa_test_key";
  check(
    "a sign-up fails cleanly without revealing a code when email delivery fails",
    failedSignup.ok === false && !("code" in failedSignup) && /email/i.test(failedSignup.error),
    JSON.stringify(failedSignup)
  );
  mails.length = 0;
  const failedCode = codeFor("mailfail@example.test");
  const retrySignup = await promo.subscribeToPromo("mailfail@example.test");
  check(
    "retrying after an email failure resends the same code by email",
    retrySignup.ok === true && codeFor("mailfail@example.test") === failedCode &&
      mails.length === 1 && String(mails[0]?.text ?? "").includes(failedCode)
  );

  // Subscribe API ----------------------------------------------------------
  mails.length = 0;
  const subscribeRes = await subscribeRoute.POST(
    jsonRequest("http://localhost:3000/api/promo/subscribe", { email: " New.Subscriber@Example.test " })
  );
  const subscribeBody = await subscribeRes.json();
  const endpointCode = codeFor("new.subscriber@example.test");
  check(
    "the subscribe endpoint returns only success, never the code",
    subscribeRes.status === 200 && subscribeBody.ok === true && !("code" in subscribeBody) &&
      typeof endpointCode === "string" && /^WELCOME-[A-Z0-9]{6}$/.test(endpointCode) &&
      !JSON.stringify(subscribeBody).includes(endpointCode),
    JSON.stringify(subscribeBody)
  );
  check(
    "the subscribe endpoint emails the code to the normalised address",
    mails.length === 1 && mails[0].to?.[0] === "new.subscriber@example.test" &&
      String(mails[0].text ?? "").includes(endpointCode)
  );
  const badEmail = await subscribeRoute.POST(
    jsonRequest("http://localhost:3000/api/promo/subscribe", { email: "not-an-email" })
  );
  check("the subscribe endpoint rejects an invalid email", badEmail.status === 422);
  const crossOrigin = await subscribeRoute.POST(
    new Request("http://localhost:3000/api/promo/subscribe", {
      method: "POST",
      headers: { origin: "https://evil.example", "content-type": "application/json" },
      body: JSON.stringify({ email: "cross@example.test" }),
    })
  );
  check("the subscribe endpoint refuses another origin", crossOrigin.status === 403);

  const throttleEmail = "throttle@example.test";
  let throttled = false;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const res = await subscribeRoute.POST(
      jsonRequest(
        "http://localhost:3000/api/promo/subscribe",
        { email: throttleEmail },
        { "x-forwarded-for": "198.51.100.24" }
      )
    );
    if (attempt === 5) throttled = res.status === 429;
  }
  check("repeated sign-ups from one address are throttled", throttled);

  // Hidden, paused and expired offers ---------------------------------------
  await enableOffer({ enabled: false });
  const hiddenSignup = await promo.subscribeToPromo("hidden@example.test");
  check("a hidden pop-up does not accept sign-ups", hiddenSignup.ok === false);
  await enableOffer({ discountActive: false });
  const pausedSignup = await promo.subscribeToPromo("paused@example.test");
  check("a paused offer does not issue codes", pausedSignup.ok === false);
  await enableOffer({ expiresAt: "2020-01-01" });
  const expiredSignup = await promo.subscribeToPromo("expired@example.test");
  check(
    "an expired offer does not issue codes",
    expiredSignup.ok === false && /ended/i.test(expiredSignup.error) &&
      one("SELECT email FROM promo_subscribers WHERE email = ?", "expired@example.test") === undefined
  );
  await enableOffer({ expiresAt: "" });

  // Validation of issued codes ---------------------------------------------
  const codeA = firstCode;
  let quote = await promo.validatePromoCode(`  ${codeA.toLowerCase()} `, 40);
  check("a 25% code gives 25% off the subtotal, ignoring case and spaces", quote.ok === true && quote.discount === 10 && quote.label === "25% off");
  quote = await promo.validatePromoCode("NOTREAL", 40);
  check("an unknown code is rejected", quote.ok === false);
  quote = await promo.validatePromoCode(codeA, 40, { email: "someone-else@example.test" });
  check("a code is tied to the email that received it", quote.ok === false && /different email address/i.test(quote.error));
  quote = await promo.validatePromoCode(codeA, 40, { email: "QA-PROMO@example.test" });
  check("the matching email (any case) can use the code", quote.ok === true);

  const validateRes = await validateRoute.POST(
    jsonRequest("http://localhost:3000/api/promo/validate", { code: codeA.toLowerCase(), subtotal: 40 })
  );
  const validateBody = await validateRes.json();
  check(
    "the validate endpoint previews the discount for an issued code",
    validateRes.status === 200 && validateBody.ok === true && validateBody.discount === 10
  );
  const validateBad = await validateRoute.POST(
    jsonRequest("http://localhost:3000/api/promo/validate", { code: "NOPE", subtotal: 40 })
  );
  check("the validate endpoint reports a wrong code", validateBad.status === 422);

  // Offer terms are captured per code --------------------------------------
  await enableOffer({ minSubtotal: 50 });
  const minSignup = await promo.subscribeToPromo("minsubtotal@example.test");
  const minCode = codeFor("minsubtotal@example.test");
  check("the higher-minimum sign-up succeeds", minSignup.ok === true && Boolean(minCode));
  quote = await promo.validatePromoCode(minCode, 40);
  check("a minimum order subtotal is enforced", quote.ok === false && quote.error.includes("$50.00"));
  check("codes issued before the minimum changed keep their original terms", (await promo.validatePromoCode(codeA, 40)).ok === true);
  quote = await promo.validatePromoCode(minCode, 60);
  check("the code applies once the minimum is met", quote.ok === true && quote.discount === 15);

  await enableOffer({ minSubtotal: 0, discountType: "fixed", discountValue: 5 });
  await promo.subscribeToPromo("fixed@example.test");
  const fixedCode = codeFor("fixed@example.test");
  quote = await promo.validatePromoCode(fixedCode, 40);
  check("a fixed amount code takes its dollar value off", quote.ok === true && quote.discount === 5 && quote.label === "$5 off");
  quote = await promo.validatePromoCode(fixedCode, 3);
  check("a fixed discount never exceeds the subtotal", quote.ok === true && quote.discount === 3);

  await enableOffer({ discountType: "percent", discountValue: 25, expiresAt: "2030-06-30" });
  await promo.subscribeToPromo("expiring@example.test");
  const expiringCode = codeFor("expiring@example.test");
  check(
    "an expiry date is stored on the issued code and shared in the email",
    one("SELECT expires_at FROM promo_codes WHERE code = ?", expiringCode)?.expires_at === "2030-06-30" &&
      mails.some((mail) => mail.to?.[0] === "expiring@example.test" && /June 30, 2030/.test(mail.text ?? ""))
  );
  db.prepare("UPDATE promo_codes SET expires_at = '2020-01-01' WHERE code = ?").run(expiringCode);
  quote = await promo.validatePromoCode(expiringCode, 40);
  check("an expired code is rejected", quote.ok === false && /expired/i.test(quote.error));
  db.prepare("UPDATE promo_codes SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE code = ?").run(secondCode);
  quote = await promo.validatePromoCode(secondCode, 40);
  check("a revoked code is rejected", quote.ok === false && /no longer available/i.test(quote.error));
  db.prepare("UPDATE promo_codes SET revoked_at = NULL WHERE code = ?").run(secondCode);
  await enableOffer({ expiresAt: "" });

  // Corrupt stored JSON falls back to the defaults instead of breaking settings.
  db.prepare("UPDATE site_settings SET value = ? WHERE key = 'promo_popup'").run(JSON.stringify({ broken: true }));
  const fallback = await catalog.getSettings();
  check("invalid stored promo settings fall back to defaults", fallback.promoPopup.codePrefix === "WELCOME" && fallback.promoPopup.enabled === false);
  await enableOffer({ codePrefix: "WELCOME", discountType: "percent", discountValue: 25, minSubtotal: 0, expiresAt: "" });

  // Orders ------------------------------------------------------------------
  const orderSignup = await promo.subscribeToPromo("qa-order@example.test");
  check("the order shopper's sign-up succeeds", orderSignup.ok === true);
  const orderCode = codeFor("qa-order@example.test");
  const promoOrder = await orders.createOrder(orderInput({ promoCode: orderCode }));
  check(
    "an order with a 25% code stores the discount and charges the net total",
    promoOrder.subtotal === 40 && promoOrder.discount === 10 && promoOrder.discountCode === orderCode &&
      promoOrder.shipping === 6.95 && promoOrder.total === 36.95
  );
  const storedOrder = one(
    "SELECT subtotal, shipping, discount_code, discount_amount, total FROM orders WHERE reference = ?",
    promoOrder.reference
  );
  check(
    "the order row keeps the code and discount amount",
    storedOrder.discount_code === orderCode && storedOrder.discount_amount === 10 && storedOrder.total === 36.95
  );
  const summary = await orders.getOrderByReference(promoOrder.reference);
  check(
    "the order summary exposes the discount for invoices and receipts",
    summary.discountCode === orderCode && summary.discountAmount === 10
  );

  const wrongEmailAttempt = randomUUID();
  let wrongEmailError = null;
  try {
    await orders.createOrder(orderInput({ checkoutAttemptId: wrongEmailAttempt, email: "other@example.test", promoCode: orderCode }));
  } catch (error) {
    wrongEmailError = error;
  }
  check(
    "checkout refuses a code sent to a different email address",
    wrongEmailError instanceof promo.PromoCodeError && /different email address/i.test(wrongEmailError.message)
  );
  check("no order is created for a mismatched email", one("SELECT reference FROM orders WHERE checkout_attempt_id = ?", wrongEmailAttempt) === undefined);

  const badAttempt = randomUUID();
  let promoError = false;
  try {
    await orders.createOrder(orderInput({ checkoutAttemptId: badAttempt, promoCode: "NOTREAL" }));
  } catch (error) {
    promoError = error instanceof promo.PromoCodeError;
  }
  check("an unknown code stops an order with a customer-readable error", promoError);
  check("no order is created for an unknown code", one("SELECT reference FROM orders WHERE checkout_attempt_id = ?", badAttempt) === undefined);

  const retryInput = orderInput({ promoCode: orderCode });
  const firstAttempt = await orders.createOrder(retryInput);
  const replay = await orders.createOrder(retryInput);
  check("a retried checkout attempt reuses the discounted order", replay.reused === true && replay.reference === firstAttempt.reference && replay.total === 36.95);
  let conflict = false;
  try {
    await orders.createOrder({ ...retryInput, promoCode: "" });
  } catch (error) {
    conflict = error instanceof orders.CheckoutAttemptConflictError;
  }
  check("reusing an attempt with a different discount is refused", conflict);

  // A cancelled unpaid order leaves the code usable.
  const cancelInput = orderInput({ promoCode: orderCode });
  const cancelAttempt = await orders.createOrder(cancelInput);
  check("a second pending order can hold the same unused code", cancelAttempt.total === 36.95);
  await orders.cancelOrder(cancelAttempt.reference, { actor: "system", note: "QA cancelled before payment." });
  check("cancelling an unpaid order leaves the code unused", (await promo.validatePromoCode(orderCode, 40, { email: "qa-order@example.test" })).ok === true);

  // Paying marks the code as used once.
  db.prepare("UPDATE orders SET stripe_session_id = 'cs_qa_promo' WHERE reference = ?").run(promoOrder.reference);
  const paid = await orders.markOrderPaid("cs_qa_promo", "pi_qa_promo", "evt_qa_promo");
  check("the Stripe paid event marks the order paid", paid?.reference === promoOrder.reference);
  const usedRow = one("SELECT used_at, used_order_reference FROM promo_codes WHERE code = ?", orderCode);
  check(
    "paying with a code marks it used on the order",
    Boolean(usedRow?.used_at) && usedRow.used_order_reference === promoOrder.reference
  );
  const replayPaid = await orders.markOrderPaid("cs_qa_promo", "pi_qa_promo", "evt_qa_promo_2");
  check("replaying the paid event does not fail", replayPaid?.reference === promoOrder.reference);
  check("the used code cannot be redeemed again", (await promo.validatePromoCode(orderCode, 40)) && (await promo.validatePromoCode(orderCode, 40)).ok === false);
  let usedError = null;
  try {
    await orders.createOrder(orderInput({ promoCode: orderCode, email: "qa-order@example.test" }));
  } catch (error) {
    usedError = error;
  }
  check("checkout refuses a code that was already used", usedError instanceof promo.PromoCodeError && /already been used/i.test(usedError.message));

  // PayPal capture marks its code used as well.
  await promo.subscribeToPromo("qa-paypal@example.test");
  const paypalCode = codeFor("qa-paypal@example.test");
  const paypalOrder = await orders.createOrder(orderInput({ email: "qa-paypal@example.test", promoCode: paypalCode }));
  await orders.attachPayPalOrder(paypalOrder.reference, "PPQAORDER1");
  const captured = await orders.recordPayPalCapture("PPQAORDER1", "PPQACAP1", paypalOrder.total.toFixed(2), "USD", "evt_paypal_qa");
  check("the PayPal capture confirms the discounted total", captured?.reference === paypalOrder.reference);
  check(
    "the PayPal capture marks the code used",
    one("SELECT used_order_reference FROM promo_codes WHERE code = ?", paypalCode)?.used_order_reference === paypalOrder.reference
  );

  // Admin-issued discounts for registered members --------------------------
  const insertAccount = (email, name, verified = 1) => {
    db.prepare(
      "INSERT INTO customer_accounts (email, name, password_hash, email_verified) VALUES (?, ?, ?, ?)"
    ).run(email, name, "scrypt:00:00", verified);
    return one("SELECT id FROM customer_accounts WHERE email = ?", email).id;
  };
  const memberId = insertAccount("member.one@example.test", "Member One");
  const secondMemberId = insertAccount("member.two@example.test", "Member Two");
  insertAccount("unverified@example.test", "Unverified Member", 0);

  const members = await promo.listRegisteredMembers();
  check(
    "registered members lists verified accounts only",
    members.length === 2 && members.some((m) => m.email === "member.one@example.test") &&
      !members.some((m) => m.email === "unverified@example.test")
  );

  const token = await auth.createSession();
  const adminHeaders = { cookie: `kcp_admin=${token}` };
  const adminGet = await memberRoute.GET(
    new Request("http://localhost:3000/api/admin/member-discounts", { headers: adminHeaders })
  );
  const adminList = await adminGet.json();
  check(
    "the admin endpoint lists registered members and issued discounts",
    adminGet.status === 200 && adminList.members?.length === 2 && Array.isArray(adminList.discounts)
  );
  const unauth = await memberRoute.GET(new Request("http://localhost:3000/api/admin/member-discounts"));
  check("the admin member endpoint requires sign-in", unauth.status === 401);

  mails.length = 0;
  const issueRes = await memberRoute.POST(
    new Request("http://localhost:3000/api/admin/member-discounts", {
      method: "POST",
      headers: { origin: "http://localhost:3000", "content-type": "application/json", ...adminHeaders },
      body: JSON.stringify({ accountId: memberId, discountType: "percent", discountValue: 15, minSubtotal: 0, expiresAt: "" }),
    })
  );
  const issueBody = await issueRes.json();
  check(
    "an admin can issue a random member discount code",
    issueRes.status === 200 && issueBody.ok === true && /^MEMBER-[A-Z0-9]{6}$/.test(issueBody.discount?.code ?? "") &&
      issueBody.discount.source === "member" && issueBody.discount.email === "member.one@example.test" &&
      issueBody.discount.offer === "15% off" && issueBody.discount.status === "active"
  );
  const memberCode = issueBody.discount?.code;
  check("the member discount is emailed to the member", issueBody.emailed === true && mails.length === 1);
  const memberMail = mails[0] ?? {};
  check(
    "the member email greets them by name and includes the code",
    Array.isArray(memberMail.to) && memberMail.to[0] === "member.one@example.test" &&
      String(memberMail.text ?? "").includes("Hi Member One,") &&
      String(memberMail.text ?? "").includes(memberCode) &&
      /15% off/.test(memberMail.subject ?? "")
  );
  const memberRow = one(
    "SELECT source, email, account_id, discount_type, discount_value, min_subtotal, created_by FROM promo_codes WHERE code = ?",
    memberCode
  );
  check(
    "the member code is stored against the account",
    memberRow?.source === "member" && memberRow.email === "member.one@example.test" &&
      memberRow.account_id === memberId && memberRow.discount_type === "percent" &&
      memberRow.discount_value === 15 && memberRow.created_by === "admin"
  );

  quote = await promo.validatePromoCode(memberCode, 40, { email: "member.one@example.test" });
  check("a member code applies for the member's email", quote.ok === true && quote.discount === 6 && quote.label === "15% off");
  quote = await promo.validatePromoCode(memberCode, 40, { email: "member.two@example.test" });
  check("a member code cannot be used by another member", quote.ok === false && /different email address/i.test(quote.error));
  const memberOrder = await orders.createOrder(
    orderInput({ email: "member.one@example.test", promoCode: memberCode })
  );
  check(
    "a member code discounts a checkout order",
    memberOrder.discount === 6 && memberOrder.discountCode === memberCode && memberOrder.total === 40 - 6 + 6.95
  );
  db.prepare("UPDATE orders SET stripe_session_id = 'cs_qa_member' WHERE reference = ?").run(memberOrder.reference);
  await orders.markOrderPaid("cs_qa_member", "pi_qa_member", "evt_qa_member");

  // Fixed member offer with a minimum and expiry.
  mails.length = 0;
  const fixedIssue = await promo.issueMemberDiscount({
    accountId: secondMemberId,
    discountType: "fixed",
    discountValue: 12,
    minSubtotal: 25,
    expiresAt: "2030-12-31",
  });
  check(
    "an admin can issue a fixed-amount member offer with a minimum and expiry",
    fixedIssue.ok === true && fixedIssue.discount.offer === "$12 off" && fixedIssue.discount.minSubtotal === 25 &&
      fixedIssue.discount.expiresAt === "2030-12-31" && fixedIssue.emailed === true &&
      /Valid on orders of \$25\.00 or more/.test(mails[0]?.text ?? "")
  );
  quote = await promo.validatePromoCode(fixedIssue.discount.code, 20, { email: "member.two@example.test" });
  check("the member minimum order subtotal is enforced", quote.ok === false && quote.error.includes("$25.00"));
  quote = await promo.validatePromoCode(fixedIssue.discount.code, 40, { email: "member.two@example.test" });
  check("the member fixed discount applies once the minimum is met", quote.ok === true && quote.discount === 12 && quote.label === "$12 off");

  const invalidIssue = await promo.issueMemberDiscount({ accountId: secondMemberId, discountType: "percent", discountValue: 0 });
  check("an out-of-range member discount is refused", invalidIssue.ok === false);
  const badDateIssue = await promo.issueMemberDiscount({
    accountId: secondMemberId,
    discountType: "percent",
    discountValue: 10,
    expiresAt: "2026-02-31",
  });
  check("an invalid member expiry date is refused", badDateIssue.ok === false);
  const unverifiedIssue = await promo.issueMemberDiscount({
    accountId: one("SELECT id FROM customer_accounts WHERE email = ?", "unverified@example.test").id,
    discountType: "percent",
    discountValue: 10,
  });
  check("an unverified account cannot be issued a member discount", unverifiedIssue.ok === false);
  const missingIssue = await promo.issueMemberDiscount({ accountId: 99999, discountType: "percent", discountValue: 10 });
  check("a missing member account is refused", missingIssue.ok === false);

  // Revoke from the admin endpoint.
  const revokeRes = await memberRoute.PATCH(
    new Request("http://localhost:3000/api/admin/member-discounts", {
      method: "PATCH",
      headers: { origin: "http://localhost:3000", "content-type": "application/json", ...adminHeaders },
      body: JSON.stringify({ code: fixedIssue.discount.code }),
    })
  );
  check("an admin can revoke an unused member code", revokeRes.status === 200);
  quote = await promo.validatePromoCode(fixedIssue.discount.code, 40, { email: "member.two@example.test" });
  check("a revoked member code is refused at checkout", quote.ok === false && /no longer available/i.test(quote.error));
  const revokeUsed = await promo.revokeMemberDiscount(memberCode);
  check("a used member code cannot be revoked", revokeUsed.ok === false && /already been used/i.test(revokeUsed.error));
  const revokeAgain = await promo.revokeMemberDiscount(fixedIssue.discount.code);
  check("revoking an already revoked code is harmless", revokeAgain.ok === true);

  // Lists shown in admin -----------------------------------------------------
  const adminAfter = await (await memberRoute.GET(
    new Request("http://localhost:3000/api/admin/member-discounts", { headers: adminHeaders })
  )).json();
  const listedFixed = adminAfter.discounts.find((entry) => entry.code === fixedIssue.discount.code);
  check(
    "the issued member codes are listed with their status",
    adminAfter.discounts.length === 2 && listedFixed?.status === "revoked" && listedFixed.memberName === "Member Two"
  );

  const subscribers = await promo.listPromoSubscribers();
  const promoSub = subscribers.find((entry) => entry.email === "qa-promo@example.test");
  const orderSub = subscribers.find((entry) => entry.email === "qa-order@example.test");
  check(
    "the subscriber list shows each shopper's code and status",
    promoSub?.code === firstCode && promoSub?.status === "active" && promoSub?.offer === "25% off" &&
      orderSub?.code === orderCode && orderSub?.status === "used"
  );

  // Admin settings endpoint --------------------------------------------------
  const put = (body) =>
    settingsRoute.PUT(
      new Request("http://localhost:3000/api/admin/settings", {
        method: "PUT",
        headers: { origin: "http://localhost:3000", "content-type": "application/json", ...adminHeaders },
        body: JSON.stringify(body),
      })
    );

  const updatedPopup = {
    ...(await catalog.getSettings()).promoPopup,
    enabled: true,
    heading: "BLACK FRIDAY 30% OFF",
    codePrefix: "BLACKFRI",
    discountValue: 30,
    minSubtotal: 25,
  };
  let res = await put({ promoPopup: updatedPopup });
  check("the admin settings endpoint saves a valid promo pop-up", res.status === 200);
  const afterSave = (await catalog.getSettings()).promoPopup;
  check(
    "the saved prefix and offer reach the storefront loader",
    afterSave.heading === "BLACK FRIDAY 30% OFF" && afterSave.codePrefix === "BLACKFRI" && afterSave.discountValue === 30
  );

  res = await put({ promoPopup: { ...updatedPopup, discountValue: 0 } });
  check("the admin settings endpoint refuses an out-of-range discount", res.status === 422);
  res = await put({ promoPopup: { ...updatedPopup, codePrefix: "x" } });
  check("the admin settings endpoint refuses a bad code prefix", res.status === 422);
  res = await put({
    promoPopup: { ...updatedPopup, image: "/api/product-media/11111111-1111-4111-8111-111111111111" },
  });
  check("the admin settings endpoint refuses a missing banner image", res.status === 422);

  db.prepare("INSERT INTO catalog_media (id, content_type, content) VALUES (?, ?, ?)").run(
    "11111111-1111-4111-8111-111111111111",
    "image/png",
    new Uint8Array([137, 80, 78, 71])
  );
  res = await put({
    promoPopup: {
      ...updatedPopup,
      image: "/api/product-media/11111111-1111-4111-8111-111111111111",
      imageAlt: "Black Friday banner",
    },
  });
  check("the admin settings endpoint accepts an uploaded banner image", res.status === 200);
  const withImage = (await catalog.getSettings()).promoPopup;
  check("the banner image URL is stored", withImage.image === "/api/product-media/11111111-1111-4111-8111-111111111111");
} finally {
  await harness.close();
  await new Promise((resolve) => mailServer.close(resolve));
}

if (failures) {
  console.error(`\n${failures} promo pop-up check(s) failed.`);
  process.exit(1);
}
console.log("\nAll promo pop-up checks passed.");
