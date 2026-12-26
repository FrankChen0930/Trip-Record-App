import type { Metadata } from "next";
import { Geist, Geist_Mono, Noto_Sans_TC } from "next/font/google";
import "./globals.css";
import "./ui.css";
import "./ui-home.css";
import "./ui-plan-wallet.css";
import { ThemeBackdrop } from "@/components/ThemeBackdrop";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";
import { THEME_INIT_SCRIPT } from "@/features/theme/theme";
import { Providers } from "./providers";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const notoTC = Noto_Sans_TC({
  variable: "--font-noto-tc",
  weight: ["400", "500", "700", "900"],
  subsets: ["latin"],
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  title: "Trip Record App",
  description: "公路旅行數位紀錄資料庫",
  manifest: "/manifest.json",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-Hant" data-app-theme="sky" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} /></head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} ${notoTC.variable} antialiased`}
      >
        <Providers>
          <ThemeBackdrop />
          {children}
          <ThemeSwitcher />
        </Providers>
      </body>
    </html>
  );
}
