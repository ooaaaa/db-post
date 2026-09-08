import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "DBX - 数据源管理工具",
  description: "统一数据源管理工具",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body className="h-screen overflow-hidden antialiased">
        {children}
      </body>
    </html>
  );
}
