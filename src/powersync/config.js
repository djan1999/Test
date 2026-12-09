// PowerSync gating — LIGHTWEIGHT module (no heavy imports).
//
// This file is safe to import statically anywhere: it pulls in none of the
// PowerSync SDK / wa-sqlite WASM, so importing it costs nothing up front. The
// actual SDK lives in ./system.js and is only ever reached through a dynamic
// import() gated by isPowerSyncEnabled() below, so the heavy WASM loads lazily.
//
// PowerSync is the app-wide default: it runs for EVERY explicitly authorized
// workspace — the separate Demo account and every restaurant alike.

// PowerSync instance URL. Defaults to the instance baked in here so it works
// without any Vercel env config; VITE_POWERSYNC_URL overrides it (e.g. to point
// at a different instance, or set to "" to fully disable). This is NOT a secret
// — Vite inlines VITE_ vars into the client bundle anyway, and auth is via the
// Supabase JWT. The deployed Sync Streams hard-scope each client to ONLY its own
// workspace(s) via workspace_members, so no cross-tenant data can reach a device.
const DEFAULT_POWERSYNC_URL = "https://6a2edf200ef84ed671a1a45e.powersync.journeyapps.com";

// OUTAGE SWITCH. An instance listed here is known to be offline, so a build
// that still points at it (the baked default OR a VITE_POWERSYNC_URL nobody
// has changed yet) runs on the direct-Supabase realtime fallback instead of a
// sync stream that can never connect. Without this a tablet that synced before
// boots on its last local copy and never sees another device's change.
//
// Empty in normal operation. History: 09.12.2026 the default instance was
// deprovisioned (PowerSync's free plan removes an instance with no deploys and
// no client connections for 7 days) and was listed here until it was
// redeployed the same evening. To use the switch again, add the dead URL,
// merge, and remove it once the instance answers.
const OFFLINE_POWERSYNC_URLS = new Set([]);

const normalizeUrl = (url) => String(url ?? "").trim().replace(/\/+$/, "");

// Exported for tests: the URL the app should actually connect to ("" = off).
export function resolvePowerSyncUrl(configured, offline = OFFLINE_POWERSYNC_URLS) {
  const url = normalizeUrl(configured ?? DEFAULT_POWERSYNC_URL);
  return offline.has(url) ? "" : url;
}

export const POWERSYNC_URL = resolvePowerSyncUrl(import.meta.env.VITE_POWERSYNC_URL);

// Enabled app-wide: on for every workspace whenever a URL is configured and a
// workspace is active (Demo and restaurants alike). Per-workspace data isolation
// is enforced server-side by explicit workspace membership, not here.
export function isPowerSyncEnabled(workspaceId) {
  return Boolean(POWERSYNC_URL) && Boolean(workspaceId);
}
