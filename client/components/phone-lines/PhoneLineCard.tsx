/**
 * PhoneLineCard — one phone line: hero header (name, number, live hours
 * badge), setup checklist, ring group and the settings form.
 */
import React from "react";
import { Activity, Copy, Phone, Star, Users } from "lucide-react";
import type {
  ListPhoneLinesResponse,
  PhoneLinesSetupStatus,
  PhoneLineWithDetails,
} from "@shared/api";
import { formatUsPhone } from "@shared/phone-lines";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import SectionCard from "./SectionCard";
import SetupChecklist, { buildSetupChecks } from "./SetupChecklist";
import RingGroupEditor from "./RingGroupEditor";
import LineSettingsForm from "./LineSettingsForm";
import HoursBadge, { useHoursState } from "./HoursBadge";

interface PhoneLineCardProps {
  line: PhoneLineWithDetails;
  setup: PhoneLinesSetupStatus | null;
  brokers: ListPhoneLinesResponse["brokers"];
}

const PhoneLineCard: React.FC<PhoneLineCardProps> = ({
  line,
  setup,
  brokers,
}) => {
  const { toast } = useToast();
  const hoursState = useHoursState({
    enabled: line.business_hours_enabled,
    timezone: line.timezone,
    hours: line.business_hours,
    holidays: line.holidays,
  });

  const checks = buildSetupChecks(line, setup);
  const errors = checks.filter((c) => c.level === "error").length;
  const warnings = checks.filter((c) => c.level === "warn").length;
  const online = line.members.filter((m) => m.voice_available).length;

  const copyNumber = async () => {
    try {
      await navigator.clipboard.writeText(line.e164);
      toast({
        title: "Copied",
        description: `${formatUsPhone(line.e164)} copied to clipboard.`,
      });
    } catch {
      // clipboard blocked — nothing to do
    }
  };

  return (
    <div className="space-y-3 animate-in fade-in-0 slide-in-from-bottom-2 duration-300">
      {/* Hero */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-primary to-primary/80 p-5 text-primary-foreground shadow-md">
        <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-accent/20 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-12 -left-6 h-32 w-32 rounded-full bg-white/10 blur-2xl" />
        <div className="relative flex items-start gap-3">
          <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-white/15 backdrop-blur">
            <Phone className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate text-sm font-semibold opacity-90">
                {line.friendly_name}
              </p>
              {line.is_primary && (
                <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-[10px] font-bold text-accent-foreground">
                  <Star className="h-2.5 w-2.5 fill-current" />
                  Main line
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={copyNumber}
              className="group mt-0.5 flex items-center gap-2 text-2xl font-bold tracking-wide tabular-nums"
              title="Copy number"
            >
              {formatUsPhone(line.e164)}
              <Copy className="h-4 w-4 opacity-0 transition-opacity group-hover:opacity-70" />
            </button>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <HoursBadge
                state={hoursState}
                alwaysOpen={!line.business_hours_enabled}
                className="shadow-sm"
              />
              <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-medium">
                <Users className="h-3 w-3" />
                {line.members.length} in ring group
                {online > 0 && (
                  <span className="text-green-300"> · {online} online</span>
                )}
              </span>
            </div>
          </div>
        </div>
      </div>

      <SectionCard
        icon={Activity}
        title="Setup & health"
        defaultOpen={errors > 0}
        summary={
          errors
            ? `${errors} item${errors === 1 ? "" : "s"} to fix before calls reach the CRM`
            : warnings
              ? `Working · ${warnings} optional item${warnings === 1 ? "" : "s"}`
              : "Everything is connected"
        }
        status={
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-[10px] font-semibold",
              errors
                ? "bg-destructive/10 text-destructive"
                : warnings
                  ? "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-400"
                  : "bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-400",
            )}
          >
            {errors
              ? `${errors} issue${errors === 1 ? "" : "s"}`
              : warnings
                ? "Ready"
                : "All good"}
          </span>
        }
      >
        <SetupChecklist line={line} setup={setup} />
      </SectionCard>

      <SectionCard
        icon={Users}
        title="Ring group"
        defaultOpen={line.members.length === 0}
        summary={
          line.members.length
            ? `${line.members
                .map((m) => m.name.split(" ")[0])
                .slice(0, 3)
                .join(", ")}${
                line.members.length > 3 ? ` +${line.members.length - 3}` : ""
              } · ring together`
            : "No one rings yet"
        }
      >
        <RingGroupEditor line={line} brokers={brokers} />
      </SectionCard>

      <LineSettingsForm key={line.id} line={line} />
    </div>
  );
};

export default PhoneLineCard;
