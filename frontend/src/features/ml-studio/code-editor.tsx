"use client";

/**
 * Monaco for one notebook cell: it grows with its text, and completions come from the running Python. Loaded with React.lazy
 * from cell-view.tsx, and only for cells near the screen, so a long notebook doesn't hold a hundred editors.
 */
import "monaco-editor/features/register.all";
import "monaco-editor/languages/definitions/markdown/register";
import "monaco-editor/languages/definitions/python/register";

import * as monaco from "monaco-editor/editor/editor.api";
import { useEffect, useRef } from "react";

import { applyTheme } from "@/features/sql-lab/monaco-setup";

import type { Completion } from "./kernel";

export type EditorProps = {
  /** Text, undo history and cursor per cell, kept while the cell is off screen. The notebook disposes them. */
  models: Map<string, { model: monaco.editor.ITextModel; view: monaco.editor.ICodeEditorViewState | null }>;
  cellId: string;
  language: "python" | "markdown" | "plaintext";
  value: string;
  readOnly: boolean;
  focus: boolean;
  errorLine: number | null;
  label: string;
  onChange: (value: string) => void;
  onFocus: () => void;
  onRun: (then: "stay" | "next" | "insert") => void;
  onEscape: () => void;
  complete: (code: string, position: number) => Promise<Completion[]>;
  datasets: string[];
};

const KIND: Record<string, monaco.languages.CompletionItemKind> = {
  function: monaco.languages.CompletionItemKind.Function,
  class: monaco.languages.CompletionItemKind.Class,
  module: monaco.languages.CompletionItemKind.Module,
  keyword: monaco.languages.CompletionItemKind.Keyword,
  instance: monaco.languages.CompletionItemKind.Variable,
  statement: monaco.languages.CompletionItemKind.Variable,
  property: monaco.languages.CompletionItemKind.Property,
  param: monaco.languages.CompletionItemKind.TypeParameter,
  magic: monaco.languages.CompletionItemKind.Event,
};

// Monaco's providers are per language, not per editor: one provider finds the cell by its model.
const sources = new Map<string, { complete: EditorProps["complete"]; datasets: string[] }>();
let registered = false;
function registerOnce() {
  if (registered) return;
  registered = true;
  monaco.languages.registerCompletionItemProvider("python", {
    triggerCharacters: [".", '"', "'", "["],
    async provideCompletionItems(model, position) {
      const from = sources.get(model.uri.toString());
      if (!from) return { suggestions: [] };
      const before = model.getLineContent(position.lineNumber).slice(0, position.column - 1);
      const dataset = /vyuham\.load\(\s*(["'])([^"']*)$/.exec(before);
      if (dataset) {
        const range = new monaco.Range(position.lineNumber, position.column - dataset[2].length, position.lineNumber, position.column);
        return { suggestions: from.datasets.map((d) => ({ label: d, kind: monaco.languages.CompletionItemKind.File, detail: "Dataset", insertText: d, range })) };
      }
      // Python counts whole characters; JavaScript counts an emoji as two.
      const code = model.getValue();
      const points = (n: number) => Array.from(code.slice(0, n)).length;
      const units = (n: number) => Array.from(code).slice(0, n).join("").length;
      const items = await from.complete(code, points(model.getOffsetAt(position)));
      return {
        suggestions: items.map((c, i) => ({
          label: c.text,
          kind: KIND[c.type] ?? monaco.languages.CompletionItemKind.Text,
          detail: c.signature || c.type,
          insertText: c.text,
          sortText: String(i).padStart(4, "0"),
          range: monaco.Range.fromPositions(model.getPositionAt(units(c.start)), model.getPositionAt(units(c.end))),
        })),
      };
    },
  });
}

export default function CodeEditor(props: EditorProps) {
  const { models, cellId, language, value, readOnly, focus, errorLine, label, datasets } = props;
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const mark = useRef<monaco.editor.IEditorDecorationsCollection | null>(null);
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });

  useEffect(() => {
    if (!host.current) return;
    registerOnce();
    applyTheme(host.current);
    let kept = models.get(cellId);
    if (!kept) models.set(cellId, (kept = { model: monaco.editor.createModel(latest.current.value, language), view: null }));
    const { model } = kept;
    if (model.getLanguageId() !== language) monaco.editor.setModelLanguage(model, language);

    const ed = monaco.editor.create(host.current, {
      model,
      theme: "vyuham",
      readOnly,
      fontFamily: getComputedStyle(host.current).getPropertyValue("--font-mono").trim() || "ui-monospace, SFMono-Regular, Menlo, monospace",
      fontSize: 13,
      lineHeight: 21,
      tabSize: 4,
      minimap: { enabled: false },
      lineNumbers: language === "python" ? "on" : "off",
      lineNumbersMinChars: 3,
      lineDecorationsWidth: 8,
      folding: false,
      glyphMargin: false,
      automaticLayout: true,
      scrollBeyondLastLine: false,
      fixedOverflowWidgets: true,
      wordWrap: language === "python" ? "off" : "on",
      padding: { top: 10, bottom: 10 },
      ariaLabel: label,
      wordBasedSuggestions: "currentDocument",
      overviewRulerLanes: 0,
      overviewRulerBorder: false,
      hideCursorInOverviewRuler: true,
      renderLineHighlight: "none",
      // The page scrolls, not the cell.
      scrollbar: { vertical: "hidden", alwaysConsumeMouseWheel: false, horizontalScrollbarSize: 8, useShadows: false },
      stickyScroll: { enabled: false },
      guides: { indentation: false },
      // Tab moves on from an empty line only by shortcut (Ctrl+M); Escape leaves the cell, so the keyboard is never stuck.
    });
    editor.current = ed;
    mark.current = ed.createDecorationsCollection();
    if (kept.view) ed.restoreViewState(kept.view);

    const fit = () => host.current && (host.current.style.height = `${ed.getContentHeight()}px`);
    fit();
    const action = (id: string, keys: number[], run: () => void, precondition?: string) => ed.addAction({ id: `cell.${id}`, label: id, keybindings: keys, precondition, run });
    const { CtrlCmd, Shift, Alt } = monaco.KeyMod;
    const { Enter, Escape } = monaco.KeyCode;
    const subscriptions = [
      ed.onDidContentSizeChange(fit),
      ed.onDidChangeModelContent(() => latest.current.onChange(model.getValue())),
      ed.onDidFocusEditorWidget(() => latest.current.onFocus()),
      // Actions, not addCommand: a command's keys reach the last editor made, whichever cell has the cursor.
      action("Run cell", [CtrlCmd | Enter], () => latest.current.onRun("stay")),
      action("Run cell and go to the next", [Shift | Enter], () => latest.current.onRun("next")),
      action("Run cell and add one below", [Alt | Enter], () => latest.current.onRun("insert")),
      action("Leave the cell", [Escape], () => latest.current.onEscape(), "!suggestWidgetVisible && !findWidgetVisible && !parameterHintsVisible && !renameInputVisible && !editorHasMultipleSelections"),
    ];
    const observer = new MutationObserver(() => host.current && applyTheme(host.current));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] });
    document.fonts?.ready.then(() => monaco.editor.remeasureFonts()).catch(() => {});

    const uri = model.uri.toString();
    return () => {
      observer.disconnect();
      const k = models.get(cellId);
      if (k) k.view = ed.saveViewState();
      subscriptions.forEach((d) => d.dispose());
      sources.delete(uri);
      ed.dispose();
      editor.current = null;
    };
    // A new language or cell builds a new editor; everything else updates below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cellId, language, models]);

  useEffect(() => {
    const model = editor.current?.getModel();
    if (model && language === "python") sources.set(model.uri.toString(), { complete: (c, p) => latest.current.complete(c, p), datasets });
  }, [datasets, language, cellId]);

  useEffect(() => editor.current?.updateOptions({ readOnly, ariaLabel: label }), [readOnly, label]);
  useEffect(() => {
    if (focus) editor.current?.focus();
  }, [focus, cellId, language]);

  // Changes from outside (a restored version): undoable, so Ctrl+Z brings the text back.
  useEffect(() => {
    const model = editor.current?.getModel();
    if (model && model.getValue() !== value) model.pushEditOperations([], [{ range: model.getFullModelRange(), text: value }], () => null);
  }, [value]);

  useEffect(() => {
    const lines = editor.current?.getModel()?.getLineCount() ?? 0;
    mark.current?.set(errorLine && errorLine <= lines ? [{ range: new monaco.Range(errorLine, 1, errorLine, 1), options: { isWholeLine: true, className: "monaco-error-line" } }] : []);
  }, [errorLine]);

  return <div ref={host} className="min-h-[41px] w-full" />;
}
