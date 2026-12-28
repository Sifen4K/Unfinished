import { useEffect, useState, type RefObject } from "react";

export function computeColumnCount(width: number): number {
  if (width >= 1060) return 4;
  if (width >= 780) return 3;
  if (width >= 520) return 2;
  return 1;
}

function getFallbackWidth(): number {
  if (typeof window === "undefined") return 1200;
  return Math.min(window.innerWidth - 44, 1236);
}

export function useColumnCount(containerRef: RefObject<HTMLElement | null>): number {
  const [colCount, setColCount] = useState<number>(() =>
    computeColumnCount(getFallbackWidth())
  );

  useEffect(() => {
    const node = containerRef.current;
    if (!node) return;

    const updateFromWidth = (width: number) => {
      if (width <= 0) return;
      const next = computeColumnCount(width);
      setColCount((prev) => (prev === next ? prev : next));
    };

    updateFromWidth(node.clientWidth || getFallbackWidth());

    if (typeof ResizeObserver === "undefined") {
      const onResize = () => updateFromWidth(node.clientWidth || getFallbackWidth());
      window.addEventListener("resize", onResize);
      return () => window.removeEventListener("resize", onResize);
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      updateFromWidth(entry.contentRect.width);
    });

    observer.observe(node);
    return () => observer.disconnect();
  }, [containerRef]);

  return colCount;
}
