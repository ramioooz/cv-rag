import type { Metadata } from "next";
import { Manrope, Space_Grotesk, Inter, Lora, Source_Sans_3, Geist_Mono } from "next/font/google";
import "./globals.css";
import { getSiteTypography } from "../lib/typography/server";

const manrope = Manrope({ variable: "--font-manrope", subsets: ["latin"], display: "swap" });
const spaceGrotesk = Space_Grotesk({ variable: "--font-space-grotesk", subsets: ["latin"], display: "swap", preload: false });
const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap", preload: false });
const lora = Lora({ variable: "--font-lora", subsets: ["latin"], display: "swap", preload: false });
const sourceSans = Source_Sans_3({ variable: "--font-source-sans", subsets: ["latin"], display: "swap", preload: false });

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Portfolio Starter",
  description: "A starter portfolio for professional experience, projects, and skills.",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const typography = await getSiteTypography();
  return (
    <html
      lang="en"
      data-typography={typography}
      className={`${manrope.variable} ${spaceGrotesk.variable} ${inter.variable} ${lora.variable} ${sourceSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
