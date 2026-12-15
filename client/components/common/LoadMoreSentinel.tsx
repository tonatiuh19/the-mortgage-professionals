import React, { useEffect, useRef } from "react";
import { Loader2, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

interface LoadMoreSentinelProps {
  /** More pages exist on the server. */
  hasMore: boolean;
  /** A page request is in flight (prevents duplicate loads). */
  loading: boolean;
  onLoadMore: () => void;
  /** Start loading this many px before the sentinel scrolls into view. */
  rootMargin?: string;
  className?: string;
  label?: string;
}

/**
 * Infinite-scroll trigger for long lists. Auto-loads when it scrolls into
 * view (IntersectionObserver) and always renders a real button as an
 * accessible / no-IO fallback. Renders nothing when there's nothing left.
 */
export function LoadMoreSentinel({
  hasMore,
  loading,
  onLoadMore,
  rootMargin = "200px",
  className,
  label = "Load more",
}: LoadMoreSentinelProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const cbRef = useRef(onLoadMore);
  cbRef.current = onLoadMore;
  const busyRef = useRef(loading);
  busyRef.current = loading;

  useEffect(() => {
    const el = ref.current;
    if (!el || !hasMore || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !busyRef.current) {
          cbRef.current();
        }
      },
      { rootMargin },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, rootMargin]);

  if (!hasMore) return null;
  return (
    <div ref={ref} className={cn("flex justify-center py-3", className)}>
      <button
        type="button"
        onClick={() => !loading && onLoadMore()}
        disabled={loading}
        className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-60"
      >
        {loading ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5" />
        )}
        {loading ? "Loading…" : label}
      </button>
    </div>
  );
}

export default LoadMoreSentinel;
