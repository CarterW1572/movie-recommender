"use client";

import { useState } from "react";

/** 1-5 star rating buttons; hover previews, click sets. */
export function Stars({
  value,
  onChange,
  label,
}: {
  value: number;
  onChange: (rating: number) => void;
  label: string;
}) {
  const [hover, setHover] = useState(0);
  const shown = hover || value;
  return (
    <div className="flex" role="group" aria-label={`Rate ${label}`} onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => onChange(n)}
          onMouseEnter={() => setHover(n)}
          aria-label={`${n} star${n > 1 ? "s" : ""}`}
          aria-pressed={value === n}
          className={`px-0.5 text-lg leading-none ${n <= shown ? "text-amber-500" : "text-zinc-300 dark:text-zinc-700"}`}
        >
          ★
        </button>
      ))}
    </div>
  );
}
