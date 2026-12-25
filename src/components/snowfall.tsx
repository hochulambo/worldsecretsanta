"use client";

import { useEffect, useState } from "react";

export function Snowfall() {
  const [flakes, setFlakes] = useState<Array<{ left: string; delay: string; duration: string; size: number }>>([]);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const count = window.innerWidth < 640 ? 14 : 24;
    setFlakes(
      Array.from({ length: count }, (_, index) => ({
        left: `${(index * 37) % 100}%`,
        delay: `${(index % 8) * 0.4}s`,
        duration: `${8 + (index % 6)}s`,
        size: 5 + (index % 4),
      })),
    );
  }, []);

  if (flakes.length === 0) return null;
  return (
    <div className="pointer-events-none fixed inset-0 z-30 overflow-hidden" aria-hidden="true">
      {flakes.map((flake, index) => (
        <span
          key={index}
          className="snowflake"
          style={{
            left: flake.left,
            animationDelay: flake.delay,
            animationDuration: flake.duration,
            width: flake.size,
            height: flake.size,
          }}
        />
      ))}
    </div>
  );
}
