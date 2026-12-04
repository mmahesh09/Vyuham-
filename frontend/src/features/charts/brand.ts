/**
 * Chart colours and the ECharts "brand" themes, with no imports, so the browser charts
 * (echarts-setup.ts, canvas + Outfit) and the PDF renderer (src/app/internal/pdf, SVG on the server)
 * draw from the same source.
 *
 * Chart options are built with the dark palette (BRAND). In light mode, EChart swaps each BRAND
 * colour for its LIGHT counterpart (lightColors) and draws with the "brand-light" theme.
 */

/** dark / light: the marketing site and PDFs. app-light / app-dark: the signed-in app's neutral palette. */
export type ChartMode = "dark" | "light" | "app-light" | "app-dark";

export const BRAND = {
  primary: "#4c7df0",
  accent: "#f0646d",
  highlight: "#7ea6ff",
  line: "#23262b",
  text: "#f2f3f5",
  muted: "#a3a8b2",
  faint: "#7d838e",
};

/** The light theme's chart palette (globals.css :root.light), readable on white. */
export const BRAND_LIGHT: typeof BRAND = {
  primary: "#3459d1",
  accent: "#c8323c",
  highlight: "#2848b5",
  line: "#e6e8ec",
  text: "#16181d",
  muted: "#565b65",
  faint: "#6b707a",
};

/**
 * Same order as --chart-1..5 in globals.css, then three muted extras so a chart split by colour
 * (up to 8 series) never repeats a colour.
 */
export const SERIES_COLORS = [BRAND.highlight, BRAND.primary, BRAND.accent, "#8b97a8", "#2bb3a3", "#e0a43a", "#a08ae6", "#7cc25a"];
const SERIES_COLORS_LIGHT = [BRAND_LIGHT.highlight, BRAND_LIGHT.primary, BRAND_LIGHT.accent, "#6b7a8f", "#0f8f84", "#a8730f", "#7c5cc4", "#4f8a2f"];

/** Dark hex (lowercase) -> light hex, for recolouring options built with BRAND. */
const TO_LIGHT: Record<string, string> = Object.fromEntries([
  ...(Object.keys(BRAND) as (keyof typeof BRAND)[]).map((k) => [BRAND[k], BRAND_LIGHT[k]]),
  ...SERIES_COLORS.map((c, i) => [c, SERIES_COLORS_LIGHT[i]]),
]);
const RGB_TO_LIGHT: Record<string, string> = {
  ...Object.fromEntries(Object.entries(TO_LIGHT).map(([dark, light]) => [hexToRgb(dark), hexToRgb(light)])),
  // Translucent white (gauge tracks, hairlines) would vanish on white: use the light theme's ink.
  "255,255,255": "22,24,29",
};

function hexToRgb(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
}

/** Swap brand colours (hex or rgba(...)) inside any string. */
function lightString(v: string): string {
  const hex = TO_LIGHT[v.toLowerCase()];
  if (hex) return hex;
  return v.replace(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/g, (m, r, g, b) => {
    const light = RGB_TO_LIGHT[`${r},${g},${b}`];
    return light ? `${m.slice(0, m.indexOf("(") + 1)}${light}` : m;
  });
}

/**
 * The app's palettes. Single-series charts are built with BRAND.primary (bars) or BRAND.highlight
 * (lines): both become the app's one series colour (blue in light, orange in dark). Multi-series charts take the theme's categorical array.
 * BRAND.accent (a highlighted point, a goal line) becomes a second hue that marks without alarming.
 */
const APP_LIGHT = {
  brand: { primary: "#3459d1", accent: "#c98a1a", highlight: "#3459d1", line: "#e6e8ec", text: "#16181d", muted: "#565b65", faint: "#6b707a" } as typeof BRAND,
  series: ["#3459d1", "#0f8f84", "#c98a1a", "#6b7a8f", "#c84b6e", "#7c5cc4", "#5a9e3a", "#b2672b"],
  ink: "22,24,29",
  grid: "rgba(22,24,29,0.07)",
  tooltip: { backgroundColor: "#ffffff", borderColor: "#e6e8ec", textStyle: { color: "#16181d", fontSize: 12 } },
};
const APP_DARK = {
  brand: { primary: "#ff9a3d", accent: "#2bb3a3", highlight: "#ff9a3d", line: "#2a2522", text: "#f4f1ee", muted: "#aaa29b", faint: "#918981" } as typeof BRAND,
  series: ["#ff9a3d", "#2bb3a3", "#e8c33a", "#8b97a8", "#e6729a", "#a08ae6", "#7cc25a", "#5b8def"],
  ink: "255,255,255",
  grid: "rgba(255,255,255,0.07)",
  tooltip: { backgroundColor: "#1f1b18", borderColor: "#3a3430", textStyle: { color: "#f4f1ee", fontSize: 12 } },
};
const APP = { "app-light": APP_LIGHT, "app-dark": APP_DARK } as const;

function appTables(pal: typeof APP_LIGHT) {
  const hex: Record<string, string> = Object.fromEntries([
    ...SERIES_COLORS.map((c, i) => [c, pal.series[i]]),
    ...(Object.keys(BRAND) as (keyof typeof BRAND)[]).map((k) => [BRAND[k], pal.brand[k]]),
  ]);
  const rgb: Record<string, string> = {
    ...Object.fromEntries(Object.entries(hex).map(([d, l]) => [hexToRgb(d), hexToRgb(l)])),
    "255,255,255": pal.ink,
  };
  return { hex, rgb };
}
const APP_TABLES = { "app-light": appTables(APP_LIGHT), "app-dark": appTables(APP_DARK) };

function recolorString(v: string, t: { hex: Record<string, string>; rgb: Record<string, string> }): string {
  const hex = t.hex[v.toLowerCase()];
  if (hex) return hex;
  return v.replace(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/g, (m, r, g, b) => {
    const to = t.rgb[`${r},${g},${b}`];
    return to ? m.replace(`${r},${g},${b}`, to).replace(/\s/g, "") : m;
  });
}

function recolorDeep<T>(value: T, t: { hex: Record<string, string>; rgb: Record<string, string> }): T {
  if (typeof value === "string") return recolorString(value, t) as T;
  if (Array.isArray(value)) return value.map((v) => recolorDeep(v, t)) as T;
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, recolorDeep(v, t)])) as T;
  }
  return value;
}

/** An option built with BRAND, recoloured for the mode it will be drawn in. */
export function recolor<T>(option: T, mode: ChartMode): T {
  if (mode === "dark") return option;
  if (mode === "light") return lightColors(option);
  return recolorDeep(option, APP_TABLES[mode]);
}

/** A deep copy of an ECharts option with every brand colour swapped for its light counterpart. */
export function lightColors<T>(value: T): T {
  if (typeof value === "string") return lightString(value) as T;
  if (Array.isArray(value)) return value.map(lightColors) as T;
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, lightColors(v)])) as T;
  }
  return value; // functions (formatters), gradients built by echarts, numbers
}

export function brandTheme(fontFamily: string, mode: ChartMode = "dark") {
  if (mode === "app-light" || mode === "app-dark") {
    const pal = APP[mode];
    const axis = {
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: pal.brand.faint, fontSize: 11 },
      splitLine: { lineStyle: { color: pal.grid } },
    };
    return {
      color: pal.series,
      backgroundColor: "transparent",
      textStyle: { fontFamily, color: pal.brand.muted },
      categoryAxis: axis,
      valueAxis: axis,
      tooltip: pal.tooltip,
      legend: { textStyle: { color: pal.brand.muted }, icon: "roundRect", itemWidth: 10, itemHeight: 10 },
    };
  }
  const p = mode === "light" ? BRAND_LIGHT : BRAND;
  const axis = {
    axisLine: { show: false },
    axisTick: { show: false },
    axisLabel: { color: p.faint, fontSize: 11 },
    // A hairline grid: --highlight at 8% on dark, warm grey on light.
    splitLine: { lineStyle: { color: mode === "light" ? "rgba(22,24,29,0.07)" : "rgba(255,255,255,0.07)" } },
  };
  return {
    color: mode === "light" ? SERIES_COLORS_LIGHT : SERIES_COLORS,
    backgroundColor: "transparent",
    textStyle: { fontFamily, color: p.muted },
    categoryAxis: axis,
    valueAxis: axis,
    tooltip:
      mode === "light"
        ? { backgroundColor: "rgba(255, 255, 255, 0.98)", borderColor: "#e6e8ec", textStyle: { color: p.text, fontSize: 12 } }
        : { backgroundColor: "rgba(26, 28, 32, 0.98)", borderColor: "#33363d", textStyle: { color: p.text, fontSize: 12 } },
    legend: { textStyle: { color: p.muted } },
  };
}
