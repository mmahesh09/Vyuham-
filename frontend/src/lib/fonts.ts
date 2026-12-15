import { Bricolage_Grotesque, Inter, JetBrains_Mono, League_Spartan, Montserrat } from "next/font/google";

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
// Marketing site only (attached on the .site wrapper): Bricolage Grotesque for headings, League Spartan for text.
export const siteHeading = Bricolage_Grotesque({
  variable: "--font-site-heading",
  subsets: ["latin"],
  axes: ["opsz", "wdth"],
  display: "swap",
});
export const siteBody = League_Spartan({ variable: "--font-site-body", subsets: ["latin"], display: "swap" });
