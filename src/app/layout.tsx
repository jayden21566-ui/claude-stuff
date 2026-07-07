import type { Metadata } from "next";
import "./globals.css";
import { Nav } from "@/components/Nav";
import { StatusBar } from "@/components/StatusBar";
import { LiveProvider } from "@/components/LiveContext";

export const metadata: Metadata = {
  title: "AI Day Trader — Paper Trading",
  description:
    "AI-powered real-time market scanner and paper-trading assistant. Simulated trading only — never live.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen">
        <LiveProvider>
          <div className="flex min-h-screen">
            <Nav />
            <div className="flex min-w-0 flex-1 flex-col">
              <StatusBar />
              <main className="min-w-0 flex-1 p-4 lg:p-6">{children}</main>
            </div>
          </div>
        </LiveProvider>
      </body>
    </html>
  );
}
