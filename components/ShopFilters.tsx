"use client";

import { useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";

type Option = { value: string; label: string };
type KindGroup = { label: string; options: Option[] };

const SORT_OPTIONS: Option[] = [
  { value: "featured", label: "Featured" },
  { value: "price-asc", label: "Price: low–high" },
  { value: "price-desc", label: "Price: high–low" },
  { value: "name", label: "Name A–Z" },
];

/**
 * Brand, style and sort selectors for the shop toolbar. Each change updates
 * the URL query in place so the active category, search and brand survive.
 */
export default function ShopFilters({
  kind,
  brand,
  sort,
  brandOptions,
  kindGroups,
}: {
  kind: string;
  brand: string;
  sort: string;
  brandOptions: Option[];
  kindGroups: KindGroup[];
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [values, setValues] = useState({ kind, brand, sort });
  const [synced, setSynced] = useState({ kind, brand, sort });

  // Re-sync when the URL changes from elsewhere (back button, Clear filters).
  if (kind !== synced.kind || brand !== synced.brand || sort !== synced.sort) {
    setSynced({ kind, brand, sort });
    setValues({ kind, brand, sort });
  }

  const change = (key: "kind" | "brand" | "sort", value: string) => {
    setValues((previous) => ({ ...previous, [key]: value }));
    const next = new URLSearchParams(params?.toString() ?? "");
    if (value) next.set(key, value);
    else next.delete(key);
    if (next.get("sort") === "featured") next.delete("sort");
    const query = next.toString();
    const href = query ? `/shop?${query}` : "/shop";
    startTransition(() => {
      router.push(href, { scroll: false });
    });
  };

  return (
    <div className="shop-tool-controls" data-pending={pending ? "true" : undefined}>
      <label className="shop-select shop-filter shop-filter-brand" data-set={values.brand ? "true" : undefined}>
        <span className="shop-select-label" aria-hidden="true">
          Brand
        </span>
        <select
          value={values.brand}
          onChange={(event) => change("brand", event.target.value)}
          aria-label="Filter by brand"
        >
          <option value="">All brands</option>
          {brandOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>

      <label className="shop-select shop-filter shop-filter-style" data-set={values.kind ? "true" : undefined}>
        <span className="shop-select-label" aria-hidden="true">
          Style
        </span>
        <select
          value={values.kind}
          onChange={(event) => change("kind", event.target.value)}
          aria-label="Filter by style"
        >
          <option value="">All styles</option>
          {kindGroups.map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>

      <label className="shop-select shop-sort">
        <span className="shop-select-label" aria-hidden="true">
          <span className="shop-label-long">Sort by</span>
          <span className="shop-label-short">Sort</span>
        </span>
        <select
          id="shop-sort"
          value={values.sort}
          onChange={(event) => change("sort", event.target.value)}
          aria-label="Sort products"
        >
          {SORT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
