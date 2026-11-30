"use client";

/**
 * Monaco (the editor VS Code is built on) for SQL Lab on desktop: find/replace, multi-cursor, minimap, the F1 command
 * palette, hover info on tables and columns, error squiggles, and one model per tab so each keeps its own undo history.
 * Loaded with next/dynamic from workspace.tsx so only SQL Lab pays for it; phones keep the CodeMirror editor.
 * Same handle and behaviour as sql-editor.tsx, so the workspace doesn't care which one it has.
 */
import "monaco-editor/features/register.all";
import "monaco-editor/languages/definitions/sql/register";

import * as monaco from "monaco-editor/editor/editor.api";
import { useEffect, useImperativeHandle, useRef, type Ref } from "react";
import { format } from "sql-formatter";

import { completionItems, cssColorToHex, hoverFor, paramRanges, wordAt, type Suggestion } from "./monaco-support";
import { FORMAT_OPTIONS, type Table } from "./params";
import type { SqlEditorHandle } from "./sql-editor";

type Props = {
  handleRef: Ref<SqlEditorHandle>;
  /** The active tab: each tab gets its own model (text, undo history, cursor). */
  tabId: string;
  /** Open tabs, so closed tabs' models are thrown away. */
  tabIds: string[];
  value: string;
  onChange: (value: string) => void;
  tables: Table[];
  onRun: () => void;
  onSave: () => void;
  onSelectionChange?: (hasSelection: boolean) => void;
  /** 1-based line to mark as the error, or null. */
  errorLine: number | null;
  /** Where DuckDB's caret pointed on that line, when it said; the marker then starts there. */
  errorColumn?: number | null;
  errorMessage?: string | null;
};

/* ---------- worker ---------- */

if (typeof self !== "undefined") {
  (self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = {
    getWorker: () => new Worker(new URL("./monaco.worker.ts", import.meta.url), { type: "module", name: "monaco-editor" }),
  };
}

/* ---------- theme ---------- */

/** Monaco themes need hex colours, so read the app's CSS variables where the editor sits (light, dark or a dark island). */
function applyTheme(host: HTMLElement) {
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

/* ---------- language features ---------- */

const KIND: Record<Suggestion["kind"], monaco.languages.CompletionItemKind> = {
  table: monaco.languages.CompletionItemKind.Struct,
  column: monaco.languages.CompletionItemKind.Field,
  keyword: monaco.languages.CompletionItemKind.Keyword,
  function: monaco.languages.CompletionItemKind.Function,
};

function registerSchema(tables: Table[]): monaco.IDisposable[] {
  const items = completionItems(tables);
  return [
    monaco.languages.registerCompletionItemProvider("sql", {
      triggerCharacters: ['"'],
      provideCompletionItems(model, position) {
        const w = model.getWordUntilPosition(position);
        // Typing after an opening quote replaces the quote too, so `"Ord` becomes `"Order ID"`.
        const quoted = w.startColumn > 1 && model.getValueInRange(new monaco.Range(position.lineNumber, w.startColumn - 1, position.lineNumber, w.startColumn)) === '"';
        const range = new monaco.Range(position.lineNumber, quoted ? w.startColumn - 1 : w.startColumn, position.lineNumber, w.endColumn);
        return {
          suggestions: items.map((s) => ({
            label: s.label,
            kind: KIND[s.kind],
            detail: s.detail,
            insertText: s.insertText,
            filterText: quoted ? `"${s.label}` : s.label,
            sortText: s.sortText,
            range,
          })),
        };
      },
    }),
    monaco.languages.registerHoverProvider("sql", {
      provideHover(model, position) {
        const hit = wordAt(model.getLineContent(position.lineNumber), position.column);
        const lines = hit && hoverFor(hit.word, tables);
        if (!hit || !lines) return null;
        return { range: new monaco.Range(position.lineNumber, hit.start, position.lineNumber, hit.end), contents: lines.map((value) => ({ value })) };
      },
    }),
  ];
}

const formatProvider = () =>
  monaco.languages.registerDocumentFormattingEditProvider("sql", {
    provideDocumentFormattingEdits(model) {
      try {
        return [{ range: model.getFullModelRange(), text: format(model.getValue(), FORMAT_OPTIONS) }];
      } catch {
        return []; // unparsable: leave the text alone
      }
    },
  });

/* ---------- component ---------- */

export default function MonacoSqlEditor({ handleRef, tabId, tabIds, value, onChange, tables, onRun, onSave, onSelectionChange, errorLine, errorColumn = null, errorMessage }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const models = useRef(new Map<string, monaco.editor.ITextModel>());
  const viewStates = useRef(new Map<string, monaco.editor.ICodeEditorViewState | null>());
  // Text this editor has reported through onChange but the parent may not have rendered yet, per tab. A render that
  // carries one of these is an echo of our own typing (possibly an older one) and must not overwrite the model.
  const sent = useRef(new Map<string, string[]>());
  const decorations = useRef<{ params: monaco.editor.IEditorDecorationsCollection; error: monaco.editor.IEditorDecorationsCollection } | null>(null);
  // Latest callbacks without rebuilding the editor.
  const cb = useRef({ onChange, onRun, onSave, onSelectionChange });
  useEffect(() => {
    cb.current = { onChange, onRun, onSave, onSelectionChange };
  });

  const markParams = () => {
    const ed = editor.current;
    const model = ed?.getModel();
    if (!ed || !model || !decorations.current) return;
    decorations.current.params.set(
      paramRanges(model.getValue()).map((r) => ({ range: new monaco.Range(r.line, r.start, r.line, r.end), options: { inlineClassName: "monaco-param" } })),
    );
  };
  const clearError = () => {
    const model = editor.current?.getModel();
    decorations.current?.error.clear();
    if (model) monaco.editor.setModelMarkers(model, "sql-lab", []);
  };

  useEffect(() => {
    if (!host.current) return;
    applyTheme(host.current);
    const cs = getComputedStyle(host.current);
    const ed = monaco.editor.create(host.current, {
      model: null,
      theme: "vyuham",
      fontFamily: cs.getPropertyValue("--font-mono").trim() || "ui-monospace, SFMono-Regular, Menlo, monospace",
      fontSize: 13,
      lineHeight: 21,
      tabSize: 2,
      minimap: { enabled: true, renderCharacters: false, scale: 2 },
      automaticLayout: true,
      scrollBeyondLastLine: false,
      fixedOverflowWidgets: true,
      padding: { top: 12, bottom: 12 },
      ariaLabel: "SQL query",
      placeholder: "SELECT * FROM your_table LIMIT 100",
      wordBasedSuggestions: "off",
      overviewRulerBorder: false,
      renderLineHighlight: "all",
      scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
      stickyScroll: { enabled: false },
      "semanticHighlighting.enabled": false,
    });
    editor.current = ed;
    decorations.current = { params: ed.createDecorationsCollection(), error: ed.createDecorationsCollection() };

    ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => cb.current.onRun());
    ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => cb.current.onSave());
    const disposables: monaco.IDisposable[] = [
      formatProvider(),
      ed.onDidChangeModelContent(() => {
        const text = ed.getValue();
        const id = [...models.current].find(([, m]) => m === ed.getModel())?.[0];
        if (id) sent.current.set(id, [...(sent.current.get(id) ?? []).slice(-50), text]);
        cb.current.onChange(text);
        markParams();
        clearError(); // the error was for the old text
      }),
      ed.onDidChangeCursorSelection((e) => cb.current.onSelectionChange?.(!e.selection.isEmpty())),
    ];

    // Follow the light/dark switch (next-themes changes <html>'s class).
    const observer = new MutationObserver(() => host.current && applyTheme(host.current));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] });
    // The mono font is a web font: measure again once it has loaded.
    document.fonts?.ready.then(() => monaco.editor.remeasureFonts()).catch(() => {});

    const ownModels = models.current;
    return () => {
      observer.disconnect();
      disposables.forEach((d) => d.dispose());
      ed.dispose();
      ownModels.forEach((m) => m.dispose());
      ownModels.clear();
      editor.current = null;
      decorations.current = null;
    };
  }, []);

  // Table and column suggestions and hovers follow the schema.
  useEffect(() => {
    const ds = registerSchema(tables);
    return () => ds.forEach((d) => d.dispose());
  }, [tables]);

  // Switch to the tab's model (creating it the first time), then take in outside changes such as loading a saved query.
  useEffect(() => {
    const ed = editor.current;
    if (!ed) return;
    let model = models.current.get(tabId);
    if (!model) {
      model = monaco.editor.createModel(value, "sql");
      models.current.set(tabId, model);
    }
    const current = ed.getModel();
    if (current !== model) {
      const prevId = [...models.current].find(([, m]) => m === current)?.[0];
      if (prevId) viewStates.current.set(prevId, ed.saveViewState());
      ed.setModel(model);
      const state = viewStates.current.get(tabId);
      if (state) ed.restoreViewState(state);
      markParams();
    }
    const pending = sent.current.get(tabId) ?? [];
    const echo = pending.lastIndexOf(value);
    if (echo >= 0) {
      sent.current.set(tabId, pending.slice(echo + 1));
      return;
    }
    // Anything else came from outside (a saved query, a history entry, the builder). Replace undoably, so Ctrl+Z
    // brings back what was there.
    sent.current.delete(tabId);
    if (model.getValue() !== value) model.pushEditOperations([], [{ range: model.getFullModelRange(), text: value }], () => null);
  }, [tabId, value]);

  // Drop the models of closed tabs.
  useEffect(() => {
    const open = new Set(tabIds);
    for (const [id, m] of models.current) {
      if (open.has(id) || m === editor.current?.getModel()) continue;
      m.dispose();
      models.current.delete(id);
      viewStates.current.delete(id);
      sent.current.delete(id);
    }
  }, [tabIds]);

  // Mark the failing line: a tinted line plus a squiggle whose hover shows the error.
  useEffect(() => {
    const ed = editor.current;
    const model = ed?.getModel();
    if (!ed || !model) return;
    clearError();
    if (errorLine === null || errorLine < 1 || errorLine > model.getLineCount()) return;
    decorations.current?.error.set([{ range: new monaco.Range(errorLine, 1, errorLine, 1), options: { isWholeLine: true, className: "monaco-error-line" } }]);
    const line = model.getLineContent(errorLine);
    const indent = line.length - line.trimStart().length + 1;
    const first = errorColumn && errorColumn <= line.length ? errorColumn : indent;
    // From the caret to the end of the word it points at; the whole line when DuckDB gave no column.
    const word = errorColumn ? model.getWordAtPosition({ lineNumber: errorLine, column: first }) : null;
    monaco.editor.setModelMarkers(model, "sql-lab", [
      {
        severity: monaco.MarkerSeverity.Error,
        message: errorMessage || "This line has an error.",
        startLineNumber: errorLine,
        startColumn: first,
        endLineNumber: errorLine,
        endColumn: word ? word.endColumn : model.getLineMaxColumn(errorLine),
      },
    ]);
  }, [errorLine, errorColumn, errorMessage, tabId]);

  useImperativeHandle(handleRef, () => ({
    insert(text) {
      const ed = editor.current;
      const sel = ed?.getSelection();
      if (!ed || !sel) return;
      ed.executeEdits("insert", [{ range: sel, text, forceMoveMarkers: true }]);
      ed.pushUndoStop();
      ed.focus();
    },
    format() {
      const ed = editor.current;
      const model = ed?.getModel();
      if (!ed || !model) return;
      const next = format(model.getValue(), FORMAT_OPTIONS); // throws if it can't parse: the workspace says so
      ed.pushUndoStop();
      ed.executeEdits("format", [{ range: model.getFullModelRange(), text: next }]);
      ed.pushUndoStop();
      ed.focus(); // so Ctrl+Z right after the button undoes it
    },
    runnable() {
      const ed = editor.current;
      const model = ed?.getModel();
      const sel = ed?.getSelection();
      if (!model || !sel || sel.isEmpty() || !model.getValueInRange(sel).trim()) return { sql: model?.getValue() ?? value, firstLine: 1, isSelection: false };
      return { sql: model.getValueInRange(sel), firstLine: sel.startLineNumber, isSelection: true };
    },
    focusLine(line) {
      const ed = editor.current;
      const model = ed?.getModel();
      if (!ed || !model || line < 1 || line > model.getLineCount()) return;
      ed.setSelection(new monaco.Range(line, 1, line, model.getLineMaxColumn(line)));
      ed.revealLineInCenter(line);
      ed.focus();
    },
  }));

  return <div ref={host} className="h-full min-h-[120px]" />;
}
