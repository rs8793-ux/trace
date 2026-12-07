import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Trace · 看展学习档案",
  description: "把看过的作品，变成可检索、可复用的学习积累。",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body className="antialiased">{children}</body>
    </html>
  );
}
