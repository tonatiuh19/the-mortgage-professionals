import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { computeBillingAccessState } from "./billing-access";
import reducer, {
  confirmStripeSubscription,
  createStripeSubscriptionSetup,
} from "../client/store/slices/billingSlice";
import { formatQuotaModeLabel } from "../client/utils/billing-ui-copy";
import { STRIPE_APPEARANCE } from "../client/utils/stripe-elements";

const api = fs.readFileSync(path.resolve(__dirname, "../api/index.ts"), "utf8");
const initial = () => reducer(undefined, { type: "@@init" });

describe("access copy is honest about enforcement", () => {
  const base = {
    billingUiEnabled: true, billingOverageEnabled: false, subscriptionStatus: "inactive",
    pastDueAt: null, graceEndsAt: null, restrictedAt: null, suspendedAt: null,
    onboardingStartedAt: "2026-11-24T08:00:00.000Z", graceDays: 14, suspendDays: 21,
    pctSms: 0, pctEmail: 0, pctVoice: 0, nowMs: Date.parse("2026-12-17T12:00:00Z"),
  };
  it("warn mode: suspended level never claims read-only", () => {
    const s = computeBillingAccessState({ ...base, billingQuotaMode: "warn" } as any);
    expect(s.level).toBe("subscription_suspended");
    expect(s.blocksCostActions).toBe(false);
    expect(s.detail).not.toMatch(/read-only/i);
    expect(s.detail).toMatch(/enforcement is off/i);
  });
  it("warn mode: owner still gets the app-wide banner for no subscription", () => {
    const s = computeBillingAccessState({ ...base, billingQuotaMode: "warn" } as any);
    expect(s.showWarnBanner).toBe(true);
  });
  it("off/shadow mode: no banner", () => {
    for (const mode of ["off", "shadow"]) {
      const s = computeBillingAccessState({ ...base, billingQuotaMode: mode } as any);
      expect(s.showWarnBanner).toBe(false);
    }
  });
  it("AdminLayout mounts the billing banners", () => {
    const layout = fs.readFileSync(path.resolve(__dirname, "../client/components/layout/AdminLayout.tsx"), "utf8");
    for (const c of ["<BillingAccessBanner", "<BillingTeamNoticeBanner", "<BillingOverdueBar", "<BillingSuspendedWall"]) {
      expect(layout).toContain(c);
    }
  });
  it("enforce mode keeps the read-only wording", () => {
    const s = computeBillingAccessState({ ...base, billingQuotaMode: "enforce" } as any);
    expect(s.blocksCostActions).toBe(true);
    expect(s.detail).toMatch(/read-only/i);
  });
  it("API inline copy matches shared copy", () => {
    expect(api).toContain("No active platform subscription. Enforcement is off");
    expect(api).toContain("Grace period ended. Enforcement is off");
  });
});

describe("billing labels", () => {
  it("quota mode 'warn' is no longer shown as 'Active'", () => {
    expect(formatQuotaModeLabel("warn")).toBe("Warnings only");
    expect(formatQuotaModeLabel("enforce")).toBe("Enforced");
  });
  it("Stripe appearance uses literal colors (iframe can't read CSS vars)", () => {
    expect(JSON.stringify(STRIPE_APPEARANCE)).not.toContain("var(");
  });
});

describe("subscription setup state", () => {
  it("resume_only with nothing open → needs start, no checkout", () => {
    const s = reducer(
      initial(),
      createStripeSubscriptionSetup.fulfilled(
        { alreadyActive: false, needsStart: true },
        "r",
        { resumeOnly: true },
      ),
    );
    expect(s.subscriptionNeedsStart).toBe(true);
    expect(s.subscriptionSetup).toBeNull();
    expect(s.isSubscriptionSetupLoading).toBe(false);
  });
  it("starting checkout clears needs-start", () => {
    let s = reducer(
      initial(),
      createStripeSubscriptionSetup.fulfilled({ alreadyActive: false, needsStart: true }, "r", undefined),
    );
    s = reducer(
      s,
      createStripeSubscriptionSetup.fulfilled(
        { alreadyActive: false, needsStart: false, clientSecret: "pi_x_secret", subscriptionId: "sub_1", stripeStatus: "incomplete" },
        "r2",
        { forceNew: false },
      ),
    );
    expect(s.subscriptionNeedsStart).toBe(false);
    expect(s.subscriptionSetup?.subscriptionId).toBe("sub_1");
  });
  it("pending confirm does not mark the plan active", () => {
    const withConfig = {
      ...initial(),
      config: { stripeSubscriptionActive: false, stripeSubscriptionLinked: true } as any,
    };
    const s = reducer(
      withConfig,
      confirmStripeSubscription.fulfilled(
        { success: true, pending: true, stripe_status: "incomplete" },
        "r",
        { paymentStatus: "processing" },
      ),
    );
    expect(s.subscriptionPending).toBe(true);
    expect(s.config?.stripeSubscriptionActive).toBe(false);
  });
  it("successful confirm activates the plan", () => {
    const withConfig = { ...initial(), config: { stripeSubscriptionActive: false } as any };
    const s = reducer(
      withConfig,
      confirmStripeSubscription.fulfilled(
        { success: true, stripe_status: "active", subscription: null },
        "r",
        { subscriptionId: "sub_1" },
      ),
    );
    expect(s.subscriptionPending).toBe(false);
    expect(s.config?.stripeSubscriptionActive).toBe(true);
  });
});

describe("API guards (source checks)", () => {
  it("webhook metadata fallback requires our app tag", () => {
    const fn = /async function resolveTenantIdFromStripeObject[\s\S]*?\n\}/.exec(api)?.[0] ?? "";
    expect(fn).toContain("metadata.app !== BILLING_APP_ID");
    const ful = /async function fulfillFromMetadata[\s\S]*?\n\}/.exec(api)?.[0] ?? "";
    expect(ful).toContain("metadata.app !== BILLING_APP_ID");
  });
  it("every Stripe object we create is tagged", () => {
    const bare = api.match(/metadata: \{ tenant_id: String\(tenantId\) \}/g) ?? [];
    expect(bare).toHaveLength(0);
  });
  it("declined first checkout invoice is not treated as an unpaid renewal", () => {
    expect(api).toContain('invoice.billing_reason === "subscription_create"');
  });
  it("resume_only never creates a subscription", () => {
    const i = api.indexOf('"/api/billing/stripe/subscription-setup"');
    const block = api.slice(i, api.indexOf("stripe.subscriptions.create(", i));
    expect(block).toContain("if (resumeOnly)");
  });
});
