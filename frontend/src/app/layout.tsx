import type { Metadata, Viewport } from "next";
import { Geist_Mono, Inter, Noto_Sans_Bengali, Plus_Jakarta_Sans } from "next/font/google";
import { Toaster } from "sonner";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
// SR and dealer pages are Bangla first; without this, phones fall back to whatever Bangla font they have.
const bengali = Noto_Sans_Bengali({ subsets: ["bengali"], variable: "--font-bengali", display: "swap", preload: false });
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], weight: ["700", "800"], variable: "--font-jakarta", display: "swap" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" });

export const metadata: Metadata = {
  title: "Sylhet SmartSales",
  description: "Planning and intelligence for cosmetics and personal-care sales in Sylhet Division",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#1d4ed8" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${bengali.variable} ${jakarta.variable} ${mono.variable}`}>
      <body className="antialiased">
        {children}
        <Toaster position="top-center" closeButton />
      </body>
    </html>
  );
}
