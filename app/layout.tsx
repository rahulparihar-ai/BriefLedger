import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "BriefLedger — A scope you can stand behind",
  description:
    "Turn client conversations into reviewable project briefs, with every requirement tied back to its source.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
