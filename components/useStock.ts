"use client";

import { useEffect, useState } from "react";

type Option = { color: string; size: string; available: number; counted: boolean };
type Result = { id: number; options?: Option[]; error?: boolean };

export function useStock(id: number, color: string) {
  const [result, setResult] = useState<Result>();
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/products/${id}/availability`, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("Availability unavailable");
        const { options } = await response.json() as { options: Option[] };
        if (!controller.signal.aborted) setResult({ id, options });
      })
      .catch(() => { if (!controller.signal.aborted) setResult({ id, error: true }); });
    return () => controller.abort();
  }, [id]);

  const current = result?.id === id ? result : undefined;
  const availability = current?.options;
  const option = (size: string) => availability?.find(o => o.color === color && o.size === size);
  const availableFor = (size: string) => option(size)?.available ?? 0;
  function stockText(size: string, qty: number) {
    const row = option(size);
    if (current?.error) return "Stock unavailable";
    if (!row) return "";
    if (!row.counted) return "Stock unconfirmed";
    if (!row.available) return "Sold out";
    return qty > row.available ? `Only ${row.available} available` : `${row.available} in stock`;
  }
  return { availability, availabilityError: current?.error, availableFor, stockText };
}
