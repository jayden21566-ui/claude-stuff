"use client";

import { useState } from "react";
import { MarketOverview } from "@/components/MarketOverview";
import { OpportunityFeed } from "@/components/OpportunityFeed";
import { Watchlist } from "@/components/Watchlist";
import { PriceChart } from "@/components/PriceChart";
import { ScannerPanel } from "@/components/ScannerPanel";
import { NotificationsPanel } from "@/components/NotificationsPanel";

export default function DashboardPage() {
  const [symbol, setSymbol] = useState("NVDA");

  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <div className="space-y-4 xl:col-span-2">
        <MarketOverview />
        <PriceChart symbol={symbol} />
        <ScannerPanel onSelect={setSymbol} />
      </div>
      <div className="space-y-4">
        <OpportunityFeed onSelect={setSymbol} />
        <Watchlist onSelect={setSymbol} />
        <NotificationsPanel />
      </div>
    </div>
  );
}
