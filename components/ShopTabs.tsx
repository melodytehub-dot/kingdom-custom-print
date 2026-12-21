"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";

export type ShopTab = {
  key: string;
  label: string;
  href: string;
  count: number;
  active: boolean;
};

type Edges = { scrollable: boolean; left: boolean; right: boolean };

const EMPTY_EDGES: Edges = { scrollable: false, left: false, right: false };

/**
 * Horizontally sliding category tabs with an animated active pill. The strip
 * scrolls with touch, trackpad or the arrow buttons whenever the tabs no
 * longer fit, and keeps the active tab in view.
 */
export default function ShopTabs({ tabs }: { tabs: ShopTab[] }) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [indicator, setIndicator] = useState({ left: 0, width: 0 });
  const [ready, setReady] = useState(false);
  const [edges, setEdges] = useState<Edges>(EMPTY_EDGES);
  const mountedRef = useRef(false);
  const activeKey = tabs.find((tab) => tab.active)?.key ?? "all";

  const measure = useCallback(() => {
    const list = listRef.current;
    const viewport = viewportRef.current;
    if (!list || !viewport) return;

    const active = list.querySelector<HTMLElement>('[aria-current="page"]');
    if (active) {
      setIndicator({ left: active.offsetLeft, width: active.offsetWidth });
    }

    const max = viewport.scrollWidth - viewport.clientWidth;
    const scrollable = max > 2;
    const left = scrollable && viewport.scrollLeft > 2;
    const right = scrollable && viewport.scrollLeft < max - 2;
    setEdges((previous) =>
      previous.scrollable === scrollable && previous.left === left && previous.right === right
        ? previous
        : { scrollable, left, right }
    );
  }, []);

  useLayoutEffect(() => {
    measure();
  }, [measure, tabs]);

  useEffect(() => {
    const viewport = viewportRef.current;
    const list = listRef.current;
    if (!viewport || !list) return;

    const frame = window.requestAnimationFrame(() => setReady(true));
    const onScroll = () => measure();
    viewport.addEventListener("scroll", onScroll, { passive: true });

    const observer = new ResizeObserver(() => measure());
    observer.observe(viewport);
    observer.observe(list);
    if (document.fonts?.ready) {
      document.fonts.ready.then(() => measure()).catch(() => {});
    }
    window.addEventListener("resize", measure);

    return () => {
      window.cancelAnimationFrame(frame);
      viewport.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", measure);
      observer.disconnect();
    };
  }, [measure]);

  // Bring the active tab into view without ever scrolling the page itself.
  useEffect(() => {
    const viewport = viewportRef.current;
    const list = listRef.current;
    if (!viewport || !list) return;
    const active = list.querySelector<HTMLElement>('[aria-current="page"]');
    if (!active) return;
    const pad = 20;
    const left = active.offsetLeft - pad;
    const right = active.offsetLeft + active.offsetWidth + pad;
    const firstRun = !mountedRef.current;
    mountedRef.current = true;

    if (left < viewport.scrollLeft) {
      viewport.scrollTo({ left: Math.max(0, left), behavior: firstRun ? "auto" : "smooth" });
    } else if (right > viewport.scrollLeft + viewport.clientWidth) {
      viewport.scrollTo({
        left: right - viewport.clientWidth,
        behavior: firstRun ? "auto" : "smooth",
      });
    }
  }, [activeKey]);

  const scrollByPage = (direction: -1 | 1) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const distance = Math.max(180, Math.round(viewport.clientWidth * 0.6));
    viewport.scrollBy({ left: direction * distance, behavior: "smooth" });
  };

  return (
    <nav
      className={`shop-tabs${ready ? " is-ready" : ""}`}
      aria-label="Shop by category"
    >
      <div className="shop-tabs-row">
        {edges.scrollable ? (
          <button
            type="button"
            className="shop-tabs-arrow"
            aria-label="Scroll categories left"
            disabled={!edges.left}
            onClick={() => scrollByPage(-1)}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M10 3.5 5.5 8l4.5 4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        ) : null}

        <div
          className="shop-tabs-frame"
          data-left={edges.left ? "true" : "false"}
          data-right={edges.right ? "true" : "false"}
        >
          <div className="shop-tabs-viewport" ref={viewportRef}>
            <div className="shop-tabs-list" ref={listRef}>
              <span
                className="shop-tab-indicator"
                aria-hidden="true"
                style={{
                  width: `${indicator.width}px`,
                  transform: `translate3d(${indicator.left}px, 0, 0)`,
                }}
              />
              {tabs.map((tab) => (
                <Link
                  key={tab.key}
                  href={tab.href}
                  className={`shop-tab${tab.active ? " is-active" : ""}`}
                  aria-current={tab.active ? "page" : undefined}
                  aria-label={`${tab.label} — ${tab.count} product${tab.count === 1 ? "" : "s"}`}
                  scroll={false}
                >
                  <span className="shop-tab-label">{tab.label}</span>
                  <span className="shop-tab-count" aria-hidden="true">
                    {tab.count}
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </div>

        {edges.scrollable ? (
          <button
            type="button"
            className="shop-tabs-arrow"
            aria-label="Scroll categories right"
            disabled={!edges.right}
            onClick={() => scrollByPage(1)}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M6 3.5 10.5 8 6 12.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        ) : null}
      </div>
    </nav>
  );
}
