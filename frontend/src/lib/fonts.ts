import { Inter, JetBrains_Mono, Montserrat } from "next/font/google";

// Inter: body text everywhere (marketing site, auth and the app).
export const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });
// Montserrat (OFL): headings, with a true italic for the slanted accent line.
export const displayFont = Montserrat({
  variable: "--font-display-face",
  subsets: ["latin"],
  style: ["normal", "italic"],
  display: "swap",
});
// JetBrains Mono: numbers, SQL, column names, IDs and timestamps.
export const jetbrainsMono = JetBrains_Mono({ variable: "--font-jetbrains-mono", subsets: ["latin"], display: "swap" });
