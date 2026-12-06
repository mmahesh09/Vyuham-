import { Inter, Inter_Tight, JetBrains_Mono } from "next/font/google";

// Inter: body text everywhere (site, auth, app).
export const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });
// Inter Tight (OFL): headings, with a true italic for the slanted accent line.
export const displayFont = Inter_Tight({
  variable: "--font-display-face",
  subsets: ["latin"],
  style: ["normal", "italic"],
  display: "swap",
});
// JetBrains Mono: numbers, SQL, column names, IDs and timestamps.
export const jetbrainsMono = JetBrains_Mono({ variable: "--font-jetbrains-mono", subsets: ["latin"], display: "swap" });
