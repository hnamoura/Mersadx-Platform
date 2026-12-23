import { NextResponse } from "next/server";
import { getTop125DominanceSnapshot } from "@/lib/server/dominance-cache";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const snapshot = await getTop125DominanceSnapshot();
    if (!snapshot) {
      return NextResponse.json(
        { error: "Top-125 crypto dominance data temporarily unavailable" },
        { status: 502 }
      );
    }
    return NextResponse.json(snapshot, {
      headers: {
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120",
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to load crypto dominance";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
