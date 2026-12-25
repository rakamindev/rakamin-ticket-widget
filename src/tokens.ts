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
