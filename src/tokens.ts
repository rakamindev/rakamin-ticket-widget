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
  // uxFixes drawer surfaces, derived per theme (no fixed hover/paper in the stylesheet)
  accentDark: "#0a3a37",
  hoverBorder: "#b7d8d3",
  paper: "#f7f4ee",
  paperHover: "#efe9df",
  errorInk: "#8a3a27",
  okInk: "#2e6243",
} as const;

export const typography = {
  fontFamily:
    '"Instrument Sans", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  size: {
    xs: 12,
    sm: 13,
    md: 14,
    input: 16, // >= 16 stops iOS zooming on focus
    heading: 18,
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

// Platform constants: WCAG/Apple minimum touch target and the keyboard focus ring.
export const touchTarget = 44;
export const focusRing = { width: 2, offset: 2, halo: 4 } as const;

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
    accentDark: "#115e59",
    hoverBorder: "#99d5cf",
    paper: "#f8fafc",
    paperHover: "#f1f5f9",
    errorInk: "#b42318",
    okInk: "#166534",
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

// Server-hosted drawer (widget-sdk.ts, ledger pass) measurements, used only with uxFixes.
// Every value is copied from the drawer's CSS; see artifacts/T-16/DRAWER-SPEC.md for the source lines.
export const drawer = {
  fontFamily: `'Nunito Sans', 'Nunito-Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`,
  monoFamily: `'JetBrains Mono', ui-monospace, monospace`,
  backdrop: "rgba(0, 0, 0, 0.38)",
  launcherShadow: "0 1px 2px rgba(31, 27, 22, 0.08)",
  sheet: { width: 440, reading: 780, mobileMax: 520, radius: 12, enterMs: 240, backdropMs: 180, easing: "cubic-bezier(.22,1,.36,1)", z: 2147483001 },
  launcher: { edge: 20, padY: 12, padX: 16, radius: 8, size: 13, weight: 600, gap: 8 },
  head: { padY: 14, padX: 16, gap: 9, titleSize: 17, titleWeight: 600, titleSpacing: "-.01em", close: 32, back: 34, hit: 44 },
  body: { pad: 18 },
  label: { size: 12, weight: 500, marginTop: 12, marginBottom: 5 },
  field: { padY: 10, padX: 12, radius: 8, size: 16, minTextarea: 96, outline: 2 },
  primary: { padY: 11, padX: 14, radius: 8, size: 14, weight: 500, marginTop: 16, bodyMarginTop: 20, ctaMargin: "16px 0 4px" },
  secondary: { padY: 10, padX: 14, size: 13, weight: 500, marginTop: 12 },
  link: { size: 13, weight: 500, marginTop: 14, bodyMarginTop: 12 },
  msg: { size: 13, lineHeight: 1.45, marginTop: 12 },
  home: { padTop: 16, padX: 2, padBottom: 6, hiSize: 22, hiWeight: 600, subSize: 13, entryGap: 8, entriesTop: 16, searchPadR: 38, searchPadL: 13, searchPadY: 11 },
  entry: { padding: 12, gap: 11, radius: 12, icon: 34, iconRadius: 8, titleSize: 14, subSize: 12 },
  help: { heroSize: 18, heroWeight: 500, listGap: 8, articleIcon: 30, titleSize: 14, labelSize: 10, ctaTop: 16, ctaPad: 13, bigTitle: 17, bodySize: 14, bodyLine: 1.6, ctaBtnPad: "10px 12px", ctaBtnSize: 13, backSize: 13 },
  ticket: { pad: 20, radius: 12, gap: 8, numSize: 12, sumSize: 14, badgeSize: 12, badgeRadius: 6 },
  // The drawer's `.big` rule uses an invalid `font:` shorthand, so it renders as plain 16px / 400; copied as rendered.
  done: { bigSize: 16, bigWeight: 400 },
  auth: { titleSize: 17, titleWeight: 500, subSize: 13 },
  // needs_info and completed (the user acts) are styled from the theme accent in drawer.ts
  badge: {
    new: ["#f7eedc", "#5e4218"],
    accepted: ["#e7eef7", "#3f6b9e"], scheduled: ["#e7eef7", "#3f6b9e"], executing: ["#e7eef7", "#3f6b9e"],
    closed: ["#e8f2eb", "#2e6243"],
    rejected: ["#fbebe6", "#8a3a27"], converted: ["#fbebe6", "#8a3a27"],
  } as Record<string, [string, string]>,
  stateLabels: {
    new: "Baru", needs_info: "Butuh info kamu", accepted: "Diproses", scheduled: "Dijadwalkan",
    executing: "Dikerjakan", completed: "Menunggu validasi", closed: "Selesai", rejected: "Ditolak", converted: "Dialihkan",
  } as Record<string, string>,
} as const;
