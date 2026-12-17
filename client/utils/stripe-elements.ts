/**
 * Shared Stripe Payment Element appearance — matches the app's light theme.
 * Stripe renders inside its own iframe, so CSS variables (hsl(var(--x))) cannot
 * resolve there: keep literal colors mirrored from client/global.css.
 */
export const STRIPE_APPEARANCE = {
  theme: "stripe" as const,
  variables: {
    colorPrimary: "#0A2F52",
    colorBackground: "#FFFFFF",
    colorText: "#1E2A40",
    colorDanger: "#C52020",
    fontFamily: "'DM Sans', system-ui, sans-serif",
    borderRadius: "12px",
    spacingUnit: "4px",
  },
  rules: {
    ".Input": { border: "1px solid #E9F1F6", boxShadow: "none" },
    ".Tab": { border: "1px solid #E9F1F6" },
    ".Tab--selected": { borderColor: "#0A2F52" },
  },
};

/** Card-only checkout — no Link, wallets, redirect methods, or mandate copy in the form. */
export const STRIPE_PAYMENT_ELEMENT_OPTIONS = {
  layout: "accordion" as const,
  terms: {
    card: "never" as const,
  },
  wallets: {
    link: "never" as const,
    applePay: "never" as const,
    googlePay: "never" as const,
  },
  paymentMethodOrder: ["card"],
};

export function stripeElementsLoaderOptions(clientSecret: string) {
  return {
    clientSecret,
    appearance: STRIPE_APPEARANCE,
  };
}
