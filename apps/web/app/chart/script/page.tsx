"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ScriptEditor } from "@/components/scripting/ScriptEditor";
import { useChartStore } from "@/lib/store";

export default function StandaloneScriptStudioPage() {
  const router = useRouter();
  const { addCustomScriptToChart } = useChartStore();

  return (
    <div className="h-dvh w-full glass-app-bg text-text flex flex-col">
      <ScriptEditor
        standalone
        open
        onClose={() => router.push("/chart")}
        onAddToChart={(payload) => {
          addCustomScriptToChart(payload);
          router.push("/chart");
        }}
      />
    </div>
  );
}
