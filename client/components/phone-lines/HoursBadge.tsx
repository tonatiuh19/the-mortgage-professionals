/**
 * HoursBadge — live "Open now" / "Closed" pill for a business-hours config.
 * Re-evaluates every 30s with the shared evaluateBusinessHours helper, so it
 * matches what the call webhook decides.
 */
import React, { useEffect, useMemo, useState } from "react";
import { CalendarOff, Clock } from "lucide-react";
import {
  evaluateBusinessHours,
  type BusinessHoursState,
  type BusinessHoursWeek,
  type PhoneLineHoliday,
} from "@shared/phone-lines";
import { cn } from "@/lib/utils";

/** Ticks every `ms` so time-based UI stays fresh. */
export function useNow(ms = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), ms);
    return () => window.clearInterval(t);
  }, [ms]);
  return now;
}

export interface HoursConfig {
  enabled: boolean;
  timezone: string;
  hours: BusinessHoursWeek;
  holidays: PhoneLineHoliday[];
}

export function useHoursState(cfg: HoursConfig): BusinessHoursState {
  const now = useNow();
  return useMemo(
    () => evaluateBusinessHours(cfg, now),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cfg.enabled, cfg.timezone, cfg.hours, cfg.holidays, now],
  );
}

/** Closed-state details (strictNullChecks is off, so narrow explicitly). */
const closedInfo = (state: BusinessHoursState) =>
  "reason" in state ? state : null;

export function describeHoursState(state: BusinessHoursState): string {
  const closed = closedInfo(state);
  if (!closed) return "Open now";
  if (closed.reason === "holiday")
    return closed.holiday ? `Closed · ${closed.holiday}` : "Closed · Holiday";
  return "Closed now";
}

interface HoursBadgeProps {
  state: BusinessHoursState;
  /** Business hours disabled → always open; label it "24/7". */
  alwaysOpen?: boolean;
  className?: string;
}

const HoursBadge: React.FC<HoursBadgeProps> = ({
  state,
  alwaysOpen,
  className,
}) => {
  const open = state.open;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-colors",
        open
          ? "bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-400"
          : "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-400",
        className,
      )}
    >
      <span className="relative flex h-2 w-2">
        {open && (
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-500 opacity-60" />
        )}
        <span
          className={cn(
            "relative inline-flex h-2 w-2 rounded-full",
            open ? "bg-green-500" : "bg-amber-500",
          )}
        />
      </span>
      {closedInfo(state)?.reason === "holiday" ? (
        <CalendarOff className="h-3 w-3" />
      ) : (
        <Clock className="h-3 w-3" />
      )}
      {alwaysOpen && open ? "Open 24/7" : describeHoursState(state)}
    </span>
  );
};

export default HoursBadge;
