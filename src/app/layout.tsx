import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Xerobee",
  description: "Email and phone validation rules for your signup flows",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
