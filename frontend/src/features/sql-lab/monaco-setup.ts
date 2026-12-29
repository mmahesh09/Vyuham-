/** What every Monaco editor in the app shares: its worker and the "vyuham" theme. Used by SQL Lab and notebooks. */
import * as monaco from "monaco-editor/editor/editor.api";

import { cssColorToHex } from "./monaco-support";

/* ---------- worker ---------- */

if (typeof self !== "undefined") {
  (self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = {
    getWorker: () => new Worker(new URL("./monaco.worker.ts", import.meta.url), { type: "module", name: "monaco-editor" }),
  };
}

/* ---------- theme ---------- */

/** Monaco themes need hex colours, so read the app's CSS variables where the editor sits (light, dark or a dark island). */
export function applyTheme(host: HTMLElement) {
  const cs = getComputedStyle(host);
  const v = (name: string, fallback: string) => cssColorToHex(cs.getPropertyValue(name), fallback);
  const light = cs.colorScheme.includes("light") && !cs.colorScheme.includes("dark");
  const c = {
    text: v("--text", light ? "#1e150f" : "#fbf6f1"),
    muted: v("--muted", light ? "#5b4b3f" : "#d1c2b4"),
    faint: v("--faint", light ? "#6f5f53" : "#a8978a"),
    line: v("--line", light ? "#e7dbcf" : "#2a1e16"),
    surface2: v("--surface-2", light ? "#f5eee7" : "#1c1510"),
    bg: v("--bg", light ? "#faf6f1" : "#070504"),
    accent: v("--accent", light ? "#c2303c" : "#f2545b"),
    highlight: v("--highlight", light ? "#b14e0c" : "#ffb37a"),
  };
  // Same token colours as the CodeMirror editor; darker variants on the light theme so they stay readable.
  const string = light ? "#1f7a4d" : "#9fe3c0";
  const number = light ? "#a35200" : "#f5b97a";
  const fn = light ? "#2f5fb3" : "#8fb8ff";
  const hex = (h: string) => h.slice(1);
  monaco.editor.defineTheme("vyuham", {
    base: light ? "vs" : "vs-dark",
    inherit: true,
    rules: [
      { token: "", foreground: hex(c.text) },
      { token: "keyword", foreground: hex(c.highlight), fontStyle: "bold" },
      { token: "operator", foreground: hex(c.highlight), fontStyle: "bold" },
      { token: "string", foreground: hex(string) },
      { token: "number", foreground: hex(number) },
      { token: "comment", foreground: hex(c.faint), fontStyle: "italic" },
      { token: "predefined", foreground: hex(fn) },
      { token: "identifier", foreground: hex(c.text) },
      { token: "identifier.quote", foreground: hex(c.text) },
      { token: "delimiter", foreground: hex(c.muted) },
    ],
    colors: {
      "editor.background": "#00000000",
      "editor.foreground": c.text,
      "editorLineNumber.foreground": c.faint,
      "editorLineNumber.activeForeground": c.text,
      "editorCursor.foreground": c.highlight,
      "editor.selectionBackground": `${c.highlight}47`,
      "editor.inactiveSelectionBackground": `${c.highlight}26`,
      "editor.selectionHighlightBackground": `${c.highlight}1f`,
      "editor.findMatchBackground": `${c.highlight}59`,
      "editor.findMatchHighlightBackground": `${c.highlight}2e`,
      "editor.lineHighlightBackground": `${c.line}73`,
      "editor.lineHighlightBorder": "#00000000",
      "editorBracketMatch.background": `${c.highlight}38`,
      "editorBracketMatch.border": "#00000000",
      "editorGutter.background": "#00000000",
      "minimap.background": "#00000000",
      "editorOverviewRuler.background": "#00000000",
      "editorOverviewRuler.border": "#00000000",
      "scrollbar.shadow": "#00000000",
      "editorWidget.background": c.surface2,
      "editorWidget.border": c.line,
      "editorWidget.foreground": c.text,
      "editorSuggestWidget.background": c.surface2,
      "editorSuggestWidget.border": c.line,
      "editorSuggestWidget.foreground": c.text,
      "editorSuggestWidget.selectedBackground": c.line,
      "editorSuggestWidget.highlightForeground": c.highlight,
      "editorHoverWidget.background": c.surface2,
      "editorHoverWidget.border": c.line,
      "editorError.foreground": c.accent,
      "quickInput.background": c.surface2,
      "quickInputList.focusBackground": c.line,
      "list.highlightForeground": c.highlight,
      "input.background": c.bg,
      "input.border": c.line,
      "focusBorder": `${c.highlight}80`,
      "scrollbarSlider.background": `${c.faint}33`,
      "scrollbarSlider.hoverBackground": `${c.faint}55`,
    },
  });
  monaco.editor.setTheme("vyuham");
}
