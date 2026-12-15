/**
 * RingGroupEditor — who rings when the line is called, and who gets
 * voicemail alerts. Formik + Yup; saves the full list with
 * updatePhoneLineMembers (the slice refetches lines afterwards).
 */
import React, { useMemo } from "react";
import { FieldArray, FormikProvider, getIn, useFormik } from "formik";
import * as Yup from "yup";
import {
  ArrowDown,
  ArrowUp,
  Loader2,
  Mail,
  MessageSquare,
  Monitor,
  Save,
  Smartphone,
  Trash2,
  Undo2,
  UserPlus,
  Users,
} from "lucide-react";
import type {
  ListPhoneLinesResponse,
  PhoneLineMember,
  PhoneLineWithDetails,
} from "@shared/api";
import { formatUsPhone, normalizeUsE164 } from "@shared/phone-lines";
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
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { logger } from "@/lib/logger";
import { useAppDispatch } from "@/store/hooks";
import { updatePhoneLineMembers } from "@/store/slices/phoneLinesSlice";

type BrokerOption = ListPhoneLinesResponse["brokers"][number];

interface MemberRow {
  broker_id: number;
  name: string;
  role: string;
  voice_available: boolean;
  ring_browser: boolean;
  ring_cell: boolean;
  cell_phone: string;
  notify_email: boolean;
  notify_sms: boolean;
  /** Cell used when `cell_phone` is blank (broker's call-forwarding phone). */
  fallback_cell: string | null;
}

interface RingGroupValues {
  members: MemberRow[];
}

const MAX_MEMBERS = 25;

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("") || "?";

const roleLabel = (role: string) =>
  role.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

function toRow(m: PhoneLineMember, brokers: BrokerOption[]): MemberRow {
  const broker = brokers.find((b) => b.id === m.broker_id);
  const fallback =
    normalizeUsE164(broker?.call_forwarding_phone) ||
    (m.cell_phone ? null : m.resolved_cell);
  return {
    broker_id: m.broker_id,
    name: m.name,
    role: m.role,
    voice_available: m.voice_available,
    ring_browser: m.ring_browser,
    ring_cell: m.ring_cell,
    cell_phone: m.cell_phone ? formatUsPhone(m.cell_phone) : "",
    notify_email: m.notify_email,
    notify_sms: m.notify_sms,
    fallback_cell: fallback,
  };
}

function brokerToRow(b: BrokerOption): MemberRow {
  return {
    broker_id: b.id,
    name: b.name,
    role: b.role,
    voice_available: false,
    ring_browser: true,
    ring_cell: false,
    cell_phone: "",
    notify_email: true,
    notify_sms: false,
    fallback_cell: normalizeUsE164(b.call_forwarding_phone),
  };
}

const schema = Yup.object({
  members: Yup.array()
    .max(MAX_MEMBERS, `A line can have at most ${MAX_MEMBERS} members`)
    .of(
      Yup.object({
        cell_phone: Yup.string()
          .test("valid", "Enter a valid US cell number", (v) =>
            !v?.trim() ? true : !!normalizeUsE164(v),
          )
          .test(
            "required",
            "Add a cell number to ring cell or send SMS alerts",
            function (v) {
              const p = this.parent as MemberRow;
              if (!p.ring_cell && !p.notify_sms) return true;
              return !!v?.trim() || !!p.fallback_cell;
            },
          ),
      }),
    ),
});

interface RingGroupEditorProps {
  line: PhoneLineWithDetails;
  brokers: BrokerOption[];
}

const ToggleCell: React.FC<{
  icon: React.ElementType;
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}> = ({ icon: Icon, label, checked, disabled, onChange }) => (
  <label
    className={cn(
      "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer transition-colors",
      checked
        ? "border-primary/30 bg-primary/5 text-foreground"
        : "border-border text-muted-foreground hover:bg-muted/50",
      disabled && "opacity-60 cursor-not-allowed",
    )}
  >
    <span className="flex items-center gap-1.5 min-w-0">
      <Icon
        className={cn("h-3.5 w-3.5 flex-shrink-0", checked && "text-primary")}
      />
      <span className="truncate">{label}</span>
    </span>
    <Switch
      checked={checked}
      onCheckedChange={onChange}
      disabled={disabled}
      className="scale-75 origin-right"
      aria-label={label}
    />
  </label>
);

const RingGroupEditor: React.FC<RingGroupEditorProps> = ({ line, brokers }) => {
  const dispatch = useAppDispatch();
  const { toast } = useToast();

  const initialValues = useMemo<RingGroupValues>(
    () => ({ members: line.members.map((m) => toRow(m, brokers)) }),
    [line.members, brokers],
  );

  const formik = useFormik<RingGroupValues>({
    initialValues,
    enableReinitialize: true,
    validationSchema: schema,
    onSubmit: async (values) => {
      try {
        await dispatch(
          updatePhoneLineMembers({
            id: line.id,
            body: {
              members: values.members.map((m) => ({
                broker_id: m.broker_id,
                ring_browser: m.ring_browser,
                ring_cell: m.ring_cell,
                cell_phone: m.cell_phone.trim()
                  ? normalizeUsE164(m.cell_phone)
                  : null,
                notify_email: m.notify_email,
                notify_sms: m.notify_sms,
              })),
            },
          }),
        ).unwrap();
        toast({
          title: "Ring group saved",
          description: `${values.members.length} ${values.members.length === 1 ? "person" : "people"} on ${line.friendly_name}.`,
        });
      } catch (err) {
        logger.error("[RingGroupEditor] save failed", err);
        toast({
          title: "Couldn't save ring group",
          description:
            typeof err === "string" ? err : "Failed to save ring group",
          variant: "destructive",
        });
      }
    },
  });

  const { values, dirty, isSubmitting, setFieldValue } = formik;
  const available = brokers.filter(
    (b) => !values.members.some((m) => m.broker_id === b.id),
  );
  const nobodyRings =
    values.members.length === 0 ||
    values.members.every((m) => !m.ring_browser && !m.ring_cell);

  return (
    <FormikProvider value={formik}>
      <form onSubmit={formik.handleSubmit} className="space-y-3">
        <FieldArray name="members">
          {(helpers) => (
            <>
              {values.members.length === 0 && (
                <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed py-8 text-center">
                  <Users className="h-8 w-8 text-muted-foreground/60" />
                  <p className="text-sm font-medium">
                    No one is on this line yet
                  </p>
                  <p className="text-xs text-muted-foreground max-w-xs">
                    Add teammates below. Calls ring everyone at once; the first
                    to answer gets the caller.
                  </p>
                </div>
              )}

              <ul className="space-y-2">
                {values.members.map((m, i) => {
                  const cellErr =
                    getIn(formik.touched, `members.${i}.cell_phone`) ||
                    formik.submitCount > 0
                      ? (getIn(formik.errors, `members.${i}.cell_phone`) as
                          | string
                          | undefined)
                      : undefined;
                  const needsCell = m.ring_cell || m.notify_sms;
                  return (
                    <li
                      key={m.broker_id}
                      className="rounded-xl border bg-background p-3 space-y-3 animate-in fade-in-0 slide-in-from-bottom-1"
                    >
                      <div className="flex items-center gap-3">
                        <div className="relative flex-shrink-0">
                          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                            {initials(m.name)}
                          </div>
                          <span
                            className={cn(
                              "absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-background",
                              m.voice_available
                                ? "bg-green-500"
                                : "bg-muted-foreground/30",
                            )}
                            title={
                              m.voice_available
                                ? "Online in the CRM"
                                : "Offline"
                            }
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold truncate">
                            {m.name}
                          </p>
                          <p className="text-[11px] text-muted-foreground truncate">
                            {roleLabel(m.role)}
                            {m.voice_available && (
                              <span className="text-green-600"> · online</span>
                            )}
                          </p>
                        </div>
                        <div className="flex items-center gap-0.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            disabled={i === 0 || isSubmitting}
                            onClick={() => helpers.swap(i, i - 1)}
                            aria-label="Move up"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            disabled={
                              i === values.members.length - 1 || isSubmitting
                            }
                            onClick={() => helpers.swap(i, i + 1)}
                            aria-label="Move down"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                            disabled={isSubmitting}
                            onClick={() => helpers.remove(i)}
                            aria-label={`Remove ${m.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                        <ToggleCell
                          icon={Monitor}
                          label="Ring in CRM"
                          checked={m.ring_browser}
                          disabled={isSubmitting}
                          onChange={(v) =>
                            setFieldValue(`members.${i}.ring_browser`, v)
                          }
                        />
                        <ToggleCell
                          icon={Smartphone}
                          label="Ring cell"
                          checked={m.ring_cell}
                          disabled={isSubmitting}
                          onChange={(v) =>
                            setFieldValue(`members.${i}.ring_cell`, v)
                          }
                        />
                        <ToggleCell
                          icon={Mail}
                          label="Email alerts"
                          checked={m.notify_email}
                          disabled={isSubmitting}
                          onChange={(v) =>
                            setFieldValue(`members.${i}.notify_email`, v)
                          }
                        />
                        <ToggleCell
                          icon={MessageSquare}
                          label="SMS alerts"
                          checked={m.notify_sms}
                          disabled={isSubmitting}
                          onChange={(v) =>
                            setFieldValue(`members.${i}.notify_sms`, v)
                          }
                        />
                      </div>

                      {(needsCell || m.cell_phone) && (
                        <div className="space-y-1 animate-in fade-in-0">
                          <div className="flex items-center gap-2">
                            <Smartphone className="h-3.5 w-3.5 text-muted-foreground flex-shrink-0" />
                            <Input
                              name={`members.${i}.cell_phone`}
                              value={m.cell_phone}
                              onChange={formik.handleChange}
                              onBlur={(e) => {
                                formik.handleBlur(e);
                                const n = normalizeUsE164(e.target.value);
                                if (n)
                                  setFieldValue(
                                    `members.${i}.cell_phone`,
                                    formatUsPhone(n),
                                  );
                              }}
                              inputMode="tel"
                              autoComplete="tel"
                              placeholder={
                                m.fallback_cell
                                  ? `${formatUsPhone(m.fallback_cell)} (profile)`
                                  : "Cell number, e.g. (562) 555-0100"
                              }
                              disabled={isSubmitting}
                              className={cn(
                                "h-8 text-xs",
                                cellErr &&
                                  "border-destructive focus-visible:ring-destructive",
                              )}
                            />
                          </div>
                          {cellErr ? (
                            <p className="text-[11px] text-destructive pl-5">
                              {cellErr}
                            </p>
                          ) : (
                            !m.cell_phone &&
                            m.fallback_cell && (
                              <p className="text-[11px] text-muted-foreground pl-5">
                                Leave blank to use the profile's forwarding
                                number.
                              </p>
                            )
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>

              {/* Add member */}
              {available.length > 0 && values.members.length < MAX_MEMBERS && (
                <Select
                  value=""
                  onValueChange={(v) => {
                    const b = brokers.find((x) => String(x.id) === v);
                    if (b) helpers.push(brokerToRow(b));
                  }}
                  disabled={isSubmitting}
                >
                  <SelectTrigger className="h-9 text-xs border-dashed">
                    <span className="flex items-center gap-1.5 text-muted-foreground">
                      <UserPlus className="h-3.5 w-3.5" />
                      <SelectValue placeholder="Add a teammate to this line…" />
                    </span>
                  </SelectTrigger>
                  <SelectContent>
                    {available.map((b) => (
                      <SelectItem key={b.id} value={String(b.id)}>
                        <span className="flex items-center gap-2">
                          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary/10 text-[9px] font-bold text-primary">
                            {initials(b.name)}
                          </span>
                          {b.name}
                          <span className="text-muted-foreground">
                            · {roleLabel(b.role)}
                          </span>
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </>
          )}
        </FieldArray>

        {nobodyRings && (
          <p className="rounded-lg bg-amber-50 dark:bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-400">
            Nobody will be rung — callers go straight to voicemail.
          </p>
        )}
        {typeof formik.errors.members === "string" && (
          <p className="text-xs text-destructive">{formik.errors.members}</p>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          {dirty && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 gap-1.5 text-xs animate-in fade-in-0"
              onClick={() => formik.resetForm()}
              disabled={isSubmitting}
            >
              <Undo2 className="h-3.5 w-3.5" />
              Discard
            </Button>
          )}
          <Button
            type="submit"
            size="sm"
            className="h-8 gap-1.5 text-xs"
            disabled={!dirty || isSubmitting}
          >
            {isSubmitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            {isSubmitting ? "Saving…" : "Save ring group"}
          </Button>
        </div>
      </form>
    </FormikProvider>
  );
};

export default RingGroupEditor;
