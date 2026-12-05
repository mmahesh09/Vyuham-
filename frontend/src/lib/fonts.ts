import { Geist, Geist_Mono, Inter } from "next/font/google";

// Inter: the signed-in app's typeface (dense UI, tabular figures). Applied under `.app-shell`.
export const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });
// Mono for code-like text: SQL, column names, IDs, timestamps.
export const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
// Geist (Vercel, OFL): the website's one typeface, a neo-grotesque paired with Geist Mono for labels. Weights 400 and 600.
export const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"], display: "swap" });
