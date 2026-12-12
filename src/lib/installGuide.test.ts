import { describe, expect, it } from "vitest";
import {
  OFFLINE_GUIDE_STEPS,
  installFallback,
  installPlatform,
  isInstalledApp,
} from "./installGuide";

describe("install guide", () => {
  it("detects platform", () => {
    expect(installPlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)")).toBe("ios");
    expect(installPlatform("Mozilla/5.0 (Linux; Android 14)")).toBe("android");
    expect(installPlatform("Mozilla/5.0 (Windows NT 10.0)")).toBe("other");
  });

  it("fallback instructions match platform", () => {
    expect(installFallback("ios")).toContain("Add to Home Screen");
    expect(installFallback("android")).toContain("Install app");
    expect(installFallback("other")).toContain("Install app");
  });

  it("installed detection", () => {
    expect(isInstalledApp(true, false)).toBe(true);
    expect(isInstalledApp(false, true)).toBe(true);
    expect(isInstalledApp(false, false)).toBe(false);
  });

  it("guide is short and complete: install, download, practise, sync", () => {
    expect(OFFLINE_GUIDE_STEPS).toHaveLength(4);
    expect(OFFLINE_GUIDE_STEPS[0]).toContain("Install");
    expect(OFFLINE_GUIDE_STEPS[1]).toContain("Download");
    expect(OFFLINE_GUIDE_STEPS[2]).toContain("offline");
    expect(OFFLINE_GUIDE_STEPS[3]).toContain("sync");
  });
});
