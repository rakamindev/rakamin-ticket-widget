export const colors = {
  card: "#ffffff",
  ink: "#1f1b16",
  inkSecondary: "#5e554a",
  muted: "#6b6257",
  hairline: "rgba(31, 27, 22, 0.10)",
  line: "#e5dfd4",
  inputBorder: "#8a8378",
  accent: "#0f4c48",
  accentTint: "#e5f1ef",
  buttonInk: "#ffffff",
  danger: "#b42318",
} as const;

export const typography = {
  fontFamily:
    '"Instrument Sans", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  size: {
    sm: 13,
    md: 14,
  },
  weight: {
    regular: 400,
    medium: 500,
    bold: 600,
  },
  lineHeight: {
    tight: 1.25,
    normal: 1.5,
  },
} as const;

export const radius = {
  md: 8,
  lg: 12,
} as const;

export const shadows = {
  sm: "0 1px 2px rgba(31, 27, 22, 0.06)",
} as const;

export type Theme = "classic" | "enterprise";

// Palette A (cool slate + teal). Same shape as the classic tokens above.
const enterprise = {
  colors: {
    card: "#ffffff",
    ink: "#0f172a",
    inkSecondary: "#475569",
    muted: "#5b6b82",
    hairline: "#e5e9f0",
    line: "#e5e9f0",
    inputBorder: "#7c8aa0",
    accent: "#0f766e",
    accentTint: "#e7f5f2",
    buttonInk: "#ffffff",
    danger: "#b42318",
  },
  typography: {
    ...typography,
    // Inter is not bundled or injected: the host loads it, system-ui is the fallback.
    fontFamily: 'Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    weight: { regular: 400, medium: 500, bold: 600 },
  },
  radius: { md: 8, lg: 12 },
  shadows: { sm: "0 4px 12px rgba(16, 24, 40, 0.08)" },
};

const classic = { colors, typography, radius, shadows };

export function themeTokens(theme: Theme = "classic") {
  return (theme === "enterprise" ? enterprise : classic) as typeof classic;
}
