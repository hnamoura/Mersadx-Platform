import type { Metadata } from "next";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MobileNav } from "@/components/layout/MobileNav";
import { JournalFullView } from "@/components/journal/JournalFullView";

export const metadata: Metadata = {
  title: "Trade Journal & Habit Coach — MersadX",
  description:
    "Auto-captured paper trades and manual journal logs with Monthly P&L Calendar Heatmap, Expectancy analytics, and deterministic Habit Coach.",
};

export default function JournalPage() {
  return (
    <div className="min-h-screen glass-app-bg text-text">
      <MarketingNav activePath="/journal" />
      <JournalFullView />
      <MobileNav />
    </div>
  );
}
