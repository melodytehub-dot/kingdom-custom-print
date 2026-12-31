"use client";

import { useEffect, useState } from "react";

const calendar = new Intl.DateTimeFormat("en-US", { year: "numeric", timeZone: "America/Chicago" });

export default function CopyrightYear() {
  const [year, setYear] = useState(() => calendar.format(new Date()));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function refresh() {
      clearTimeout(timer);
      const now = new Date();
      const current = calendar.format(now);
      setYear(current);
      // January 1 midnight in Central Standard Time is 06:00 UTC.
      const rollover = Date.UTC(Number(current) + 1, 0, 1, 6);
      timer = setTimeout(refresh, Math.min(86400000, rollover - now.getTime()));
    }
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return <span suppressHydrationWarning>{year}</span>;
}
