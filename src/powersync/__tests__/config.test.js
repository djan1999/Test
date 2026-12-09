import { describe, expect, it } from "vitest";
import { resolvePowerSyncUrl } from "../config.js";

const OFFLINE = "https://6a2edf200ef84ed671a1a45e.powersync.journeyapps.com";

describe("resolvePowerSyncUrl", () => {
  it("turns PowerSync off for the offline default instance", () => {
    expect(resolvePowerSyncUrl(undefined)).toBe("");
  });

  it("turns PowerSync off when the env still names the offline instance", () => {
    expect(resolvePowerSyncUrl(OFFLINE)).toBe("");
    expect(resolvePowerSyncUrl(`${OFFLINE}/`)).toBe("");
    expect(resolvePowerSyncUrl(` ${OFFLINE} `)).toBe("");
  });

  it("keeps a different instance enabled", () => {
    expect(resolvePowerSyncUrl("https://new-instance.powersync.journeyapps.com/"))
      .toBe("https://new-instance.powersync.journeyapps.com");
  });

  it("keeps an explicitly empty URL disabled", () => {
    expect(resolvePowerSyncUrl("")).toBe("");
  });
});
