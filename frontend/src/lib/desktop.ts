/** What the Vyuham desktop app (desktop/src/preload.js) exposes to the page. Undefined in a normal browser. */
type DesktopBridge = { version: string; openExternal: (url: string) => void };

export function desktopBridge(): DesktopBridge | undefined {
  return typeof window === "undefined" ? undefined : (window as Window & { vyuhamDesktop?: DesktopBridge }).vyuhamDesktop;
}
