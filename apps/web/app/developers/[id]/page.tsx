export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import DeveloperClient from "./DeveloperClient";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const label = decodeURIComponent(id || "Analyst").slice(0, 64);
  const title = `${label} — Developer & Analyst Profile`;
  const description = `Explore published MersadScript indicators, verified trade calls, win rate, and R-curve for ${label} on MersadX.`;
  return {
    title,
    description,
    openGraph: { title, description, type: "profile" },
    twitter: { card: "summary", title, description },
  };
}

export default function DeveloperProfilePage() {
  return <DeveloperClient />;
}
