import type { Metadata, Viewport } from "next";
import { Inter, Noto_Sans_Bengali } from "next/font/google";
import { Toaster } from "sonner";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
// SR and dealer pages are Bangla first; without this, phones fall back to whatever Bangla font they have.
const bengali = Noto_Sans_Bengali({ subsets: ["bengali"], variable: "--font-bengali", display: "swap", preload: false });

export const metadata: Metadata = {
  title: "Sylhet SmartSales",
  description: "Planning and intelligence for cosmetics and personal-care sales in Sylhet Division",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#1d4ed8" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${bengali.variable}`}>
      <body className="bg-[#f4f6fb] text-slate-900 antialiased">
        {children}
        <Toaster position="top-center" closeButton />
      </body>
    </html>
  );
}
