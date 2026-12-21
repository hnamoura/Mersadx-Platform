import { describe, it, expect, beforeEach } from "vitest";
import { useAIStore } from "@/lib/stores/ai-store";
import { SELECTABLE_SCHOOLS } from "@/lib/ai/types";

describe("useAIStore multi-select schools", () => {
  beforeEach(() => useAIStore.getState().resetAI());

  it("defaults to all 15 schools (aiSchool = confluence)", () => {
    const s = useAIStore.getState();
    expect(s.selectedSchools).toHaveLength(SELECTABLE_SCHOOLS.length);
    expect(s.aiSchool).toBe("confluence");
  });

  it("toggleSchool from All focuses that single school (1/15)", () => {
    useAIStore.getState().toggleSchool("elliott");
    const s = useAIStore.getState();
    expect(s.selectedSchools).toEqual(["elliott"]);
    expect(s.aiSchool).toBe("elliott");
    expect(s.aiLayerVisibility.waves).toBe(true);
  });

  it("toggleSchool in subset adds/removes and never empties", () => {
    const st = useAIStore.getState();
    st.toggleSchool("elliott");
    st.toggleSchool("harmonic");
    expect(useAIStore.getState().selectedSchools).toEqual(["elliott", "harmonic"]);
    expect(useAIStore.getState().aiSchool).toBe("confluence");
    st.toggleSchool("elliott");
    expect(useAIStore.getState().selectedSchools).toEqual(["harmonic"]);
    expect(useAIStore.getState().aiSchool).toBe("harmonic");
    st.toggleSchool("harmonic");
    expect(useAIStore.getState().selectedSchools).toEqual(["harmonic"]);
  });

  it("selectAllSchools restores all 15", () => {
    useAIStore.getState().toggleSchool("sr");
    useAIStore.getState().selectAllSchools();
    expect(useAIStore.getState().selectedSchools).toHaveLength(15);
    expect(useAIStore.getState().aiSchool).toBe("confluence");
  });

  it("setSelectedSchools normalizes/dedupes; setAISchool stays backward compatible", () => {
    useAIStore.getState().setSelectedSchools(["harmonic", "harmonic", "elliott"]);
    expect(useAIStore.getState().selectedSchools).toEqual(["elliott", "harmonic"]);
    useAIStore.getState().setSelectedSchools([]);
    expect(useAIStore.getState().selectedSchools).toHaveLength(15);
    useAIStore.getState().setAISchool("smc");
    expect(useAIStore.getState().selectedSchools).toEqual(["smc"]);
    useAIStore.getState().setAISchool("confluence");
    expect(useAIStore.getState().selectedSchools).toHaveLength(15);
  });
});
