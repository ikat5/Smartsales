import type { Metadata, Viewport } from "next";
import { Geist_Mono, Inter, Noto_Sans_Bengali, Plus_Jakarta_Sans } from "next/font/google";
import { ThemeRoot } from "@/components/ThemeRoot";
import { BOOT_SCRIPT } from "@/lib/theme";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
// SR and dealer pages are Bangla first; without this, phones fall back to whatever Bangla font they have.
const bengali = Noto_Sans_Bengali({ subsets: ["bengali"], variable: "--font-bengali", display: "swap", preload: false });
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], weight: ["700", "800"], variable: "--font-jakarta", display: "swap" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Salesgate", template: "%s · Salesgate" },
  description: "Sales and distribution command for FMCG companies in Sylhet Division",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0C193B" },
    { media: "(prefers-color-scheme: light)", color: "#F6F8FB" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${bengali.variable} ${jakarta.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT }} />
      </head>
      <body className="antialiased">
        <ThemeRoot>{children}</ThemeRoot>
      </body>
    </html>
  );
}
