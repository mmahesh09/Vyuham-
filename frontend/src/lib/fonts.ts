import { Geist, Instrument_Sans, JetBrains_Mono } from "next/font/google";

// Geist: body text everywhere (marketing site, auth and the app).
export const textFont = Geist({ variable: "--font-text", subsets: ["latin"], display: "swap" });
// Instrument Sans at 500: headings in the app and on the sign-in pages (the marketing site uses Geist, site.css), with a true italic for the slanted accent line.
export const displayFont = Instrument_Sans({
  variable: "--font-display-face",
  subsets: ["latin"],
  style: ["normal", "italic"],
  display: "swap",
});
// JetBrains Mono: numbers, SQL, column names, IDs and timestamps.
export const jetbrainsMono = JetBrains_Mono({ variable: "--font-jetbrains-mono", subsets: ["latin"], display: "swap" });
