"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import Garment from "@/components/Garment";
import DesignPreviewImage from "@/components/DesignPreviewImage";
import ArrowRight from "@/components/icons/ArrowRight";
import AdminRefund from "./AdminRefund";
import QuotesPanel from "./QuotesPanel";
import InventoryPanel from "./InventoryPanel";
import PaymentSettings from "./PaymentSettings";
import MemberDiscounts from "./MemberDiscounts";
import { HERO_IMAGES } from "@/lib/hero-slides";
import { homepageContentFromSettings } from "@/lib/homepage-builder";
import { formatUSD } from "@/lib/pricing";
import { mockupsForProduct } from "@/lib/mockups";
import {
  ADMIN_ORDER_TRANSITIONS,
  ORDER_STATUSES,
  type OrderStatus,
  type Product,
  type ProductKind,
} from "@/lib/types";
import type {
  AdminOrder,
  AdminOrderDetail,
  CustomerRow,
  DashboardStats,
  SiteSettings,
} from "@/lib/catalog-types";
import { DEFAULT_PROMO_POPUP, promoCodeStatusLabel, type PromoDiscountType, type PromoSubscriber } from "@/lib/promo-types";

type Tab = "overview" | "orders" | "products" | "inventory" | "customers" | "quotes" | "settings";

/* SVG icon paths for sidebar nav items */
const TAB_ICONS: Record<Tab, string> = {
  overview: "M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z",
  orders: "M18 6h-2c0-2.21-1.79-4-4-4S8 3.79 8 6H6c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm-6-2c1.1 0 2 .9 2 2h-4c0-1.1.9-2 2-2z",
  products: "M20 2H4c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-1 9h-4v4h-6v-4H5V4h14v7z",
  inventory: "M20 2H4c-1 0-2 .9-2 2v3.01c0 .72.43 1.34 1 1.69V20c0 .55.45 1 1 1h16c.55 0 1-.45 1-1V8.7c.57-.35 1-.97 1-1.69V4c0-1.1-1-2-2-2zm-5 12H9v-2h6v2zm5-7H4V4h16v3z",
  customers: "M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z",
  quotes: "M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z",
  settings: "M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.07.62-.07.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z",
};

type NavGroup = { label: string; tabs: Tab[] };

const NAV_GROUPS: NavGroup[] = [
  { label: "", tabs: ["overview"] },
  { label: "Store", tabs: ["orders", "products", "inventory", "customers", "quotes"] },
  { label: "Settings", tabs: ["settings"] },
];

const TAB_LABELS: Record<Tab, string> = {
  overview: "Dashboard",
  orders: "Orders",
  products: "Products",
  inventory: "Inventory",
  customers: "Customers",
  quotes: "Quotes & invoices",
  settings: "Settings",
};

const KIND_OPTIONS: { value: ProductKind; label: string }[] = [
  { value: "tee", label: "T-shirt" },
  { value: "polo", label: "Polo shirt" },
  { value: "longsleeve", label: "Long sleeve" },
  { value: "hoodie", label: "Hoodie" },
  { value: "crew", label: "Crewneck" },
  { value: "cap", label: "Cap" },
  { value: "mug", label: "Mug" },
  { value: "tote", label: "Tote bag" },
  { value: "other", label: "Other product" },
];

interface AdminData {
  stats: DashboardStats;
  orders: AdminOrder[];
  products: Product[];
  categories: { id: number; name: string; slug: string; description: string; sortOrder: number }[];
  customers: CustomerRow[];
  settings: SiteSettings;
  promoSubscribers: PromoSubscriber[];
  paymentsLive: boolean;
}

export default function AdminDashboard({
  data,
  initialTab,
  editingProduct,
  orderDetail,
}: {
  data: AdminData;
  initialTab: Tab;
  editingProduct: string;
  orderDetail: AdminOrderDetail | null;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuToggleRef = useRef<HTMLButtonElement>(null);
  const router = useRouter();
  const [signedOut, setSignedOut] = useState(false);

  function closeMenu() {
    setMenuOpen(false);
    menuToggleRef.current?.focus();
  }

  function selectTab(next: Tab) {
    setTab(next);
    setMenuOpen(false);
    if (menuOpen) menuToggleRef.current?.focus();
    router.replace(`/admin?tab=${next}`, { scroll: false });
  }

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") { setMenuOpen(false); menuToggleRef.current?.focus(); } };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  async function signOut() {
    await fetch("/api/admin/logout", { method: "POST" });
    setSignedOut(true);
    window.location.reload();
  }

  if (signedOut) {
    return <p className="muted" role="status">Signing you out…</p>;
  }

  const pendingCount = data.orders.filter((o) => o.status === "pending").length;

  return (
    <div className="admin">
      <div className={`admin-bar${menuOpen ? " is-open" : ""}`}>
        <div className="admin-sidebar-brand">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" fill="none" stroke="currentColor" strokeWidth="2"/></svg>
          Kingdom Custom Print
        </div>
        <div className="admin-menu-heading"><strong>Menu</strong><button type="button" onClick={closeMenu} aria-label="Close menu"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19" /></svg></button></div>
        <nav id="admin-menu" aria-label="Dashboard sections" className="admin-tabs">
          {NAV_GROUPS.map((group, gi) => (
            <div key={gi}>
              {group.label ? <p className="admin-nav-group">{group.label}</p> : null}
              {group.tabs.map((tabId) => (
                <div className="admin-nav-item" key={tabId}>
                  <button
                    type="button"
                    className={`admin-tab${tab === tabId ? " is-active" : ""}`}
                    aria-current={tab === tabId ? "page" : undefined}
                    onClick={() => selectTab(tabId)}
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={TAB_ICONS[tabId]} /></svg>
                    {TAB_LABELS[tabId]}
                    {tabId === "orders" && pendingCount > 0 ? <span className="admin-tab-badge">{pendingCount}</span> : null}
                  </button>
                </div>
              ))}
            </div>
          ))}
        </nav>
        <div className="admin-bar-right">
          <Link href="/" className="link">
            View storefront
            <ArrowRight />
          </Link>
          <button type="button" className="btn btn-light btn-sm" onClick={signOut}>
            Sign out
          </button>
        </div>
      </div>

      <div className="admin-content">
      <button ref={menuToggleRef} type="button" className="admin-menu-toggle" aria-expanded={menuOpen} aria-controls="admin-menu" onClick={() => setMenuOpen(true)}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18" /></svg>
        Menu <span className="admin-menu-current">{TAB_LABELS[tab]}</span>
      </button>
      {menuOpen ? <button className="admin-menu-backdrop" type="button" onClick={closeMenu} aria-label="Close menu" /> : null}
      {!data.paymentsLive ? (
        <p className="banner-note" role="status">
          Card payments are unavailable. Add your payment credentials in Settings before accepting card orders.
        </p>
      ) : null}

      {tab === "overview" ? <Overview data={data} onNavigate={selectTab} /> : null}
      {tab === "orders" ? (
        <Orders data={data} detail={orderDetail} />
      ) : null}
      {tab === "products" ? <ProductsPanel key={editingProduct} data={data} editingProduct={editingProduct} /> : null}
      {tab === "inventory" ? <InventoryPanel products={data.products} /> : null}
      {tab === "customers" ? <Customers data={data} /> : null}
      {tab === "quotes" ? <QuotesPanel /> : null}
      {tab === "settings" ? <SettingsPanel settings={data.settings} categories={data.categories} subscribers={data.promoSubscribers} /> : null}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------
   Overview
   ------------------------------------------------------------------------- */

function Overview({
  data,
  onNavigate,
}: {
  data: AdminData;
  onNavigate: (tab: Tab) => void;
}) {
  const { stats, orders } = data;
  const needsAction = orders.filter((o) => o.status === "pending");

  return (
    <section aria-label="Overview">
      <div className="admin-overview-heading"><h2>Store overview</h2><p>See recent activity and manage your store.</p></div>
      <dl className="stat-grid">
        <Stat label="Orders" value={String(stats.orders)} />
        <Stat label="Items ordered" value={String(stats.garments)} />
        <Stat label="Paid revenue" value={formatUSD(stats.revenue)} />
        <Stat label="Awaiting action" value={String(needsAction.length)} />
      </dl>

      <div className="admin-quick-actions" aria-label="Quick actions">
        <button type="button" onClick={() => onNavigate("orders")}><strong>Orders</strong><span>Review customer orders</span><ArrowRight /></button>
        <button type="button" onClick={() => onNavigate("products")}><strong>Products</strong><span>Add or edit products</span><ArrowRight /></button>
        <button type="button" onClick={() => onNavigate("inventory")}><strong>Inventory</strong><span>Update stock quantities</span><ArrowRight /></button>
        <button type="button" onClick={() => onNavigate("settings")}><strong>Website</strong><span>Edit website content</span><ArrowRight /></button>
      </div>

      {needsAction.length ? (
        <div className="admin-block">
          <h2 className="h3">Needs action</h2>
          <p className="small muted">
            These orders have not been marked paid yet.
          </p>
          <button type="button" className="link" onClick={() => onNavigate("orders")}>
            Review all orders
            <ArrowRight />
          </button>
        </div>
      ) : null}

      <div className="admin-block">
        <h2 className="h3">Recent orders</h2>
        {orders.length ? (
          <OrderTable orders={orders.slice(0, 8)} />
        ) : (
          <EmptyState
            title="No orders yet"
            body="Orders appear here as soon as someone checks out."
          />
        )}
      </div>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <dt>{label}</dt>
      <dd className="tnum">{value}</dd>
    </div>
  );
}

/* -------------------------------------------------------------------------
   Orders
   ------------------------------------------------------------------------- */

function Orders({
  data,
  detail,
}: {
  data: AdminData;
  detail: AdminOrderDetail | null;
}) {
  const [orders, setOrders] = useState(data.orders);
  const [filter, setFilter] = useState<OrderStatus | "">("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(detail);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const visible = useMemo(
    () => orders.filter((o) => (!filter || o.status === filter) && (!search.trim() || `${o.reference} ${o.name} ${o.email}`.toLowerCase().includes(search.trim().toLowerCase()))),
    [orders, filter, search]
  );

  const updateStatus = useCallback(
    async (reference: string, status: OrderStatus) => {
      setSaving(true);
      setError(null);
      try {
        const res = await fetch("/api/admin/orders", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reference, status }),
        });
        const json = (await res.json()) as { error?: string };
        if (!res.ok) {
          setError(json.error ?? "Could not update the order.");
          return;
        }
        setOrders((prev) =>
          prev.map((o) => (o.reference === reference ? { ...o, status } : o))
        );
        const detailResponse = await fetch(`/api/admin/orders?ref=${encodeURIComponent(reference)}`);
        if (detailResponse.ok) setSelected(await detailResponse.json());
      } catch {
        setError("Network error. Try again.");
      } finally {
        setSaving(false);
      }
    },
    []
  );

  async function openOrder(reference: string) {
    setError(null);
    try {
      const res = await fetch(`/api/admin/orders?ref=${encodeURIComponent(reference)}`);
      if (!res.ok) {
        setError("Could not load that order.");
        return;
      }
      setSelected(await res.json());
    } catch {
      setError("Network error. Try again.");
    }
  }

  return (
    <section aria-label="Orders">
      <div className="admin-block-head">
        <div>
          <h2 className="h3">Orders</h2>
          <p className="small muted">
            {visible.length} shown · {orders.length} total
          </p>
        </div>
        <div className="field-inline">
          <label className="sr-only" htmlFor="order-search">Search orders</label>
          <input id="order-search" className="input" type="search" placeholder="Search orders" value={search} onChange={(e) => setSearch(e.target.value)} />
          <label className="label" htmlFor="order-filter">
            Status
          </label>
          <select
            id="order-filter"
            className="select select-sm"
            value={filter}
            onChange={(e) => setFilter(e.target.value as OrderStatus | "")}
          >
            <option value="">All statuses</option>
            {ORDER_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error ? (
        <p className="banner-note is-error" role="alert">
          {error}
        </p>
      ) : null}

      {selected ? (
        <OrderDetailPanel
          detail={selected}
          saving={saving}
          onStatus={updateStatus}
          onClose={() => setSelected(null)}
        />
      ) : null}

      {visible.length ? (
        <OrderTable orders={visible} onOpen={openOrder} />
      ) : (
        <EmptyState
          title={filter || search ? "No matching orders" : "No orders yet"}
          body={
            filter || search
              ? "Try a different search or status."
              : "Orders appear here as soon as someone checks out."
          }
        />
      )}
    </section>
  );
}

function OrderTable({
  orders,
  onOpen,
}: {
  orders: AdminOrder[];
  onOpen?: (reference: string) => void;
}) {
  return (
    <div className="table-scroll">
      <table className="data-table admin-orders-table">
        <caption className="sr-only">Orders</caption>
        <thead>
          <tr>
            <th scope="col">Reference</th>
            <th scope="col">Customer</th>
            <th scope="col">Garments</th>
            <th scope="col">Status</th>
            <th scope="col" className="num">
              Total
            </th>
            <th scope="col">Date</th>
            {onOpen ? (
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {orders.map((o) => (
            <tr key={o.reference}>
              <td className="mono" data-label="Reference">{o.reference}</td>
              <td data-label="Customer">
                <span className="wrap-anywhere">{o.name}</span>
                <span className="cell-sub wrap-anywhere">{o.email}</span>
              </td>
              <td className="tnum" data-label="Garments">{o.garmentCount}</td>
              <td data-label="Status">
                <span className={`badge status-${o.status}`}>
                  {ORDER_STATUSES.find((s) => s.value === o.status)?.label ?? o.status}
                </span>
              </td>
              <td className="num tnum" data-label="Total">{formatUSD(o.total)}</td>
              <td className="cell-sub" data-label="Date">
                {new Date(o.createdAt).toLocaleDateString()}
              </td>
              {onOpen ? (
                <td>
                  <button
                    type="button"
                    className="link"
                    onClick={() => onOpen(o.reference)}
                  >
                    Open
                  </button>
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function OrderDetailPanel({
  detail,
  saving,
  onStatus,
  onClose,
}: {
  detail: AdminOrderDetail;
  saving: boolean;
  onStatus: (reference: string, status: OrderStatus) => void;
  onClose: () => void;
}) {
  const allowedStatuses = ADMIN_ORDER_TRANSITIONS[detail.status] ?? [];
  const statusOptions = ORDER_STATUSES.filter(
    (entry) => entry.value === detail.status || allowedStatuses.includes(entry.value)
  );
  return (
    <div className="order-panel" role="region" aria-label={`Order ${detail.reference}`}>
      <div className="order-panel-head">
        <div>
          <h3 className="h3 mono">{detail.reference}</h3>
          <p className="small muted">
            Placed {new Date(detail.createdAt).toLocaleString()}
            {detail.paidAt ? ` · paid ${new Date(detail.paidAt).toLocaleDateString()}` : ""}
          </p>
          <Link className="link small" href={`/admin/invoice?ref=${encodeURIComponent(detail.reference)}`} target="_blank">Print order invoice</Link>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close order">
          <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden="true">
            <path
              d="M3 3l12 12M15 3L3 15"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </div>

      <div className="order-panel-grid">
        <div>
          <h4 className="panel-heading">Customer</h4>
          <p className="small">
            {detail.name}
            <br />
            <a href={`mailto:${detail.email}`}>{detail.email}</a>
            {detail.phone ? (
              <>
                <br />
                {detail.phone}
              </>
            ) : null}
          </p>
          <h4 className="panel-heading">Ship to</h4>
          <address className="small not-italic">
            {detail.addressLine1}
            {detail.addressLine2 ? (
              <>
                <br />
                {detail.addressLine2}
              </>
            ) : null}
            <br />
            {detail.city}, {detail.region} {detail.postal}
            <br />
            {detail.country}
          </address>
          {detail.addressLine1 ? <a className="link small" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([detail.addressLine1, detail.addressLine2, detail.city, detail.region, detail.postal, detail.country].filter(Boolean).join(", "))}`} target="_blank" rel="noopener noreferrer">Open address in maps</a> : null}
          {detail.notes ? (
            <>
              <h4 className="panel-heading">Notes</h4>
              <p className="small wrap-anywhere">{detail.notes}</p>
            </>
          ) : null}
        </div>

        <div>
          <h4 className="panel-heading">Items</h4>
          <ul className="admin-items">
            {detail.items.map((item, i) => (
              <li key={i} className="admin-order-item">
                <div className="admin-order-item-head">
                  <div>
                    <p className="small wrap-anywhere">
                      <strong>{item.quantity} × {item.productName}</strong>
                    </p>
                    <p className="small muted wrap-anywhere">
                      {item.colorName} ·{" "}
                      {item.sizeBreakdown
                        .filter((s) => s.qty > 0)
                        .map((s) => `${s.label}×${s.qty}`)
                        .join(", ")}
                    </p>
                  </div>
                  <p className="tnum small">{formatUSD(item.unitPrice * item.quantity)}</p>
                </div>

                <div className="admin-proof-grid" aria-label={`${item.productName} customer proof previews`}>
                  {(["front", "back"] as const).filter(side => item.saleMode !== "ready-made" || (side === "front" ? item.previewFront : item.previewBack)).map((side) => {
                    const preview = side === "front" ? item.previewFront : item.previewBack;
                    const layerCount = Array.isArray(item.design[side]) ? item.design[side].length : 0;
                    return (
                      <figure key={side} className="admin-proof">
                        <div className="admin-proof-image">
                          <DesignPreviewImage src={preview} alt={`${item.productName} ${side} ${item.saleMode === "ready-made" ? "photo" : "customer proof"}`} kind={item.productKind} color={item.colorHex} back={side === "back"} />
                        </div>
                        <figcaption>
                          <strong>{side === "front" ? "Front" : "Back"}</strong>
                          {item.saleMode !== "ready-made" ? <span className="muted">{layerCount} design {layerCount === 1 ? "element" : "elements"}</span> : null}
                          {preview ? <a className="link" href={preview} download={`${detail.reference}-${i + 1}-${side}`}>Download {item.saleMode === "ready-made" ? "photo" : "proof"}</a> : null}
                        </figcaption>
                      </figure>
                    );
                  })}
                </div>

                {item.saleMode !== "ready-made" ? <p className="hint">Customer-approved screen proof; verify dimensions and source quality before production.</p> : null}
                {sourceArtwork(item.design).length ? (
                  <div className="admin-source-files">
                    <strong className="small">Source artwork saved with order</strong>
                    {sourceArtwork(item.design).map((art, artIndex) => (
                      <div key={`${art.side}-${artIndex}`}>
                        <a className="link small" href={art.src} download={`${detail.reference}-${art.side}-artwork-${artIndex + 1}`}>
                          Download {art.side} artwork {artIndex + 1}
                        </a>
                        {art.origSrc && art.origSrc !== art.src ? <> · <a className="link small" href={art.origSrc} download={`${detail.reference}-${art.side}-unedited-${artIndex + 1}`}>Download unedited image</a></> : null}
                      </div>
                    ))}
                  </div>
                ) : null}
                {item.designNotes ? <p className="small wrap-anywhere"><strong>Design notes:</strong> {item.designNotes}</p> : null}
                {item.roster.length ? (
                  <div className="table-scroll admin-roster-wrap">
                    <table className="data-table admin-roster-table">
                      <caption>Names and numbers ({item.roster.length})</caption>
                      <thead><tr><th>Name</th><th>Number</th><th>Subtitle</th><th>Size</th></tr></thead>
                      <tbody>
                        {item.roster.map((entry) => (
                          <tr key={entry.id}>
                            <td>{entry.name || "—"}</td><td>{entry.number || "—"}</td>
                            <td>{entry.subtitle || "—"}</td><td>{entry.size || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>

          <h4 className="panel-heading">Update status</h4>
          <label className="sr-only" htmlFor="status-select">
            Order status
          </label>
          <select
            id="status-select"
            className="select"
            value={detail.status}
            disabled={saving || allowedStatuses.length === 0}
            onChange={(e) => onStatus(detail.reference, e.target.value as OrderStatus)}
          >
            {statusOptions.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
          <p className="hint">
            {detail.status === "pending"
              ? "Payment is confirmed by the payment provider. You may cancel this unpaid order."
              : allowedStatuses.length
                ? "Only the next valid fulfillment step is available."
                : "This order has no further manual status changes."}
          </p>

          {detail.refundProvider ? <AdminRefund reference={detail.reference} total={detail.total} provider={detail.refundProvider} /> : null}

          <h4 className="panel-heading">Status history</h4>
          {detail.statusHistory.length ? (
            <ol className="admin-status-history">
              {detail.statusHistory.map((event, index) => (
                <li key={`${event.createdAt}-${index}`} className="small">
                  <strong>
                    {ORDER_STATUSES.find((entry) => entry.value === event.toStatus)?.label
                      ?? event.toStatus}
                  </strong>{" "}
                  <span className="muted">
                    by {event.actor} · {new Date(event.createdAt).toLocaleString()}
                  </span>
                  {event.note ? <span className="wrap-anywhere"> — {event.note}</span> : null}
                </li>
              ))}
            </ol>
          ) : (
            <p className="small muted">No recorded transitions yet.</p>
          )}

          <dl className="summary-list">
            <div>
              <dt>Subtotal</dt>
              <dd className="tnum">{formatUSD(detail.subtotal)}</dd>
            </div>
            {detail.discountAmount > 0 ? (
              <div>
                <dt>Discount{detail.discountCode ? ` (${detail.discountCode})` : ""}</dt>
                <dd className="tnum">&minus;{formatUSD(detail.discountAmount)}</dd>
              </div>
            ) : null}
            <div>
              <dt>Shipping</dt>
              <dd className="tnum">
                {detail.shipping === 0 ? "Free" : formatUSD(detail.shipping)}
              </dd>
            </div>
            <div className="summary-total">
              <dt>Total</dt>
              <dd className="tnum">{formatUSD(detail.total)}</dd>
            </div>
          </dl>
        </div>
      </div>
    </div>
  );
}

function sourceArtwork(design: AdminOrderDetail["items"][number]["design"]) {
  return (["front", "back"] as const).flatMap((side) => {
    const layers = Array.isArray(design[side]) ? design[side] : [];
    return layers.flatMap((layer) => {
      if (!layer || typeof layer !== "object") return [];
      const value = layer as { type?: unknown; src?: unknown; origSrc?: unknown };
      return value.type === "image" && typeof value.src === "string"
        ? [{ side, src: value.src, origSrc: typeof value.origSrc === "string" ? value.origSrc : undefined }]
        : [];
    });
  });
}

/* -------------------------------------------------------------------------
   Products
   ------------------------------------------------------------------------- */

interface DraftProduct {
  id?: number;
  name: string;
  slug: string;
  styleCode: string;
  kind: ProductKind;
  saleMode: "customizable" | "ready-made";
  categoryId: string;
  blurb: string;
  description: string;
  material: string;
  basePrice: string;
  compareAt: string;
  printFeePerSide: string;
  frontW: string;
  frontH: string;
  backW: string;
  backH: string;
  featured: boolean;
  active: boolean;
  colors: { slug: string; name: string; hex: string; frontImage?: string | null; backImage?: string | null; photos?: string[]; autoSlug?: boolean }[];
  sizes: { label: string; surcharge: string }[];
  priceBreaks: { minQty: number; amountOff: string }[];
}

function emptyProduct(saleMode: DraftProduct["saleMode"]): DraftProduct {
  return {
    name: "",
    slug: "",
    styleCode: "",
    kind: saleMode === "ready-made" ? "other" : "tee",
    saleMode,
    categoryId: "",
    blurb: "",
    description: "",
    material: "",
    basePrice: "",
    compareAt: "",
    printFeePerSide: "6",
    frontW: "0.42",
    frontH: "0.5",
    backW: "0.62",
    backH: "0.66",
    featured: false,
    active: false,
    colors: saleMode === "ready-made" ? [{ slug: "standard", name: "Standard", hex: "#aaaaaa", photos: [], autoSlug: true }] : [{ slug: "black", name: "Black", hex: "#141414", autoSlug: true }],
    sizes: saleMode === "ready-made" ? [{ label: "One size", surcharge: "0" }] : [
      { label: "S", surcharge: "0" },
      { label: "M", surcharge: "0" },
      { label: "L", surcharge: "0" },
      { label: "XL", surcharge: "0" },
    ],
    priceBreaks: [{ minQty: 1, amountOff: "0" }],
  };
}

function toDraft(p: Product): DraftProduct {
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    styleCode: p.styleCode,
    kind: p.kind,
    saleMode: p.saleMode ?? "customizable",
    categoryId: p.categoryId ? String(p.categoryId) : "",
    blurb: p.blurb,
    description: p.description,
    material: p.material,
    basePrice: String(p.basePrice),
    compareAt: p.compareAt === null ? "" : String(p.compareAt),
    printFeePerSide: String(p.printFeePerSide),
    frontW: String(p.printArea.frontW),
    frontH: String(p.printArea.frontH),
    backW: String(p.printArea.backW),
    backH: String(p.printArea.backH),
    featured: p.featured,
    active: p.active,
    colors: p.colors.map((c) => ({ slug: c.slug, name: c.name, hex: c.hex, frontImage: c.frontImage, backImage: c.backImage, photos: c.photos?.length ? c.photos : [c.frontImage, c.backImage].filter((url): url is string => Boolean(url)) })),
    sizes: p.sizes.map((s) => ({ label: s.label, surcharge: String(s.surcharge) })),
    priceBreaks: p.priceBreaks.map((b) => ({ minQty: b.minQty, amountOff: String(b.amountOff) })),
  };
}

function ProductsPanel({ data, editingProduct }: { data: AdminData; editingProduct: string }) {
  const router = useRouter();
  const [products, setProducts] = useState(data.products);
  const [productSearch, setProductSearch] = useState("");
  const [productFilter, setProductFilter] = useState<"all" | DraftProduct["saleMode"]>("all");
  const [draft, setDraft] = useState<DraftProduct | null>(() => editingProduct === "new-print" ? emptyProduct("customizable") : editingProduct === "new-shop" ? emptyProduct("ready-made") : editingProduct && editingProduct !== "new" ? (data.products.find((p) => String(p.id) === editingProduct) ? toDraft(data.products.find((p) => String(p.id) === editingProduct)!) : null) : null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  function patchDraft(next: Partial<DraftProduct> | ((previous: DraftProduct) => Partial<DraftProduct>)) {
    setDraft((prev) => (prev ? { ...prev, ...(typeof next === "function" ? next(prev) : next) } : prev));
  }

  async function save() {
    if (!draft) return;
    setSaving(true);
    setError(null);
    setSaved(false);

    const payload = {
      id: draft.id,
      name: draft.name,
      slug: draft.slug,
      styleCode: draft.styleCode,
      kind: draft.kind,
      saleMode: draft.saleMode,
      categoryId: draft.categoryId ? Number(draft.categoryId) : null,
      blurb: draft.blurb,
      description: draft.description,
      material: draft.material,
      basePrice: Number(draft.basePrice),
      compareAt: draft.compareAt === "" ? null : Number(draft.compareAt),
      printFeePerSide: Number(draft.printFeePerSide),
      printArea: {
        frontW: Number(draft.frontW),
        frontH: Number(draft.frontH),
        backW: Number(draft.backW),
        backH: Number(draft.backH),
      },
      featured: draft.featured,
      active: draft.active,
      colors: draft.colors.map(color => draft.saleMode === "ready-made" ? { ...color, photos: color.photos ?? [] } : color),
      sizes: draft.sizes.map((s) => ({ label: s.label, surcharge: Number(s.surcharge) })),
      priceBreaks: draft.priceBreaks.map((b) => ({
        minQty: b.minQty,
        amountOff: Number(b.amountOff),
      })),
    };

    try {
      const res = await fetch("/api/admin/products", {
        method: draft.id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { error?: string; id?: number };

      if (!res.ok) {
        setError(json.error ?? "The product could not be saved.");
        return;
      }

      setSaved(true);
      setDraft(null);
      // Refresh from the server so the list reflects stored values.
      router.push("/admin?tab=products");
      router.refresh();
    } catch {
      setError("Network error. Try again.");
    } finally {
      setSaving(false);
    }
  }

  async function toggle(id: number, patchBody: { featured?: boolean; active?: boolean }) {
    const res = await fetch("/api/admin/products", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, ...patchBody }),
    });
    if (res.ok) {
      setProducts((prev) =>
        prev.map((p) => (p.id === id ? { ...p, ...patchBody } : p))
      );
    } else {
      const json = (await res.json()) as { error?: string };
      setError(json.error ?? "That change could not be saved.");
    }
  }

  async function remove(product: Product) {
    const confirmed = window.confirm(
      `Delete “${product.name}”? Past orders keep their own copy of the details, but this product will no longer be orderable.`
    );
    if (!confirmed) return;

    const res = await fetch(`/api/admin/products?id=${product.id}`, { method: "DELETE" });
    if (res.ok) {
      setProducts((prev) => prev.filter((p) => p.id !== product.id));
    } else {
      const json = (await res.json()) as { error?: string };
      setError(json.error ?? "That product could not be deleted.");
    }
  }

  if (editingProduct === "new") return <section aria-label="Choose a product type">
    <div className="admin-block-head"><div><h2 className="h3">What would you like to add?</h2><p className="small muted">Choose how customers will order this product.</p></div><button type="button" className="btn btn-light btn-sm" onClick={() => router.push("/admin?tab=products")}>Back to products</button></div>
    <ProductCreationChoices onChoose={(mode) => router.push(`/admin?tab=products&edit=${mode === "customizable" ? "new-print" : "new-shop"}`)} />
  </section>;

  if (editingProduct) return <section aria-label="Product editor">
    <div className="admin-block-head"><div><h2 className="h3">{draft?.id ? `Edit ${draft.name}` : draft ? (draft.saleMode === "customizable" ? "Add a print product" : "Add a shop product") : "Product not found"}</h2>{draft ? <p className="small muted">{draft.saleMode === "customizable" ? "Customers personalize this item in the design studio." : "Customers buy this item as shown."}</p> : null}</div><button type="button" className="btn btn-light btn-sm" onClick={() => router.push("/admin?tab=products")}>Back to products</button></div>
    {error ? <p className="banner-note is-error" role="alert">{error}</p> : null}
    {draft ? <ProductForm draft={draft} categories={data.categories} saving={saving} onChange={patchDraft} onSave={save} onCancel={() => router.push("/admin?tab=products")} /> : null}
  </section>;

  return (
    <section aria-label="Products">
      <div className="admin-block-head">
        <div>
          <h2 className="h3">Products</h2>
          <p className="small muted">
            {products.length} product{products.length === 1 ? "" : "s"} ·{" "}
            {products.filter((p) => p.active).length} published
          </p>
        </div>
      </div>

      {error ? (
        <p className="banner-note is-error" role="alert">
          {error}
        </p>
      ) : null}
      {saved ? (
        <p className="banner-note is-ok" role="status">
          Product saved.
        </p>
      ) : null}

      <ProductCreationChoices onChoose={(mode) => router.push(`/admin?tab=products&edit=${mode === "customizable" ? "new-print" : "new-shop"}`)} />

      {products.length ? <label className="field admin-product-search">Find a product<input className="input" type="search" placeholder="Search by name or style" value={productSearch} onChange={(event) => setProductSearch(event.target.value)} /></label> : null}
      {products.length ? <div className="admin-product-filters" role="group" aria-label="Filter products by type">
        {([ ["all", "All products"], ["customizable", "Print products"], ["ready-made", "Shop products"] ] as const).map(([value, label]) => <button key={value} type="button" className={`admin-product-filter${productFilter === value ? " is-active" : ""}`} aria-pressed={productFilter === value} onClick={() => setProductFilter(value)}>{label}</button>)}
      </div> : null}

      {draft ? (
        <ProductForm
          draft={draft}
          categories={data.categories}
          saving={saving}
          onChange={patchDraft}
          onSave={save}
          onCancel={() => setDraft(null)}
        />
      ) : null}

      {products.length ? (
        <ul className="product-admin-list">
          {products.filter((p) => (productFilter === "all" || (p.saleMode ?? "customizable") === productFilter) && `${p.name} ${p.styleCode}`.toLowerCase().includes(productSearch.trim().toLowerCase())).map((p) => (
            <li key={p.id} className="product-admin-row">
              <AdminProductThumb product={p} />
              <div className="grow">
                <p className="wrap-anywhere">
                  <strong>{p.name}</strong>
                  {!p.active ? (
                    <span className="badge badge-soft pa-flag">Hidden</span>
                  ) : null}
                </p>
                <p className="small muted wrap-anywhere">
                  {p.saleMode === "ready-made" ? "Shop product" : "Print product"} · {KIND_OPTIONS.find((k) => k.value === p.kind)?.label ?? p.kind} ·{" "}
                  {p.colors.length} colors · {p.sizes.length} sizes
                </p>
              </div>
              <p className="tnum pa-price">{formatUSD(p.basePrice)}</p>
              <div className="pa-actions">
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={p.featured}
                    onChange={(e) => toggle(p.id, { featured: e.target.checked })}
                  />
                  <span className="small">Featured</span>
                </label>
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={p.active}
                    onChange={(e) => toggle(p.id, { active: e.target.checked })}
                  />
                  <span className="small">Published</span>
                </label>
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    router.push(`/admin?tab=products&edit=${p.id}`);
                  }}
                >
                  Edit
                </button>
                <button type="button" className="cart-remove" onClick={() => remove(p)}>
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          title="No products yet"
          body="Choose a product type above to get started."
        />
      )}
      {products.length > 0 && !products.some((p) => (productFilter === "all" || (p.saleMode ?? "customizable") === productFilter) && `${p.name} ${p.styleCode}`.toLowerCase().includes(productSearch.trim().toLowerCase())) ? <p role="status">No matching products. Try a different search or filter.</p> : null}
    </section>
  );
}

function ProductCreationChoices({ onChoose }: { onChoose: (mode: DraftProduct["saleMode"]) => void }) {
  return <div className="admin-product-choices" aria-label="Add a product">
    <button type="button" className="admin-product-choice" onClick={() => onChoose("customizable")}><span className="admin-product-choice-kicker">Design Studio</span><strong>Print product</strong><span>Customers add their own text or artwork before ordering.</span><span className="admin-product-choice-action">Add print product <ArrowRight size={15} /></span></button>
    <button type="button" className="admin-product-choice" onClick={() => onChoose("ready-made")}><span className="admin-product-choice-kicker">SHOP</span><strong>Ready-made product</strong><span>Customers choose from your photos and buy the item as shown.</span><span className="admin-product-choice-action">Add shop product <ArrowRight size={15} /></span></button>
  </div>;
}

function AdminProductThumb({ product }: { product: Product }) {
  const mockup = mockupsForProduct(product)[0];
  const image = product.colors[0]?.frontImage ?? mockup?.front;

  return (
    <div className="pa-thumb">
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image} alt={`${product.name} preview`} />
      ) : (
        <Garment kind={product.kind} color={product.colors[0]?.hex ?? "#141414"} />
      )}
    </div>
  );
}

function ProductColorPhotos({ color, onChange, onUploading }: { color: DraftProduct["colors"][number]; onChange: (patch: { frontImage?: string | null; backImage?: string | null }) => void; onUploading: (delta: number) => void }) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  async function upload(file: File | undefined, side: "frontImage" | "backImage") {
    if (!file) return;
    setError(""); setUploading(true); onUploading(1);
    try {
      if (file.size > 15_000_000) throw new Error("Choose a photo under 15 MB.");
      const localUrl = URL.createObjectURL(file);
      try {
        await new Promise<void>((resolve, reject) => {
          const image = new window.Image();
          image.onload = () => image.naturalWidth && image.naturalHeight ? resolve() : reject(new Error("Choose a valid image."));
          image.onerror = () => reject(new Error("Choose a valid JPG, PNG or WebP photo."));
          image.src = localUrl;
        });
      } finally { URL.revokeObjectURL(localUrl); }
      const form = new FormData(); form.set("image", file);
      const response = await fetch("/api/admin/product-media", { method: "POST", body: form });
      const result = await response.json() as { url?: string; error?: string };
      if (!response.ok || !result.url) throw new Error(result.error || "The photo could not be uploaded.");
      onChange({ [side]: result.url });
    } catch (err) { setError(err instanceof Error ? err.message : "The photo could not be uploaded."); }
    finally { setUploading(false); onUploading(-1); }
  }
  return <div className="admin-color-photos">
    {([ ["frontImage", "Front photo"], ["backImage", "Back photo (optional)"] ] as const).map(([side, label]) => <div key={side}>
      <label className="small">{label}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploading} onChange={(e) => { void upload(e.target.files?.[0], side); e.target.value = ""; }} /></label>
      {color[side] ? <div className="admin-color-photo-preview">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={color[side] ?? ""} alt={`${color.name || "Product"} ${side === "frontImage" ? "front" : "back"}`} />
        <button type="button" className="link" disabled={uploading} onClick={() => onChange({ [side]: null })}>Remove photo</button></div> : null}
    </div>)}
    {uploading ? <p role="status">Uploading photo…</p> : null}
    {error ? <p role="alert">{error}</p> : null}
  </div>;
}

function ProductGallery({ photos, onChange, onUploading }: { photos: string[]; onChange: (photos: string[]) => void; onUploading: (delta: number) => void }) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  async function upload(files: FileList | null) {
    if (!files?.length) return;
    if (photos.length + files.length > 12) { setError("Choose up to 12 photos for this option."); return; }
    setError(""); setUploading(true); onUploading(1);
    const next = [...photos];
    try {
      for (const file of Array.from(files)) {
        if (file.size > 15_000_000) throw new Error("Each photo must be under 15 MB.");
        const url = URL.createObjectURL(file);
        try { await new Promise<void>((resolve, reject) => { const image = new window.Image(); image.onload = () => image.naturalWidth && image.naturalHeight ? resolve() : reject(new Error("Choose a valid image.")); image.onerror = () => reject(new Error("Choose a valid JPG, PNG or WebP photo.")); image.src = url; }); }
        finally { URL.revokeObjectURL(url); }
        const form = new FormData(); form.set("image", file);
        const response = await fetch("/api/admin/product-media", { method: "POST", body: form });
        const result = await response.json() as { url?: string; error?: string };
        if (!response.ok || !result.url) throw new Error(result.error || "The photo could not be uploaded.");
        next.push(result.url); onChange([...next]);
      }
    } catch (err) { setError(err instanceof Error ? err.message : "The photo could not be uploaded."); }
    finally { setUploading(false); onUploading(-1); }
  }
  return <div className="admin-color-photos"><label className="small">Product photos<input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={uploading} onChange={e => { void upload(e.target.files); e.target.value = ""; }} /></label>
    <p className="hint">The first photo is the cover. Add up to 12 photos in any order.</p>
    <div className="admin-gallery-list">{photos.map((src, index) => <div key={src} className="admin-gallery-item">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={`Photo ${index + 1}`} /><span>{index === 0 ? "Cover" : `Photo ${index + 1}`}</span>
      {index > 0 ? <button type="button" className="link" disabled={uploading} onClick={() => { const next = [...photos]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; onChange(next); }} aria-label={`Move photo ${index + 1} earlier`}>Move earlier</button> : null}
      <button type="button" className="link" disabled={uploading} onClick={() => onChange(photos.filter((_, i) => i !== index))} aria-label={`Remove photo ${index + 1}`}>Remove</button>
    </div>)}</div>
    {uploading ? <p role="status">Uploading photos…</p> : null}{error ? <p role="alert">{error}</p> : null}
  </div>;
}

function ProductForm({
  draft,
  categories,
  saving,
  onChange,
  onSave,
  onCancel,
}: {
  draft: DraftProduct;
  categories: { id: number; name: string }[];
  saving: boolean;
  onChange: (next: Partial<DraftProduct> | ((previous: DraftProduct) => Partial<DraftProduct>)) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const [colorSearch, setColorSearch] = useState("");
  const [uploads, setUploads] = useState(0);
  return (
    <form
      className="product-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!uploads) onSave();
      }}
    >
      <div className="field-grid">
        {draft.saleMode === "ready-made" ? <p className="hint admin-stock-hint">After saving, enter stock quantities in Inventory. Customers cannot order an option without stock.</p> : null}
        <div className="field">
          <label className="label" htmlFor="p-name">
            Product name
          </label>
          <input
            id="p-name"
            className="input"
            value={draft.name}
            required
            onChange={(e) => onChange({ name: e.target.value })}
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="p-style">
            Style code
          </label>
          <input
            id="p-style"
            className="input"
            value={draft.styleCode}
            placeholder="e.g. RT2000"
            onChange={(e) => onChange({ styleCode: e.target.value })}
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="p-kind">
            Type
          </label>
          <select
            id="p-kind"
            className="select"
            value={draft.kind}
            onChange={(e) => onChange({ kind: e.target.value as ProductKind })}
          >
            {KIND_OPTIONS.filter(k => draft.saleMode === "ready-made" || k.value !== "other").map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="label" htmlFor="p-cat">
            Category
          </label>
          <select
            id="p-cat"
            className="select"
            value={draft.categoryId}
            onChange={(e) => onChange({ categoryId: e.target.value })}
          >
            <option value="">Uncategorised</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="label" htmlFor="p-base">
            Base price (USD)
          </label>
          <input
            id="p-base"
            className="input"
            type="number"
            min={0}
            step="0.01"
            required
            value={draft.basePrice}
            onChange={(e) => onChange({ basePrice: e.target.value })}
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="p-compare">
            Compare-at price (optional)
          </label>
          <input
            id="p-compare"
            className="input"
            type="number"
            min={0}
            step="0.01"
            value={draft.compareAt}
            onChange={(e) => onChange({ compareAt: e.target.value })}
          />
        </div>
        {draft.saleMode === "customizable" ? <div className="field">
          <label className="label" htmlFor="p-fee">
            Print fee per side (USD)
          </label>
          <input
            id="p-fee"
            className="input"
            type="number"
            min={0}
            step="0.01"
            value={draft.printFeePerSide}
            onChange={(e) => onChange({ printFeePerSide: e.target.value })}
          />
        </div> : null}
        <div className="field">
          <label className="label" htmlFor="p-material">
            Material
          </label>
          <input
            id="p-material"
            className="input"
            value={draft.material}
            placeholder="e.g. 100% ringspun cotton, 220 gsm"
            onChange={(e) => onChange({ material: e.target.value })}
          />
        </div>
      </div>

      <div className="field">
        <label className="label" htmlFor="p-blurb">
          Short description
        </label>
        <input
          id="p-blurb"
          className="input"
          value={draft.blurb}
          onChange={(e) => onChange({ blurb: e.target.value })}
        />
      </div>

      <div className="field">
        <label className="label" htmlFor="p-desc">
          Full description
        </label>
        <textarea
          id="p-desc"
          className="textarea"
          rows={4}
          value={draft.description}
          onChange={(e) => onChange({ description: e.target.value })}
        />
      </div>

      {draft.saleMode === "customizable" ? <details className="admin-advanced">
      <summary>Print area settings</summary>
      <fieldset className="fieldset">
        <legend className="label">Printable area</legend>
        <p className="hint">
          Share of the garment each side can print into, from 0.05 to 0.98. Larger
          values let artwork run closer to the seams.
        </p>
        <div className="field-grid field-grid-4">
          {(
            [
              ["frontW", "Front width"],
              ["frontH", "Front height"],
              ["backW", "Back width"],
              ["backH", "Back height"],
            ] as const
          ).map(([key, label]) => (
            <div className="field" key={key}>
              <label className="label" htmlFor={`p-${key}`}>
                {label}
              </label>
              <input
                id={`p-${key}`}
                className="input"
                type="number"
                min={0.05}
                max={0.98}
                step="0.01"
                value={draft[key]}
                onChange={(e) => onChange({ [key]: e.target.value } as Partial<DraftProduct>)}
              />
            </div>
          ))}
        </div>
      </fieldset>
      </details> : null}

      <fieldset className="fieldset">
        <legend className="label">{draft.saleMode === "ready-made" ? "Product options and photos" : "Colors"}</legend>
        <p className="hint">{draft.saleMode === "ready-made" ? "Use Standard for an item with no color options, or add each color with its matching photos. Add at least one photo per option before publishing." : "Add each color, choose its swatch and upload matching photos."} Photos can be JPG, PNG or WebP, up to 15 MB each.</p>
        {draft.saleMode === "customizable" ? <p className="hint">Upload both front and back photos to use them in the design studio.</p> : null}
        {draft.colors.length > 8 ? <label className="field">Find a color<input className="input" type="search" value={colorSearch} onChange={(e) => setColorSearch(e.target.value)} placeholder="Search colors" /></label> : null}
        <div className="repeat-list">
          {draft.colors.map((c, i) => ({ c, i })).filter(({ c }) => !c.name || c.name.toLowerCase().includes(colorSearch.trim().toLowerCase())).map(({ c, i }) => (
            <div className="repeat-row" key={i}>
              <div className="field">
                <label className="label" htmlFor={`c-name-${i}`}>
                  Color name
                </label>
                <input
                  id={`c-name-${i}`}
                  className="input"
                  value={c.name}
                  onChange={(e) => {
                    const colors = [...draft.colors];
                    const name = e.target.value;
                    colors[i] = { ...c, name, slug: c.autoSlug ? name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) : c.slug };
                    onChange({ colors });
                  }}
                />
              </div>
              <div className="field">
                <label className="label" htmlFor={`c-hex-${i}`}>
                  Swatch color
                </label>
                <input
                  id={`c-hex-${i}`}
                  className="input input-color"
                  type="color"
                  value={/^#[0-9a-f]{6}$/i.test(c.hex) ? c.hex : "#141414"}
                  onChange={(e) => {
                    const colors = [...draft.colors];
                    colors[i] = { ...c, hex: e.target.value };
                    onChange({ colors });
                  }}
                />
              </div>
              <button
                type="button"
                className="cart-remove"
                onClick={() =>
                  onChange({ colors: draft.colors.filter((_, idx) => idx !== i) })
                }
                disabled={draft.colors.length <= 1 || uploads > 0}
              >
                Remove
              </button>
              {draft.saleMode === "ready-made" ? <ProductGallery photos={c.photos ?? []} onUploading={(delta) => setUploads(count => count + delta)} onChange={(photos) => onChange(previous => ({ colors: previous.colors.map((entry, index) => index === i ? { ...entry, photos, frontImage: photos[0] ?? null, backImage: photos[1] ?? null } : entry) }))} /> : <ProductColorPhotos color={c} onUploading={(delta) => setUploads(count => count + delta)} onChange={(patch) => onChange(previous => ({ colors: previous.colors.map((entry, index) => index === i ? { ...entry, ...patch } : entry) }))} />}
            </div>
          ))}
        </div>
        <button
          type="button"
          className="btn btn-light btn-sm add-row"
          disabled={uploads > 0}
          onClick={() =>
            onChange({
              colors: [...draft.colors, { slug: "", name: "", hex: "#3A3A3C", autoSlug: true }],
            })
          }
        >
          Add color
        </button>
      </fieldset>

      <fieldset className="fieldset">
        <legend className="label">{draft.saleMode === "ready-made" ? "Sizes or options" : "Sizes"}</legend>
        <p className="hint">For an item without sizes, use one option named “One size.”</p>
        <div className="repeat-list">
          {draft.sizes.map((s, i) => (
            <div className="repeat-row repeat-row-sm" key={i}>
              <div className="field">
                <label className="label" htmlFor={`s-label-${i}`}>
                  Label
                </label>
                <input
                  id={`s-label-${i}`}
                  className="input"
                  value={s.label}
                  onChange={(e) => {
                    const sizes = [...draft.sizes];
                    sizes[i] = { ...s, label: e.target.value };
                    onChange({ sizes });
                  }}
                />
              </div>
              <div className="field">
                <label className="label" htmlFor={`s-sur-${i}`}>
                  Surcharge
                </label>
                <input
                  id={`s-sur-${i}`}
                  className="input"
                  type="number"
                  min={0}
                  step="0.01"
                  value={s.surcharge}
                  onChange={(e) => {
                    const sizes = [...draft.sizes];
                    sizes[i] = { ...s, surcharge: e.target.value };
                    onChange({ sizes });
                  }}
                />
              </div>
              <button
                type="button"
                className="cart-remove"
                onClick={() => onChange({ sizes: draft.sizes.filter((_, idx) => idx !== i) })}
                disabled={draft.sizes.length <= 1}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
        <button
          type="button"
          className="btn btn-light btn-sm add-row"
          onClick={() => onChange({ sizes: [...draft.sizes, { label: "", surcharge: "0" }] })}
        >
          Add size
        </button>
      </fieldset>

      <fieldset className="fieldset">
        <legend className="label">Quantity breaks</legend>
        <p className="hint">
          When an order reaches this quantity, the amount is added to the base
          price per item. Use a negative number for a discount.
        </p>
        <div className="repeat-list">
          {draft.priceBreaks.map((b, i) => (
            <div className="repeat-row repeat-row-sm" key={i}>
              <div className="field">
                <label className="label" htmlFor={`b-qty-${i}`}>
                  From quantity
                </label>
                <input
                  id={`b-qty-${i}`}
                  className="input"
                  type="number"
                  min={1}
                  step={1}
                  value={b.minQty}
                  onChange={(e) => {
                    const priceBreaks = [...draft.priceBreaks];
                    priceBreaks[i] = { ...b, minQty: Number(e.target.value) };
                    onChange({ priceBreaks });
                  }}
                />
              </div>
              <div className="field">
                <label className="label" htmlFor={`b-off-${i}`}>
                  Price change
                </label>
                <input
                  id={`b-off-${i}`}
                  className="input"
                  type="number"
                  step="0.01"
                  value={b.amountOff}
                  onChange={(e) => {
                    const priceBreaks = [...draft.priceBreaks];
                    priceBreaks[i] = { ...b, amountOff: e.target.value };
                    onChange({ priceBreaks });
                  }}
                />
              </div>
              <button
                type="button"
                className="cart-remove"
                onClick={() =>
                  onChange({ priceBreaks: draft.priceBreaks.filter((_, idx) => idx !== i) })
                }
                disabled={draft.priceBreaks.length <= 1}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
        <button
          type="button"
          className="btn btn-light btn-sm add-row"
          onClick={() =>
            onChange({
              priceBreaks: [...draft.priceBreaks, { minQty: 12, amountOff: "-2" }],
            })
          }
        >
          Add break
        </button>
      </fieldset>

      <div className="toggle-row">
        <label className="checkbox">
          <input
            type="checkbox"
            checked={draft.active}
            onChange={(e) => onChange({ active: e.target.checked })}
          />
          <span>Published on the storefront</span>
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={draft.featured}
            onChange={(e) => onChange({ featured: e.target.checked })}
          />
          <span>Show as featured</span>
        </label>
      </div>

      <div className="form-actions">
        <button type="button" className="btn btn-ghost" disabled={uploads > 0} onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn" disabled={saving || uploads > 0}>
          {saving ? "Saving…" : uploads ? "Uploading photo…" : draft.id ? "Save changes" : "Create product"}
        </button>
      </div>
    </form>
  );
}

/* -------------------------------------------------------------------------
   Customers
   ------------------------------------------------------------------------- */

function Customers({ data }: { data: AdminData }) {
  return (
    <>
      <MemberDiscounts />
      <section aria-label="Order customers" className="admin-subsection">
        <div className="admin-block-head">
          <div>
            <h2 className="h3">Order customers</h2>
            <p className="small muted">
              {data.customers.length
                ? `${data.customers.length} total`
                : "Customers are created automatically when someone places an order."}
            </p>
          </div>
        </div>

        {data.customers.length ? (
          <div className="table-scroll">
            <table className="data-table">
              <caption className="sr-only">Customers</caption>
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Email</th>
                  <th scope="col">Phone</th>
                  <th scope="col" className="num">
                    Orders
                  </th>
                  <th scope="col" className="num">
                    Spent
                  </th>
                  <th scope="col">Last order</th>
                </tr>
              </thead>
              <tbody>
                {data.customers.map((c) => (
                  <tr key={c.email}>
                    <td className="wrap-anywhere">{c.name || "—"}</td>
                    <td>
                      <a href={`mailto:${c.email}`} className="wrap-anywhere">
                        {c.email}
                      </a>
                    </td>
                    <td>{c.phone || "—"}</td>
                    <td className="num tnum">{c.orders}</td>
                    <td className="num tnum">{formatUSD(c.spent)}</td>
                    <td className="cell-sub">
                      {c.lastOrderAt ? new Date(c.lastOrderAt).toLocaleDateString() : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="admin-empty">
            <p className="small muted">No order customers yet.</p>
          </div>
        )}
      </section>
    </>
  );
}

/* -------------------------------------------------------------------------
   Settings
   ------------------------------------------------------------------------- */

function SettingsPanel({
  settings,
  categories: initialCategories,
  subscribers,
}: {
  settings: SiteSettings;
  categories: AdminData["categories"];
  subscribers: PromoSubscriber[];
}) {
  const [form, setForm] = useState(settings);
  const [homepageBaseline, setHomepageBaseline] = useState(() => homepageContentFromSettings(settings));
  const [categories, setCategories] = useState(initialCategories);
  const [categoryDraft, setCategoryDraft] = useState<{ id?: number; name: string; slug: string; description: string; sortOrder: string } | null>(null);
  const [categorySaving, setCategorySaving] = useState(false);
  const [saving, setSaving] = useState(false);
  const [state, setState] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const router = useRouter();

  const [uploadingBrandImage, setUploadingBrandImage] = useState(false);
  async function uploadBrandImage(key: "siteLogo" | "heroImage1" | "heroImage2" | "heroImage3", file: File | undefined) {
    if (!file || uploadingBrandImage || saving) return;
    setUploadingBrandImage(true);
    setState(null);
    try {
      const data = new FormData();
      data.append("image", file);
      const response = await fetch("/api/admin/product-media", { method: "POST", body: data });
      const result = await response.json() as { url?: string; error?: string };
      if (!response.ok || !result.url) throw new Error(result.error || "The image could not be uploaded.");
      setForm(current => ({ ...current, [key]: result.url! }));
      setState({ tone: "ok", text: "Image ready. Select Save settings to publish your changes." });
    } catch (error) {
      setState({ tone: "error", text: error instanceof Error ? error.message : "The image could not be uploaded. Try again." });
    } finally {
      setUploadingBrandImage(false);
    }
  }

  const [uploadingPromoImage, setUploadingPromoImage] = useState(false);
  function setPromo<K extends keyof SiteSettings["promoPopup"]>(key: K, value: SiteSettings["promoPopup"][K]) {
    setForm((current) => ({ ...current, promoPopup: { ...current.promoPopup, [key]: value } }));
  }
  async function uploadPromoImage(file: File | undefined) {
    if (!file || uploadingPromoImage || saving) return;
    setUploadingPromoImage(true);
    setState(null);
    try {
      const data = new FormData();
      data.append("image", file);
      const response = await fetch("/api/admin/product-media", { method: "POST", body: data });
      const result = await response.json() as { url?: string; error?: string };
      if (!response.ok || !result.url) throw new Error(result.error || "The image could not be uploaded.");
      setPromo("image", result.url);
      setState({ tone: "ok", text: "Banner image ready. Select Save settings to publish your changes." });
    } catch (error) {
      setState({ tone: "error", text: error instanceof Error ? error.message : "The image could not be uploaded. Try again." });
    } finally {
      setUploadingPromoImage(false);
    }
  }
  function downloadSubscribers() {
    const rows = [
      ["Email", "Code", "Offer", "Status", "Expires", "Signed up at"],
      ...subscribers.map((subscriber) => [
        subscriber.email,
        subscriber.code ?? "",
        subscriber.offer,
        promoCodeStatusLabel(subscriber.status),
        subscriber.expiresAt,
        subscriber.createdAt,
      ]),
    ];
    const csv = rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "promo-subscribers.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (saving || uploadingBrandImage || uploadingPromoImage) return;
    setSaving(true);
    setState(null);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          expectedHomepageContent: homepageBaseline,
          shippingFlat: Number(form.shippingFlat),
          freeShippingThreshold: Number(form.freeShippingThreshold),
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setState({ tone: "error", text: json.error ?? "Settings could not be saved." });
        return;
      }
      setHomepageBaseline(homepageContentFromSettings(form));
      setState({ tone: "ok", text: "Settings saved. They apply across the storefront." });
      router.refresh();
    } catch {
      setState({ tone: "error", text: "Network error. Try again." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-label="Site settings">
      <div className="admin-block-head">
        <div>
          <h2 className="h3">Site settings</h2>
          <p className="small muted">
            These values control the announcement bar, shipping and the contact details
            in the footer.
          </p>
        </div>
      </div>

      {state ? (
        <p
          className={`banner-note${state.tone === "error" ? " is-error" : " is-ok"}`}
          role={state.tone === "error" ? "alert" : "status"}
        >
          {state.text}
        </p>
      ) : null}

      <form className="settings-form" onSubmit={save}>
        <fieldset className="fieldset">
          <legend className="label">Website logo</legend>
          <p className="hint">This logo appears in the site header, mobile menu, footer and design studio. A transparent PNG works well.</p>
          <div className="admin-brand-logo-preview"><Image src={form.siteLogo} alt="Current logo preview" width={220} height={100} unoptimized /></div>
          <label className="label" htmlFor="s-site-logo">Replace logo</label>
          <input id="s-site-logo" className="admin-image-upload" type="file" accept="image/jpeg,image/png,image/webp" disabled={saving || uploadingBrandImage} onChange={(event) => { void uploadBrandImage("siteLogo", event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} />
          <span className="hint">JPG, PNG or WebP, up to 15 MB. Save settings to publish.</span>
          {form.siteLogo !== "/brand/kingdom-logo.png" ? <button type="button" className="btn btn-light" disabled={saving || uploadingBrandImage} onClick={() => setForm(current => ({ ...current, siteLogo: "/brand/kingdom-logo.png" }))}>Restore original logo</button> : null}
        </fieldset>
        <fieldset className="fieldset">
          <legend className="label">Homepage introduction</legend>
          <p className="hint">Edit the text shown over the homepage slideshow.</p>
          <div className="admin-home-preview" style={{ backgroundImage: `linear-gradient(90deg, rgba(0,0,0,.78), rgba(0,0,0,.35)), url("${form.heroImage1}")` }}>
            <label><span className="sr-only">Preview small heading</span><input className="admin-preview-label" value={form.heroLabel} maxLength={80} onChange={(e) => setForm({ ...form, heroLabel: e.target.value })} /></label>
            <label><span className="sr-only">Preview headline first line</span><input className="admin-preview-heading" value={form.heroHeadlineTop} maxLength={100} onChange={(e) => setForm({ ...form, heroHeadlineTop: e.target.value })} /></label>
            <label><span className="sr-only">Preview headline second line</span><input className="admin-preview-heading" value={form.heroHeadlineBottom} maxLength={100} onChange={(e) => setForm({ ...form, heroHeadlineBottom: e.target.value })} /></label>
            <label><span className="sr-only">Preview description</span><textarea className="admin-preview-description" value={form.heroDescription} maxLength={350} rows={3} onChange={(e) => setForm({ ...form, heroDescription: e.target.value })} /></label>
          </div>
          <p className="hint">Edit text directly in the preview or use the fields below. Select Save settings to publish.</p>
          {([
            ["heroLabel", "Small heading"], ["heroHeadlineTop", "Headline, first line"],
            ["heroHeadlineBottom", "Headline, second line"], ["heroDescription", "Description"],
          ] as const).map(([key, label]) => <div className="field" key={key}>
            <label className="label" htmlFor={`s-${key}`}>{label}</label>
            <input id={`s-${key}`} className="input" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
          </div>)}
          {(["heroImage1", "heroImage2", "heroImage3"] as const).map((key, index) => <div className="field" key={key}>
            <label className="label" htmlFor={`s-${key}`}>Slideshow image {index + 1}</label>
            <select id={`s-${key}`} className="select" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })}>{HERO_IMAGES.map((image) => <option key={image.src} value={image.src}>{image.name}</option>)}{!HERO_IMAGES.some(image => image.src === form[key]) ? <option value={form[key]}>Uploaded photo</option> : null}</select>
            <div className="admin-slide-preview"><Image src={form[key]} alt={`Slideshow image ${index + 1} preview`} width={480} height={240} unoptimized /></div>
            <label className="label" htmlFor={`s-upload-${key}`}>Upload a new image</label>
            <input id={`s-upload-${key}`} className="admin-image-upload" type="file" accept="image/jpeg,image/png,image/webp" disabled={saving || uploadingBrandImage} onChange={(event) => { void uploadBrandImage(key, event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} />
            <span className="hint">JPG, PNG or WebP, up to 15 MB.</span>
          </div>)}
        </fieldset>
        <fieldset className="fieldset">
          <legend className="label">Homepage product section</legend>
          <p className="hint">Edit the heading and introduction above the product tabs.</p>
          <div className="admin-section-preview">
            <label><span className="sr-only">Product section heading</span><input value={form.homeProductsTitle} maxLength={100} onChange={(e) => setForm({ ...form, homeProductsTitle: e.target.value })} /></label>
            <label><span className="sr-only">Product section description</span><textarea rows={2} value={form.homeProductsDescription} maxLength={350} onChange={(e) => setForm({ ...form, homeProductsDescription: e.target.value })} /></label>
          </div>
        </fieldset>
        <fieldset className="fieldset">
          <legend className="label">Homepage contact section</legend>
          <p className="hint">Edit the invitation above the contact button.</p>
          <div className="admin-section-preview">
            <label><span className="sr-only">Contact section heading</span><input value={form.homeContactTitle} maxLength={100} onChange={(e) => setForm({ ...form, homeContactTitle: e.target.value })} /></label>
            <label><span className="sr-only">Contact section description</span><textarea rows={3} value={form.homeContactDescription} maxLength={350} onChange={(e) => setForm({ ...form, homeContactDescription: e.target.value })} /></label>
          </div>
        </fieldset>
        <div className="field">
          <label className="label" htmlFor="s-announcement">
            Announcement bar
          </label>
          <input
            id="s-announcement"
            className="input"
            value={form.announcement}
            placeholder="Leave blank to hide the bar"
            onChange={(e) => setForm({ ...form, announcement: e.target.value })}
          />
          <span className="hint">Shown across the top of every page.</span>
        </div>

        <div className="field">
          <label className="label" htmlFor="s-announcement-link">
            Announcement link
          </label>
          <input
            id="s-announcement-link"
            className="input"
            value={form.announcementLink}
            placeholder="/shop"
            onChange={(e) => setForm({ ...form, announcementLink: e.target.value })}
          />
          <span className="hint">Optional. Use a page on your website, such as /shop. Leave blank to keep the bar as plain text.</span>
        </div>

        <div className="field">
          <label className="label" htmlFor="s-footer-blurb">
            Footer introduction
          </label>
          <textarea
            id="s-footer-blurb"
            className="textarea"
            rows={3}
            maxLength={350}
            value={form.footerBlurb}
            onChange={(e) => setForm({ ...form, footerBlurb: e.target.value })}
          />
          <span className="hint">Shown in the footer beside your logo.</span>
        </div>

        <div className="field-grid">
          <div className="field">
            <label className="label" htmlFor="s-shipping">
              Flat shipping rate (USD)
            </label>
            <input
              id="s-shipping"
              className="input"
              type="number"
              min={0}
              step="0.01"
              value={form.shippingFlat}
              onChange={(e) => setForm({ ...form, shippingFlat: Number(e.target.value) })}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="s-threshold">
              Free shipping over (USD)
            </label>
            <input
              id="s-threshold"
              className="input"
              type="number"
              min={0}
              step="1"
              value={form.freeShippingThreshold}
              onChange={(e) =>
                setForm({ ...form, freeShippingThreshold: Number(e.target.value) })
              }
            />
            <span className="hint">Set to 0 to disable free shipping.</span>
          </div>
        </div>

        <div className="field">
          <label className="label" htmlFor="s-days">
            Production time
          </label>
          <input
            id="s-days"
            className="input"
            value={form.productionDays}
            placeholder="e.g. 3-5 business days after artwork approval"
            onChange={(e) => setForm({ ...form, productionDays: e.target.value })}
          />
        </div>

        <fieldset className="fieldset">
          <legend className="label">Contact details</legend>
          <p className="hint">
            These appear in the footer. They stay blank until you fill them in.
          </p>
          <div className="field-grid">
            <div className="field">
              <label className="label" htmlFor="s-email">
                Contact email
              </label>
              <input
                id="s-email"
                className="input"
                type="email"
                value={form.contactEmail}
                onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="s-phone">
                Contact phone
              </label>
              <input
                id="s-phone"
                className="input"
                value={form.contactPhone}
                onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
              />
            </div>
          </div>
          <div className="field">
            <label className="label" htmlFor="s-address">
              Business address
            </label>
            <input
              id="s-address"
              className="input"
              value={form.businessAddress}
              onChange={(e) => setForm({ ...form, businessAddress: e.target.value })}
            />
          </div>
        </fieldset>

        <fieldset className="fieldset">
          <legend className="label">Promo pop-up</legend>
          <p className="hint">
            A sign-up card shown on storefront pages. Visitors who enter their email are sent a
            random one-time code by email to enter in the cart or at checkout.
          </p>
          <label className="checkbox">
            <input type="checkbox" checked={form.promoPopup.enabled} onChange={(e) => setPromo("enabled", e.target.checked)} />
            <span>Show the promo pop-up on the storefront</span>
          </label>
          <label className="checkbox">
            <input type="checkbox" checked={form.promoPopup.discountActive} onChange={(e) => setPromo("discountActive", e.target.checked)} />
            <span>Sign-ups are open for this offer (new codes are issued)</span>
          </label>

          <div className="field">
            <span className="label">Banner image</span>
            {form.promoPopup.image ? (
              <>
                <div className="admin-promo-image-preview"><Image src={form.promoPopup.image} alt="Promo pop-up banner preview" width={400} height={220} unoptimized /></div>
                <button type="button" className="btn btn-light" disabled={saving || uploadingPromoImage} onClick={() => setPromo("image", "")}>Remove image</button>
              </>
            ) : (
              <>
                <p className="hint">No banner image: the pop-up shows your offer label on a red banner instead.</p>
                <button
                  type="button"
                  className="btn btn-light"
                  disabled={saving || uploadingPromoImage}
                  onClick={() => {
                    setPromo("image", DEFAULT_PROMO_POPUP.image);
                    setPromo("imageAlt", DEFAULT_PROMO_POPUP.imageAlt);
                  }}
                >
                  Use holiday banner
                </button>
              </>
            )}
            <label className="label" htmlFor="s-promo-image-upload">Upload banner image</label>
            <input id="s-promo-image-upload" className="admin-image-upload" type="file" accept="image/jpeg,image/png,image/webp" disabled={saving || uploadingPromoImage} onChange={(event) => { void uploadPromoImage(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} />
            <span className="hint">Wide image works best (about 16:10). JPG, PNG or WebP, up to 15 MB.</span>
          </div>
          <div className="field">
            <label className="label" htmlFor="s-promo-image-alt">Image description</label>
            <input id="s-promo-image-alt" className="input" value={form.promoPopup.imageAlt} maxLength={160} placeholder="Holiday sale banner" onChange={(e) => setPromo("imageAlt", e.target.value)} />
            <span className="hint">Read by screen readers when a banner image is used.</span>
          </div>
          <div className="field">
            <label className="label" htmlFor="s-promo-heading">Heading</label>
            <input id="s-promo-heading" className="input" value={form.promoPopup.heading} maxLength={100} onChange={(e) => setPromo("heading", e.target.value)} />
          </div>
          <div className="field">
            <label className="label" htmlFor="s-promo-desc">Description</label>
            <textarea id="s-promo-desc" className="textarea" rows={2} maxLength={350} value={form.promoPopup.description} onChange={(e) => setPromo("description", e.target.value)} />
          </div>
          <div className="field-grid">
            <div className="field">
              <label className="label" htmlFor="s-promo-button">Button label</label>
              <input id="s-promo-button" className="input" maxLength={40} value={form.promoPopup.buttonText} onChange={(e) => setPromo("buttonText", e.target.value)} />
            </div>
            <div className="field">
              <label className="label" htmlFor="s-promo-dismiss">Dismiss label</label>
              <input id="s-promo-dismiss" className="input" maxLength={40} value={form.promoPopup.dismissText} onChange={(e) => setPromo("dismissText", e.target.value)} />
            </div>
          </div>
          <div className="field-grid">
            <div className="field">
              <label className="label" htmlFor="s-promo-prefix">Code prefix</label>
              <input id="s-promo-prefix" className="input" value={form.promoPopup.codePrefix} maxLength={10} autoCapitalize="characters" spellCheck={false} onChange={(e) => setPromo("codePrefix", e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} />
              <span className="hint">2–10 letters or numbers. Each sign-up receives a random code such as WELCOME-K7M3QX.</span>
            </div>
            <div className="field">
              <label className="label" htmlFor="s-promo-type">Discount type</label>
              <select id="s-promo-type" className="select" value={form.promoPopup.discountType} onChange={(e) => setPromo("discountType", e.target.value as PromoDiscountType)}>
                <option value="percent">Percentage off</option>
                <option value="fixed">Fixed amount off (USD)</option>
              </select>
            </div>
          </div>
          <div className="field-grid">
            <div className="field">
              <label className="label" htmlFor="s-promo-value">{form.promoPopup.discountType === "percent" ? "Percent off (1–100)" : "Amount off (USD)"}</label>
              <input id="s-promo-value" className="input" type="number" min={form.promoPopup.discountType === "percent" ? 1 : 0.01} max={form.promoPopup.discountType === "percent" ? 100 : 100000} step={form.promoPopup.discountType === "percent" ? 1 : 0.01} value={form.promoPopup.discountValue} onChange={(e) => setPromo("discountValue", e.target.value === "" ? 0 : Number(e.target.value))} />
            </div>
            <div className="field">
              <label className="label" htmlFor="s-promo-min">Minimum order subtotal (USD)</label>
              <input id="s-promo-min" className="input" type="number" min={0} step="0.01" value={form.promoPopup.minSubtotal} onChange={(e) => setPromo("minSubtotal", e.target.value === "" ? 0 : Number(e.target.value))} />
              <span className="hint">Set to 0 to allow any purchase.</span>
            </div>
          </div>
          <div className="field">
            <label className="label" htmlFor="s-promo-expiry">Offer ends (optional)</label>
            <input id="s-promo-expiry" className="input" type="date" value={form.promoPopup.expiresAt} onChange={(e) => setPromo("expiresAt", e.target.value)} />
            <span className="hint">Valid through this date (UTC). Leave blank for no expiry.</span>
          </div>
        </fieldset>

        {uploadingBrandImage || uploadingPromoImage ? <p role="status">Uploading image…</p> : null}
        {state ? <p className={`banner-note${state.tone === "error" ? " is-error" : " is-ok"}`}>{state.text}</p> : null}
        <button type="submit" className="btn" disabled={saving || uploadingBrandImage || uploadingPromoImage}>
          {saving ? "Saving…" : "Save settings"}
        </button>
      </form>

      <div className="admin-subsection">
        <div className="admin-block-head">
          <div>
            <h3 className="h3">Promo subscribers</h3>
            <p className="small muted">Email addresses collected by the promo pop-up.</p>
          </div>
          {subscribers.length ? <button type="button" className="btn btn-sm btn-light" onClick={downloadSubscribers}>Download CSV</button> : null}
        </div>
        {subscribers.length ? (
          <details className="admin-promo-subscribers">
            <summary>{subscribers.length} subscriber{subscribers.length === 1 ? "" : "s"} · show list</summary>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Email</th>
                    <th scope="col">Code</th>
                    <th scope="col">Offer</th>
                    <th scope="col">Status</th>
                    <th scope="col">Signed up</th>
                  </tr>
                </thead>
                <tbody>
                  {subscribers.map((subscriber) => (
                    <tr key={subscriber.email}>
                      <td className="wrap-anywhere">{subscriber.email}</td>
                      <td className="mono">{subscriber.code ?? "—"}</td>
                      <td>{subscriber.offer || "—"}</td>
                      <td>
                        <span className={`badge promo-status-${subscriber.status}`}>
                          {promoCodeStatusLabel(subscriber.status)}
                        </span>
                      </td>
                      <td>
                        <span className="cell-sub">{new Date(subscriber.createdAt).toLocaleDateString()}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        ) : (
          <div className="admin-empty">
            <p className="small muted">No sign-ups yet. They appear here once the pop-up is live and visitors subscribe.</p>
          </div>
        )}
      </div>

      <PaymentSettings />

      <div className="admin-subsection">
        <div className="admin-block-head">
          <div>
            <h3 className="h3">Catalog categories</h3>
            <p className="small muted">Control the categories shown in the shop and product editor.</p>
          </div>
          <button type="button" className="btn btn-sm" onClick={() => setCategoryDraft({ name: "", slug: "", description: "", sortOrder: String(categories.length) })}>
            New category
          </button>
        </div>
        {categoryDraft ? (
          <form
            className="category-form"
            onSubmit={async (e) => {
              e.preventDefault();
              setCategorySaving(true);
              setState(null);
              try {
                const res = await fetch("/api/admin/categories", {
                  method: categoryDraft.id ? "PUT" : "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(categoryDraft),
                });
                const json = (await res.json()) as { error?: string };
                if (!res.ok) {
                  setState({ tone: "error", text: json.error ?? "Category could not be saved." });
                  return;
                }
                window.location.reload();
              } catch {
                setState({ tone: "error", text: "Network error. Try again." });
              } finally {
                setCategorySaving(false);
              }
            }}
          >
            <div className="field-grid">
              <div className="field"><label className="label" htmlFor="cat-name">Name</label><input id="cat-name" className="input" required value={categoryDraft.name} onChange={(e) => setCategoryDraft({ ...categoryDraft, name: e.target.value })} /></div>
              <div className="field"><label className="label" htmlFor="cat-order">Order</label><input id="cat-order" className="input" type="number" min="0" value={categoryDraft.sortOrder} onChange={(e) => setCategoryDraft({ ...categoryDraft, sortOrder: e.target.value })} /></div>
            </div>
            <div className="field"><label className="label" htmlFor="cat-description">Description</label><textarea id="cat-description" className="textarea" rows={2} value={categoryDraft.description} onChange={(e) => setCategoryDraft({ ...categoryDraft, description: e.target.value })} /></div>
            <div className="form-actions"><button type="submit" className="btn btn-sm" disabled={categorySaving}>{categorySaving ? "Saving…" : "Save category"}</button><button type="button" className="btn btn-light btn-sm" disabled={categorySaving} onClick={() => setCategoryDraft(null)}>Cancel</button></div>
          </form>
        ) : null}
        <ul className="category-admin-list">
          {categories.map((category) => (
            <li key={category.id} className="category-admin-row">
              <div className="grow"><strong>{category.name}</strong>{category.description ? <span className="small muted">{category.description}</span> : null}</div>
              <button type="button" className="link" onClick={() => setCategoryDraft({ id: category.id, name: category.name, slug: category.slug, description: category.description, sortOrder: String(category.sortOrder) })}>Edit</button>
              <button type="button" className="cart-remove" onClick={async () => { if (!window.confirm(`Delete “${category.name}”? Products will become uncategorised.`)) return; const res = await fetch(`/api/admin/categories?id=${category.id}`, { method: "DELETE" }); if (res.ok) setCategories((prev) => prev.filter((item) => item.id !== category.id)); else setState({ tone: "error", text: "Category could not be deleted." }); }}>Delete</button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="admin-empty">
      <h3 className="h3">{title}</h3>
      <p className="small muted">{body}</p>
    </div>
  );
}
