/**
 * MainLinePanel — "Main line" tab of the phone sheet. Loads phone lines via
 * the phoneLines slice and renders the selected line's PhoneLineCard, with
 * skeleton / error / empty states.
 */
import React, { useEffect, useMemo, useState } from "react";
import { AlertCircle, PhoneOff, RefreshCw } from "lucide-react";
import { formatUsPhone } from "@shared/phone-lines";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchPhoneLines } from "@/store/slices/phoneLinesSlice";
import PhoneLineCard from "./PhoneLineCard";

export const PhoneLineSkeleton: React.FC = () => (
  <div className="space-y-3" aria-busy="true" aria-label="Loading phone line">
    <Skeleton className="h-36 w-full rounded-2xl" />
    {[0, 1, 2, 3, 4].map((i) => (
      <div key={i} className="flex items-center gap-3 rounded-xl border p-4">
        <Skeleton className="h-8 w-8 rounded-lg" />
        <div className="flex-1 space-y-1.5">
          <Skeleton className="h-3.5 w-32" />
          <Skeleton className="h-3 w-48" />
        </div>
      </div>
    ))}
  </div>
);

interface MainLinePanelProps {
  /** Fetch when this becomes true (tab visible / sheet open). */
  active: boolean;
}

const MainLinePanel: React.FC<MainLinePanelProps> = ({ active }) => {
  const dispatch = useAppDispatch();
  const { lines, brokers, setup, loading, error } = useAppSelector(
    (s) => s.phoneLines,
  );
  const [selectedId, setSelectedId] = useState<number | null>(null);

  useEffect(() => {
    if (active) dispatch(fetchPhoneLines());
  }, [active, dispatch]);

  const sorted = useMemo(
    () =>
      [...lines].sort(
        (a, b) => Number(b.is_primary) - Number(a.is_primary) || a.id - b.id,
      ),
    [lines],
  );
  const selected = sorted.find((l) => l.id === selectedId) ?? sorted[0];

  if (loading && !lines.length) return <PhoneLineSkeleton />;

  if (error && !lines.length) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-6 py-12 text-center animate-in fade-in-0">
        <AlertCircle className="h-8 w-8 text-destructive" />
        <div>
          <p className="text-sm font-semibold">Couldn't load phone lines</p>
          <p className="mt-1 text-xs text-muted-foreground">{error}</p>
        </div>
        <Button
          size="sm"
          variant="outline"
          className="gap-1.5"
          onClick={() => dispatch(fetchPhoneLines())}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Try again
        </Button>
      </div>
    );
  }

  if (!selected) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-12 text-center animate-in fade-in-0">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
          <PhoneOff className="h-6 w-6 text-primary" />
        </div>
        <div>
          <p className="text-sm font-semibold">No phone line set up yet</p>
          <p className="mt-1 max-w-xs text-xs text-muted-foreground">
            The main office line is created by the phone-lines database
            migration. Once it's applied, refresh to configure it here.
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          className="gap-1.5"
          onClick={() => dispatch(fetchPhoneLines())}
          disabled={loading}
        >
          <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
          Refresh
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        {sorted.length > 1 ? (
          <div className="flex flex-1 gap-1.5 overflow-x-auto pb-0.5">
            {sorted.map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => setSelectedId(l.id)}
                className={cn(
                  "flex-shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-all",
                  l.id === selected.id
                    ? "border-primary bg-primary text-primary-foreground shadow-sm"
                    : "hover:border-primary/40 hover:bg-primary/5",
                )}
              >
                {l.friendly_name} · {formatUsPhone(l.e164)}
              </button>
            ))}
          </div>
        ) : (
          <div className="flex-1" />
        )}
        <Button
          variant="ghost"
          size="sm"
          className="h-8 gap-1.5 text-xs flex-shrink-0"
          onClick={() => dispatch(fetchPhoneLines())}
          disabled={loading}
        >
          <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
          Refresh
        </Button>
      </div>

      <PhoneLineCard
        key={selected.id}
        line={selected}
        setup={setup}
        brokers={brokers}
      />
    </div>
  );
};

export default MainLinePanel;
