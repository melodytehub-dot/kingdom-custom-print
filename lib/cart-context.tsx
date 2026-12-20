"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { CartItem, SizeLine } from "./types";
import { round2 } from "./pricing";

const CART_KEY = "kcp.cart.v1";
const PROMO_KEY = "kcp.promo.v1";
export class CartStorageError extends Error {
  constructor() { super("Cart storage is unavailable."); this.name = "CartStorageError"; }
}

interface CartContextValue {
  items: CartItem[];
  /** False until localStorage has been read, so SSR markup can match. */
  hydrated: boolean;
  count: number;
  subtotal: number;
  /** Discount code saved for this cart, or empty when none is applied. */
  promoCode: string;
  setPromoCode: (code: string) => void;
  addItem: (item: Omit<CartItem, "id" | "createdAt">) => CartItem;
  replaceItem: (id: string, item: Omit<CartItem, "id" | "createdAt">) => boolean;
  removeItem: (id: string) => void;
  updateLine: (itemId: string, label: string, qty: number) => void;
  clear: () => void;
}

const CartContext = createContext<CartContextValue | null>(null);

function readStoredCart(): CartItem[] {
  try {
    const raw = window.localStorage.getItem(CART_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (i): i is CartItem =>
        typeof i === "object" &&
        i !== null &&
        typeof (i as CartItem).id === "string" &&
        Array.isArray((i as CartItem).lines)
    );
  } catch {
    return [];
  }
}

function makeId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `i-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

/* ---------------------------------------------------------------------------
 * Module-level store.
 *
 * localStorage is an external system, so the cart is modelled as one and read
 * through useSyncExternalStore. That keeps the server HTML and the first client
 * render identical (both empty) and drops the stored cart in without an extra
 * setState pass inside an effect.
 * ------------------------------------------------------------------------- */

const EMPTY: CartItem[] = [];

let snapshot: CartItem[] | null = null;
let promoSnapshot: string | null = null;
let hydrated = false;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

/** Drop the memo so the next read re-parses storage (used after writes). */
function invalidate() {
  snapshot = null;
  promoSnapshot = null;
}

function getSnapshot(): CartItem[] {
  if (!hydrated) return EMPTY;
  return (snapshot ??= readStoredCart());
}

/** Server render and the first client render both see an empty cart. */
function getServerSnapshot(): CartItem[] {
  return EMPTY;
}

function readStoredPromo(): string {
  try {
    return window.localStorage.getItem(PROMO_KEY) ?? "";
  } catch {
    return "";
  }
}

function getPromoSnapshot(): string {
  if (!hydrated) return "";
  return (promoSnapshot ??= readStoredPromo());
}

function getServerPromoSnapshot(): string {
  return "";
}

function subscribe(listener: () => void): () => void {
  if (!hydrated) {
    hydrated = true;
    // Re-render subscribers now that the stored cart is readable.
    queueMicrotask(emit);
  }
  listeners.add(listener);

  const onStorage = (e: StorageEvent) => {
    if (e.key && e.key !== CART_KEY && e.key !== PROMO_KEY) return;
    invalidate();
    emit();
  };
  window.addEventListener("storage", onStorage);

  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function persist(items: CartItem[]): boolean {
  try {
    window.localStorage.setItem(CART_KEY, JSON.stringify(items));
    return true;
  } catch {
    // Keep the current cart unchanged if storage is full or blocked.
    return false;
  }
}

function commit(next: CartItem[]) {
  const saved = persist(next);
  if (!saved) throw new CartStorageError();
  snapshot = next;
  emit();
}

export function CartProvider({ children }: { children: ReactNode }) {
  const items = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const promoCode = useSyncExternalStore(subscribe, getPromoSnapshot, getServerPromoSnapshot);

  const setPromoCode = useCallback((value: string) => {
    const clean = value.trim().toUpperCase().slice(0, 24);
    try {
      if (clean) window.localStorage.setItem(PROMO_KEY, clean);
      else window.localStorage.removeItem(PROMO_KEY);
    } catch {
      // Storage may be blocked; keep the code for this page view.
    }
    promoSnapshot = clean;
    emit();
  }, []);

  const addItem = useCallback((item: Omit<CartItem, "id" | "createdAt">) => {
    const entry: CartItem = { ...item, id: makeId(), createdAt: Date.now() };
    commit([...getSnapshot(), entry]);
    return entry;
  }, []);

  const removeItem = useCallback((id: string) => {
    commit(getSnapshot().filter((i) => i.id !== id));
  }, []);

  const replaceItem = useCallback((id: string, item: Omit<CartItem, "id" | "createdAt">) => {
    const current = getSnapshot();
    if (!current.some((entry) => entry.id === id)) return false;
    commit(current.map((entry) => entry.id === id ? { ...item, id, createdAt: entry.createdAt } : entry));
    return true;
  }, []);

  const updateLine = useCallback((itemId: string, label: string, qty: number) => {
    commit(
      getSnapshot()
        .map((item) => {
          if (item.id !== itemId) return item;
          const clamped = Math.max(0, Math.min(999, Math.floor(qty)));
          const lines: SizeLine[] = item.lines
            .map((l) => (l.label === label ? { ...l, qty: clamped } : l))
            .filter((l) => l.qty > 0);
          const quantity = lines.reduce((n, l) => n + l.qty, 0);
          // Size surcharges are per unit and change with the size run, so the
          // total has to be rebuilt from the lines rather than rescaled.
          const surchargeTotal = round2(
            lines.reduce((n, l) => n + (item.surcharges?.[l.label] ?? 0) * l.qty, 0)
          );
          return {
            ...item,
            lines,
            quantity,
            total: round2(item.unitPrice * quantity + surchargeTotal),
          };
        })
        .filter((item) => item.lines.length > 0)
    );
  }, []);

  const clear = useCallback(() => commit([]), []);

  const count = items.reduce((n, i) => n + i.quantity, 0);
  const subtotal = round2(items.reduce((n, i) => n + i.total, 0));

  const value = useMemo<CartContextValue>(() => {
    return { items, hydrated, count, subtotal, promoCode, setPromoCode, addItem, replaceItem, removeItem, updateLine, clear };
  }, [items, count, subtotal, promoCode, setPromoCode, addItem, replaceItem, removeItem, updateLine, clear]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used inside CartProvider");
  return ctx;
}
