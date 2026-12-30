import { useLiveQuery } from "../../hooks/useLiveQuery.js";
import { useEffect, useMemo, useState } from "react";
import { supabase, getWorkspaceId } from "../../lib/supabaseClient.js";
import { fetchArchive } from "../../lib/archiveStore.js";
import { findGuestHistory } from "../../utils/archiveInsights.js";
import { tokens } from "../../styles/tokens.js";
import { pairingName } from "../../constants/pairings.js";

const FONT = tokens.font;

// Cached paint is scoped to the restaurant. Mounted readers revalidate on
// events and wake; typing a name only changes the local history filter.
let archiveCache = { at: 0, ws: null, entries: null, promise: null };
const ARCHIVE_LIMIT = 20;

const cachedEntries = () =>
  (archiveCache.ws && archiveCache.ws === getWorkspaceId() ? archiveCache.entries : null);

async function fetchRecentArchives() {
  // The archive seam merges ENDED SERVICES (entity model) with legacy
  // service_archive snapshots on both storage paths, newest first.
  const { active } = await fetchArchive();
  return active.slice(0, ARCHIVE_LIMIT).map(({ date, label, state }) => ({ date, label, state }));
}

/**
 * Guest memory — shows what a returning guest had on previous visits, keyed
 * by the reservation name being typed. Pure hint, read-only, renders nothing
 * when there is no match.
 */
export default function GuestMemory({ name }) {
  const [entries, setEntries] = useState(cachedEntries);
  const [query, setQuery] = useState("");

  // Debounce the typed name so the scan (and first fetch) waits for a pause.
  useEffect(() => {
    const q = String(name || "").trim();
    if (q.length < 3) { setQuery(""); return undefined; }
    const id = setTimeout(() => setQuery(q), 400);
    return () => clearTimeout(id);
  }, [name]);

  useLiveQuery("guest-history", fetchRecentArchives, list => {
    archiveCache = { ws: getWorkspaceId(), entries: list };
    setEntries(list);
  }, { enabled: !!supabase && !!query, tables: ["service_archive", "services", "service_tables"] });

  const visits = useMemo(
    () => (query && entries ? findGuestHistory(query, entries, { limit: 3 }) : []),
    [query, entries],
  );

  if (visits.length === 0) return null;

  return (
    <div style={{
      marginTop: 6, padding: "8px 10px", background: tokens.tint.parchment,
      border: `1px solid ${tokens.ink[4]}`,
    }}>
      <div style={{ fontFamily: FONT, fontSize: 8, letterSpacing: 2, color: tokens.ink[3], textTransform: "uppercase", marginBottom: 5 }}>
        ↻ Returning guest · {visits.length} previous visit{visits.length === 1 ? "" : "s"}
      </div>
      {visits.map((v, i) => (
        <div key={`${v.label}-${i}`} style={{ fontFamily: FONT, fontSize: 10, color: tokens.ink[2], padding: "2px 0", lineHeight: 1.5 }}>
          <span style={{ fontWeight: 600 }}>{v.label || v.date}</span>
          {" — "}{v.guests} guests
          {v.menuType ? ` · ${v.menuType}` : ""}
          {v.pairings.length > 0 ? ` · ${v.pairings.map(pairingName).join(", ")}` : ""}
          {v.birthday ? " · 🎂" : ""}
          {v.restrictions.length > 0 && (
            <span style={{ color: tokens.red.text }}> · {v.restrictions.join(", ")}</span>
          )}
        </div>
      ))}
    </div>
  );
}
