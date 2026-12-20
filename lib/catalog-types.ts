import type { OrderStatus, ProductKind, RosterEntry } from "./types";
import type { Product } from "./types";
import type { PromoPopupSettings } from "./promo-types";

export interface SiteSettings {
  siteLogo: string;
  heroLabel: string;
  heroHeadlineTop: string;
  heroHeadlineBottom: string;
  heroDescription: string;
  heroImage1: string;
  heroImage2: string;
  heroImage3: string;
  homeProductsTitle: string;
  homeProductsDescription: string;
  homeContactTitle: string;
  homeContactDescription: string;
  announcement: string;
  announcementLink: string;
  footerBlurb: string;
  shippingFlat: number;
  freeShippingThreshold: number;
  contactEmail: string;
  contactPhone: string;
  businessAddress: string;
  productionDays: string;
  promoPopup: PromoPopupSettings;
}

export interface DashboardStats {
  orders: number;
  paidOrders: number;
  revenue: number;
  garments: number;
  lowActivity: boolean;
}

export interface AdminOrder {
  reference: string;
  email: string;
  name: string;
  city: string;
  region: string;
  status: OrderStatus;
  total: number;
  itemCount: number;
  garmentCount: number;
  createdAt: string;
}

export interface CustomerRow {
  email: string;
  name: string;
  phone: string;
  orders: number;
  spent: number;
  lastOrderAt: string;
}

export interface AdminOrderItem {
  productName: string;
  productKind: ProductKind;
  saleMode: "customizable" | "ready-made";
  colorName: string;
  colorHex: string;
  quantity: number;
  unitPrice: number;
  sizeBreakdown: { label: string; qty: number }[];
  design: { front: unknown[]; back: unknown[] };
  previewFront: string | null;
  previewBack: string | null;
  designNotes: string;
  roster: RosterEntry[];
}

export interface AdminOrderDetail {
  reference: string;
  email: string;
  name: string;
  phone: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  region: string;
  postal: string;
  country: string;
  notes: string;
  status: OrderStatus;
  subtotal: number;
  shipping: number;
  total: number;
  discountCode: string | null;
  discountAmount: number;
  createdAt: string;
  paidAt: string | null;
  refundProvider: "stripe" | "paypal" | null;
  statusHistory: {
    fromStatus: OrderStatus | null;
    toStatus: OrderStatus;
    actor: "stripe" | "admin" | "system";
    note: string;
    createdAt: string;
  }[];
  items: AdminOrderItem[];
}

export type { Product };
