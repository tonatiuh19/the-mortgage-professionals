/**
 * BusinessHoursEditor — controlled editor for a line's open hours: enable
 * switch, timezone, per-weekday windows (≤4/day), presets, holidays and a
 * live "right now" preview computed with evaluateBusinessHours.
 */
import React, { useMemo } from "react";
import {
  CalendarPlus,
  CalendarX2,
  Clock,
  Copy,
  Globe,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  PHONE_LINE_LIMITS,
  WEEKDAY_KEYS,
  evaluateBusinessHours,
  isValidTimeZone,
  type BusinessHoursWeek,
  type PhoneLineHoliday,
  type WeekdayKey,
} from "@shared/phone-lines";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { mergeHolidays, usFederalHolidays } from "@/lib/us-federal-holidays";
import HoursBadge, { useNow } from "./HoursBadge";
import { US_TIME_ZONES, weekdayPreset } from "./line-settings-form";

export interface BusinessHoursValue {
  enabled: boolean;
  timezone: string;
  hours: BusinessHoursWeek;
  holidays: PhoneLineHoliday[];
}

interface BusinessHoursEditorProps {
  value: BusinessHoursValue;
  onChange: (patch: Partial<BusinessHoursValue>) => void;
  /** Formik-shaped errors: { timezone?, business_hours?: {mon?: …}, holidays? } */
  errors?: any;
  disabled?: boolean;
}

const DAY_LABEL: Record<WeekdayKey, string> = {
  mon: "Mon",
  tue: "Tue",
  wed: "Wed",
  thu: "Thu",
  fri: "Fri",
  sat: "Sat",
  sun: "Sun",
};

const PRESETS: Array<{
  label: string;
  apply: () => Partial<BusinessHoursValue>;
}> = [
  {
    label: "Mon–Fri 9–6",
    apply: () => ({ enabled: true, hours: weekdayPreset("09:00", "18:00") }),
  },
  {
    label: "Mon–Fri 8–5",
    apply: () => ({ enabled: true, hours: weekdayPreset("08:00", "17:00") }),
  },
  { label: "24/7", apply: () => ({ enabled: false }) },
];

const fmtHoliday = (date: string) => {
  const d = new Date(`${date}T12:00:00Z`);
  return Number.isNaN(d.getTime())
    ? date
    : d.toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      });
};

const BusinessHoursEditor: React.FC<BusinessHoursEditorProps> = ({
  value,
  onChange,
  errors,
  disabled,
}) => {
  const now = useNow();
  const preview = useMemo(
    () =>
      evaluateBusinessHours(
        {
          enabled: value.enabled,
          timezone: value.timezone,
          hours: value.hours,
          holidays: value.holidays,
        },
        now,
      ),
    [value, now],
  );
  const tzValid = isValidTimeZone(value.timezone);
  const localTime = tzValid
    ? now.toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
        timeZone: value.timezone,
      })
    : "";
  const tzOptions =
    US_TIME_ZONES.some((z) => z.value === value.timezone) || !value.timezone
      ? US_TIME_ZONES
      : [{ value: value.timezone, label: value.timezone }, ...US_TIME_ZONES];

  const thisYear = now.getFullYear();
  const holidayYears =
    now.getMonth() >= 8 ? [thisYear, thisYear + 1] : [thisYear];

  const setDay = (day: WeekdayKey, windows: BusinessHoursWeek[WeekdayKey]) =>
    onChange({ hours: { ...value.hours, [day]: windows } });

  const dayError = (day: WeekdayKey, i?: number): string | undefined => {
    const e = errors?.business_hours?.[day];
    if (i === undefined) return typeof e === "string" ? e : undefined;
    const w = Array.isArray(e) ? e[i] : undefined;
    if (!w) return undefined;
    if (typeof w === "string") return w;
    return w.open || w.close;
  };

  const holidayErr = (i: number) => {
    const e = errors?.holidays;
    return Array.isArray(e) ? e[i]?.date || e[i]?.label : undefined;
  };

  const copyMondayToWeekdays = () => {
    const mon = value.hours.mon.map((w) => ({ ...w }));
    onChange({
      hours: {
        ...value.hours,
        tue: mon.map((w) => ({ ...w })),
        wed: mon.map((w) => ({ ...w })),
        thu: mon.map((w) => ({ ...w })),
        fri: mon.map((w) => ({ ...w })),
      },
    });
  };

  return (
    <div className="space-y-5">
      {/* Enable + live preview */}
      <div className="flex items-start gap-3">
        <Clock className="h-4 w-4 mt-0.5 text-primary flex-shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Use business hours</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {value.enabled
              ? "Outside these hours callers hear the after-hours greeting."
              : "Off — the line is treated as open 24/7."}
          </p>
        </div>
        <Switch
          checked={value.enabled}
          onCheckedChange={(v) => onChange({ enabled: v })}
          disabled={disabled}
          aria-label="Use business hours"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted/40 px-3 py-2 text-xs">
        <span className="text-muted-foreground">
          Right now{localTime && ` (${localTime})`} the line is
        </span>
        <HoursBadge state={preview} alwaysOpen={!value.enabled} />
      </div>

      {/* Presets */}
      <div className="flex flex-wrap items-center gap-1.5">
        <Sparkles className="h-3.5 w-3.5 text-accent" />
        {PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
            disabled={disabled}
            onClick={() => onChange(p.apply())}
            className="rounded-full border px-3 py-1 text-xs font-medium transition-all hover:border-primary/40 hover:bg-primary/5 active:scale-95 disabled:opacity-50"
          >
            {p.label}
          </button>
        ))}
      </div>

      {value.enabled && (
        <div className="space-y-5 animate-in fade-in-0 slide-in-from-top-1">
          {/* Timezone */}
          <div className="space-y-1.5">
            <label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Globe className="h-3.5 w-3.5" />
              Timezone
            </label>
            <Select
              value={value.timezone}
              onValueChange={(tz) => onChange({ timezone: tz })}
              disabled={disabled}
            >
              <SelectTrigger
                className={cn(
                  "h-9 text-sm",
                  errors?.timezone && "border-destructive",
                )}
              >
                <SelectValue placeholder="Pick a timezone" />
              </SelectTrigger>
              <SelectContent>
                {tzOptions.map((z) => (
                  <SelectItem key={z.value} value={z.value}>
                    {z.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors?.timezone && (
              <p className="text-[11px] text-destructive">{errors.timezone}</p>
            )}
          </div>

          {/* Weekly grid */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-muted-foreground">
                Weekly hours
              </p>
              <button
                type="button"
                onClick={copyMondayToWeekdays}
                disabled={disabled}
                className="flex items-center gap-1 text-[11px] font-medium text-primary hover:underline disabled:opacity-50"
              >
                <Copy className="h-3 w-3" />
                Copy Monday to Tue–Fri
              </button>
            </div>
            <ul className="divide-y rounded-lg border">
              {WEEKDAY_KEYS.map((day) => {
                const windows = value.hours[day] || [];
                const open = windows.length > 0;
                const dErr = dayError(day);
                return (
                  <li
                    key={day}
                    className="flex flex-col sm:flex-row sm:items-start gap-2 px-3 py-2.5"
                  >
                    <div className="flex items-center gap-2 sm:w-24 sm:pt-1.5 flex-shrink-0">
                      <Switch
                        checked={open}
                        onCheckedChange={(v) =>
                          setDay(
                            day,
                            v ? [{ open: "09:00", close: "17:00" }] : [],
                          )
                        }
                        disabled={disabled}
                        className="scale-75 origin-left"
                        aria-label={`${DAY_LABEL[day]} open`}
                      />
                      <span
                        className={cn(
                          "text-sm font-medium",
                          !open && "text-muted-foreground",
                        )}
                      >
                        {DAY_LABEL[day]}
                      </span>
                    </div>
                    <div className="flex-1 space-y-1.5 min-w-0">
                      {!open && (
                        <p className="text-xs text-muted-foreground sm:pt-2">
                          Closed
                        </p>
                      )}
                      {windows.map((w, i) => {
                        const err = dayError(day, i);
                        return (
                          <div key={i} className="space-y-0.5">
                            <div className="flex items-center gap-1.5">
                              <Input
                                type="time"
                                value={w.open}
                                onChange={(e) =>
                                  setDay(
                                    day,
                                    windows.map((x, j) =>
                                      j === i
                                        ? { ...x, open: e.target.value }
                                        : x,
                                    ),
                                  )
                                }
                                disabled={disabled}
                                className={cn(
                                  "h-8 text-xs w-[7.5rem]",
                                  err && "border-destructive",
                                )}
                                aria-label={`${DAY_LABEL[day]} opens`}
                              />
                              <span className="text-xs text-muted-foreground">
                                to
                              </span>
                              <Input
                                type="time"
                                value={w.close}
                                onChange={(e) =>
                                  setDay(
                                    day,
                                    windows.map((x, j) =>
                                      j === i
                                        ? { ...x, close: e.target.value }
                                        : x,
                                    ),
                                  )
                                }
                                disabled={disabled}
                                className={cn(
                                  "h-8 text-xs w-[7.5rem]",
                                  err && "border-destructive",
                                )}
                                aria-label={`${DAY_LABEL[day]} closes`}
                              />
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 text-muted-foreground hover:text-destructive"
                                onClick={() =>
                                  setDay(
                                    day,
                                    windows.filter((_, j) => j !== i),
                                  )
                                }
                                disabled={disabled}
                                aria-label="Remove time window"
                              >
                                <X className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                            {err && (
                              <p className="text-[11px] text-destructive">
                                {err}
                              </p>
                            )}
                          </div>
                        );
                      })}
                      {open &&
                        windows.length < PHONE_LINE_LIMITS.windowsPerDayMax && (
                          <button
                            type="button"
                            onClick={() => {
                              const last = windows[windows.length - 1];
                              const start =
                                last?.close && last.close < "22:00"
                                  ? last.close
                                  : "13:00";
                              const [h, m] = start.split(":").map(Number);
                              const end = `${String(Math.min(23, h + 1)).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
                              setDay(day, [
                                ...windows,
                                {
                                  open: start,
                                  close: end > start ? end : "23:59",
                                },
                              ]);
                            }}
                            disabled={disabled}
                            className="flex items-center gap-1 text-[11px] font-medium text-primary hover:underline disabled:opacity-50"
                          >
                            <Plus className="h-3 w-3" />
                            Add hours
                          </button>
                        )}
                      {dErr && (
                        <p className="text-[11px] text-destructive">{dErr}</p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Holidays */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <CalendarX2 className="h-3.5 w-3.5" />
                Holidays ({value.holidays.length})
              </p>
              <div className="flex flex-wrap gap-1.5">
                {holidayYears.map((y) => (
                  <Button
                    key={y}
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 gap-1 text-[11px]"
                    disabled={disabled}
                    onClick={() =>
                      onChange({
                        holidays: mergeHolidays(
                          value.holidays,
                          usFederalHolidays(y),
                        ).slice(0, PHONE_LINE_LIMITS.holidaysMax),
                      })
                    }
                  >
                    <CalendarPlus className="h-3 w-3" />
                    US federal {y}
                  </Button>
                ))}
              </div>
            </div>

            {value.holidays.length === 0 && (
              <p className="rounded-lg border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">
                No holidays yet. On a holiday, callers hear the after-hours
                greeting all day.
              </p>
            )}

            <ul className="space-y-1.5">
              {value.holidays.map((h, i) => {
                const err = holidayErr(i);
                return (
                  <li key={i} className="space-y-0.5 animate-in fade-in-0">
                    <div className="flex items-center gap-1.5">
                      <Input
                        type="date"
                        value={h.date}
                        onChange={(e) =>
                          onChange({
                            holidays: value.holidays.map((x, j) =>
                              j === i ? { ...x, date: e.target.value } : x,
                            ),
                          })
                        }
                        disabled={disabled}
                        className={cn(
                          "h-8 text-xs w-[9.5rem] flex-shrink-0",
                          err && "border-destructive",
                        )}
                        aria-label="Holiday date"
                        title={h.date ? fmtHoliday(h.date) : undefined}
                      />
                      <Input
                        value={h.label || ""}
                        maxLength={80}
                        placeholder="Label (optional)"
                        onChange={(e) =>
                          onChange({
                            holidays: value.holidays.map((x, j) =>
                              j === i ? { ...x, label: e.target.value } : x,
                            ),
                          })
                        }
                        disabled={disabled}
                        className="h-8 text-xs min-w-0"
                        aria-label="Holiday label"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 flex-shrink-0 text-muted-foreground hover:text-destructive"
                        onClick={() =>
                          onChange({
                            holidays: value.holidays.filter((_, j) => j !== i),
                          })
                        }
                        disabled={disabled}
                        aria-label="Remove holiday"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    {err && (
                      <p className="text-[11px] text-destructive">{err}</p>
                    )}
                  </li>
                );
              })}
            </ul>
            {typeof errors?.holidays === "string" && (
              <p className="text-[11px] text-destructive">{errors.holidays}</p>
            )}

            {value.holidays.length < PHONE_LINE_LIMITS.holidaysMax && (
              <button
                type="button"
                onClick={() =>
                  onChange({
                    holidays: [...value.holidays, { date: "", label: "" }],
                  })
                }
                disabled={disabled}
                className="flex items-center gap-1 text-xs font-medium text-primary hover:underline disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Add holiday
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default BusinessHoursEditor;
