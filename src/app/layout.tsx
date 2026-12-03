import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "RecoverIQ 3.1 | Debt Resolution & Collections Control",
    template: "%s | RecoverIQ 3.1",
  },
  description:
    "India-ready debt resolution, RBI-compliant outreach guardrails, and collections control platform.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${jetbrainsMono.variable} dark`}
    >
      <body className="min-h-screen bg-[#070B14] font-sans text-slate-100 antialiased selection:bg-blue-600/30 selection:text-blue-100">
        {children}
      </body>
    </html>
  );
}
