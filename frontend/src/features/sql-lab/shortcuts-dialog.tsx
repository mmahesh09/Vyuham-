"use client";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Kbd, KbdGroup } from "@/components/ui/kbd";

/** `keys` are pressed together (one chip; "mod" is ⌘ on a Mac, Ctrl elsewhere); `then` is a mouse action after them. */
type Shortcut = { keys: string[]; then?: string; label: string };

export const SHORTCUTS: Shortcut[] = [
  { keys: ["mod", "Enter"], label: "Run the query (or the selected part)" },
  { keys: ["mod", "S"], label: "Save the query" },
  { keys: ["Shift", "Alt", "F"], label: "Format the SQL" },
  { keys: ["mod", "B"], label: "Show or hide the schema panel" },
  { keys: ["mod", "J"], label: "Show or hide the results panel" },
  { keys: ["ctrl", "Space"], label: "Suggest tables and columns" },
  { keys: ["mod", "I"], label: "Open or close the AI assistant" },
  { keys: ["Esc"], label: "Cancel the running query" },
  { keys: ["?"], label: "Show these shortcuts" },
];

/** Editor shortcuts that come with the desktop (VS Code) editor. */
export const EDITOR_SHORTCUTS: Shortcut[] = [
  { keys: ["mod", "F"], label: "Find" },
  { keys: ["mod", "H"], label: "Find and replace" },
  { keys: ["F1"], label: "All editor commands" },
  { keys: ["mod", "D"], label: "Select the next match too" },
  { keys: ["Alt"], then: "Click", label: "Add another cursor" },
  { keys: ["mod", "/"], label: "Comment or uncomment lines" },
];

/** Keyboard shortcuts for SQL Lab (opened with "?" or the keyboard button). */
export function ShortcutsDialog({ open, onOpenChange, desktop = false }: { open: boolean; onOpenChange: (open: boolean) => void; desktop?: boolean }) {
  const shortcuts = desktop ? [...SHORTCUTS.slice(0, -1), ...EDITOR_SHORTCUTS, SHORTCUTS[SHORTCUTS.length - 1]] : SHORTCUTS;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>Everything in SQL Lab works from the keyboard.</DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col divide-y divide-line">
          {shortcuts.map((s) => (
            <li key={s.label} className="flex items-center justify-between gap-4 py-2.5 text-sm">
              <span className="text-muted">{s.label}</span>
              <KbdGroup className="shrink-0">
                <Kbd keys={s.keys} size="md" />
                {s.then && <span className="text-xs text-muted">+ {s.then}</span>}
              </KbdGroup>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
