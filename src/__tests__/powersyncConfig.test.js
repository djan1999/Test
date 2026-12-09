import { describe, expect, it } from "vitest";
import { POWERSYNC_URL, isPowerSyncEnabled, resolvePowerSyncUrl } from "../powersync/config.js";

const DEFAULT = "https://6a2edf200ef84ed671a1a45e.powersync.journeyapps.com";

describe("resolvePowerSyncUrl", () => {
  it("uses the default instance when nothing is configured", () => {
    expect(resolvePowerSyncUrl(undefined)).toBe(DEFAULT);
  });

  it("normalises the configured URL", () => {
    expect(resolvePowerSyncUrl(` ${DEFAULT}/ `)).toBe(DEFAULT);
  });

  it("keeps an explicitly empty URL disabled", () => {
    expect(resolvePowerSyncUrl("")).toBe("");
  });

  it("turns PowerSync off for an instance listed as offline", () => {
    const offline = new Set([DEFAULT]);
    expect(resolvePowerSyncUrl(undefined, offline)).toBe("");
    expect(resolvePowerSyncUrl(`${DEFAULT}/`, offline)).toBe("");
    expect(resolvePowerSyncUrl("https://other.powersync.journeyapps.com", offline))
      .toBe("https://other.powersync.journeyapps.com");
  });

  // The outage list must be empty in a normal build: a forgotten entry leaves
  // every device on the fallback with no offline protection.
  it("ships with PowerSync enabled", () => {
    expect(POWERSYNC_URL).not.toBe("");
    expect(isPowerSyncEnabled("workspace-1")).toBe(true);
  });
});
