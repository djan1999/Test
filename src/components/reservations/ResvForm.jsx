import { useState, useRef, useEffect, useContext } from "react";
import { ModalDismissContext } from "../ui/ModalDismissContext.js";
import { RESTRICTIONS, RESTRICTION_GROUPS } from "../../constants/dietary.js";
import { tokens } from "../../styles/tokens.js";
import { baseInput, fieldLabel as mixinFieldLabel, circleButton } from "../../styles/mixins.js";
import { useIsMobile, BP } from "../../hooks/useIsMobile.js";
import { reservationTableIds } from "../../utils/tableHelpers.js";
import { pickFlowKeys } from "../../utils/terraceFlow.js";
import GuestMemory from "./GuestMemory.jsx";
import { groupRestrictionsByGuest, nextGuestId } from "../../utils/restrictionGroups.js";

const FONT = tokens.font;
const MOBILE_SAFE_INPUT_SIZE = tokens.mobileInputSize;
const baseInp = { ...baseInput };
const fieldLabel = { ...mixinFieldLabel };
const circBtnSm = { ...circleButton };

const parseSittingTimes = (envKey, fallback) => {
  const raw = String(import.meta.env[envKey] || fallback)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return raw.length > 0 ? raw : fallback.split(",").map(s => s.trim());
};

const DINNER_TIMES = parseSittingTimes("VITE_DEFAULT_SITTING_TIMES", "18:00,18:30,19:00,19:15");
const LUNCH_TIMES  = parseSittingTimes("VITE_DEFAULT_LUNCH_TIMES",   "12:00,12:30,13:00");
// Legacy alias — keeps any external references to SITTING_TIMES intact
const SITTING_TIMES = DINNER_TIMES;
export default function ResvForm({
  initial,
  tables,
  reservations,
  excludeId,
  onSave,
  onCancel,
  onResolveConflict,
  onSwapReservations,
  hotelGuestsEnabled = false,
  roomOptions = [],
  // Guest menu layouts this booking can be served from ({ id, name }), and
  // which one is live. The picker only appears when there is a choice.
  menuLayouts = [],
  liveLayoutId = null,
  // (date, session, draft) → the dining layout that service runs in with this
  // booking in it, and how the booking sits there (utils/floorMaps
  // describeServiceLayout). Absent → no floor preview.
  floorLayoutFor = null,
}) {
  const isMobile = useIsMobile(560);
  const showHotelGuests = hotelGuestsEnabled || initial?.data?.guestType === "hotel";
  const safeRoomOptions = Array.isArray(roomOptions) ? roomOptions : [];
  const availableTableIds = (tables || []).map((table) => Number(table.id)).sort((a, b) => a - b);
  const tableLabel = (tableId) => (tables || []).find((table) => Number(table.id) === Number(tableId))?.displayLabel
    || `T${String(tableId).padStart(2, "0")}`;
  const [tableIds, setTableIds] = useState(
    initial?.data?.tableGroup?.length > 1 ? initial.data.tableGroup.map(Number)
      : initial?.table_id ? [Number(initial.table_id)]
      : []
  );
  // Tap = MOVE (replace) by default; Combine mode turns tapping into add/remove
  // so a multi-table booking can be built deliberately. Editing a booking that
  // is already combined starts in Combine mode so its group can be managed.
  const [combineMode, setCombineMode] = useState((initial?.data?.tableGroup?.length || 0) > 1);
  const [conflictPrompt, setConflictPrompt] = useState(null); // { tid, conflictResv }
  const [conflictResolveMode, setConflictResolveMode] = useState(false); // showing table picker for displaced resv
  const [name, setName] = useState(initial?.data?.resName || "");
  const [time, setTime] = useState(initial?.data?.resTime || "");
  const [serviceSession, setServiceSession] = useState(initial?.data?.service_session || "dinner");
  const [menuType, setMenuType] = useState(initial?.data?.menuType || "");
  const [menuProfileId, setMenuProfileId] = useState(initial?.data?.menuProfileId || "");
  const safeLayouts = Array.isArray(menuLayouts) ? menuLayouts.filter(l => l && l.id) : [];
  const liveLayout = safeLayouts.find(l => l.id === liveLayoutId) || null;
  // Live first (stored as ""), then every other layout by its own id.
  const layoutChoices = [
    ...(liveLayout ? [{ id: "", name: liveLayout.name, live: true }] : []),
    ...safeLayouts.filter(l => l.id !== liveLayoutId).map(l => ({ id: l.id, name: l.name, live: false })),
  ];
  const staleLayout = !!menuProfileId && safeLayouts.length > 0 && !safeLayouts.some(l => l.id === menuProfileId);
  const selectedLayoutId = menuProfileId === liveLayoutId || staleLayout ? "" : menuProfileId;
  const [lang, setLang] = useState(initial?.data?.lang || "en");
  const [guests, setGuests] = useState(initial?.data?.guests || 2);
  const [guestType, setGuestType] = useState(initial?.data?.guestType || "");
  const [rooms, setRooms] = useState(
    Array.isArray(initial?.data?.rooms) && initial.data.rooms.length
      ? initial.data.rooms.filter(Boolean)
      : (initial?.data?.room ? [initial.data.room] : [])
  );
  const [birthday, setBirthday] = useState(!!initial?.data?.birthday);
  const [cakeNote, setCakeNote] = useState(initial?.data?.cakeNote || "");
  // Restrictions belong to PEOPLE — but you often take the booking before you
  // know WHICH person. So the default is UNATTRIBUTED (activeGuest null): each
  // restriction stands alone and counts as its own cover, exactly as it always
  // did. Naming a guest is the deliberate act of saying "these belong to one
  // person", and only then do they print as one combined line. Entries are
  // never stamped with a guest id on load — that would invent knowledge the
  // booking never had.
  const [restrictions, setRestrictions] = useState(() => initial?.data?.restrictions || []);
  const [activeGuest, setActiveGuest] = useState(null);
  const [notes, setNotes] = useState(initial?.data?.notes || "");
  const [customLabel, setCustomLabel] = useState("");
  const [customDetail, setCustomDetail] = useState("");
  const [showCustomInput, setShowCustomInput] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const savingRef = useRef(false);
  const dismissGuard = useContext(ModalDismissContext);
  const draft = JSON.stringify({ tableIds, name, time, serviceSession, menuType, menuProfileId, lang, guests,
    guestType, rooms, birthday, cakeNote, restrictions, notes, customLabel, customDetail });
  const initialDraft = useRef(draft);
  const dirty = draft !== initialDraft.current;
  const canDismiss = () => !savingRef.current && (!dirty || window.confirm("Discard unsaved reservation changes?"));
  useEffect(() => {
    if (dismissGuard) dismissGuard.current = canDismiss;
    const onBeforeUnload = (event) => {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      if (dismissGuard) dismissGuard.current = null;
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [dirty, saving, dismissGuard]);

  const sortedGroup = [...tableIds].sort((a, b) => a - b);
  const primaryId = sortedGroup[0] ?? null;

  // ── Floor layout preview ───────────────────────────────────────────────────
  // The reservations pick each service's dining layout: book T1-2-3 for six
  // and the layout that HAS a T1-2-3 is the one the floor runs. Shown live, as
  // the room would be once this booking is saved.
  const floorPreview = typeof floorLayoutFor === "function" && initial?.date
    ? floorLayoutFor(initial.date, serviceSession, { id: initial?.id ?? null, tableIds: sortedGroup, guests })
    : null;
  const combos = (floorPreview?.combinations || [])
    .filter((c) => c.ids.every((id) => availableTableIds.includes(id)));

  // ── Restrictions, per guest ────────────────────────────────────────────────
  const guestGroups = groupRestrictionsByGuest(restrictions);
  const guestIds = guestGroups.map((g) => g.guest).filter(Boolean);
  // The guest currently being filled in always has a chip, even before their
  // first restriction is picked. `null` is the unattributed slot and is
  // always offered — it is where a booking starts.
  const shownGuestIds = (activeGuest && !guestIds.includes(activeGuest))
    ? [...guestIds, activeGuest] : guestIds;
  const guestNumber = (id) => shownGuestIds.indexOf(id) + 1;
  const notesForGuest = (id) => (id
    ? (guestGroups.find((g) => g.guest === id)?.notes || [])
    // Unattributed: every entry with no guest id, each its own cover.
    : guestGroups.filter((g) => !g.guest && g.pos == null).flatMap((g) => g.notes));

  // Tapping a restriction toggles it for the ACTIVE guest. Two guests with the
  // same allergy are still two entries — the count badge shows how many people
  // carry it — but one guest never accumulates the same restriction twice.
  const toggleRestriction = (key, detail = "") => {
    setRestrictions((rs) => {
      const idx = rs.findIndex((r) => r.note === key && (r.guest || null) === activeGuest && r.pos == null);
      if (idx >= 0) return rs.filter((_, i) => i !== idx);
      // No active guest → no `guest` key at all: one unattributed restriction,
      // one prospective cover, combined later by seat once it is known.
      return [...rs, { pos: null, note: key, ...(activeGuest ? { guest: activeGuest } : {}), ...(detail ? { detail } : {}) }];
    });
  };
  // Count the empty guest already on screen, or "+ Guest" would hand back the
  // id that is active right now and appear to do nothing.
  const addGuest = () => setActiveGuest(nextGuestId([...restrictions, { guest: activeGuest }]));
  const removeGuest = (id) => {
    const remaining = restrictions.filter((r) => (r.guest || null) !== id);
    setRestrictions(remaining);
    if (activeGuest === id) setActiveGuest(null);
  };

  const findConflict = (tid) => reservations.find((r) => {
    if (r.id === excludeId) return false;
    if (r.date !== initial?.date) return false;
    if (r.data?.clearedFromBoard) return false; // cleared off the board → table is free
    if (tableIds.includes(tid)) return false;
    // A dinner reservation never blocks a lunch table and vice versa.
    const existingSession = r.data?.service_session || "dinner";
    if (existingSession !== serviceSession) return false;
    return reservationTableIds(r.data, r.table_id).includes(Number(tid));
  }) || null;
  const isConflict = (tid) => !!findConflict(tid);

  const handleSessionChange = (s) => {
    if (s === serviceSession) return;
    setServiceSession(s);
    setTime("");
    // Lunch always defaults to short menu; dinner clears the auto-selection only
    // if the current value was auto-set from a previous lunch selection.
    if (s === "lunch" && !menuType) setMenuType("short");
  };

  const handleSave = async () => {
    if (!primaryId || savingRef.current) return;
    if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      setSaveError("Enter a valid sitting time.");
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setSaveError("");
    const sortedRooms = guestType === "hotel" ? [...rooms].sort((a, b) => String(a).localeCompare(String(b))) : [];
    const data = {
      service_session: serviceSession, resName: name, resTime: time, menuType, lang, guests, guestType,
      // "" = the live layout. Picking the live one explicitly stores "" too, so
      // the booking follows whatever is live rather than pinning today's pick.
      menuProfileId: menuProfileId && menuProfileId !== liveLayoutId && !staleLayout ? menuProfileId : "",
      room: sortedRooms[0] || "",
      rooms: sortedRooms,
      birthday, cakeNote: birthday ? cakeNote : "", restrictions, notes,
      tableGroup: sortedGroup,
      // Carried, not edited here: source/reference come from whoever took the
      // booking. This form rebuilds `data` wholesale, so anything it doesn't
      // carry is silently deleted by a routine mid-service edit.
      source: initial?.data?.source || "",
      reference: initial?.data?.reference || "",
      courseOverrides: initial?.data?.courseOverrides || {},
      kitchenCourseNotes: initial?.data?.kitchenCourseNotes || {},
      // Carry the terrace-flow keys through the edit — this form rebuilds
      // `data` from its fields, and dropping visit_state/terrace_table
      // mid-service teleported live terrace parties back to 'booked' (ghost
      // tile). EXCEPTION: a booking cleared off the
      // board was visit-closed by clear(); editing it re-enables the booking
      // as a FRESH visit, so clearedFromBoard AND the flow keys both
      // intentionally drop there.
      ...(initial?.data?.clearedFromBoard ? {} : pickFlowKeys(initial?.data)),
    };
    try {
      const result = await onSave({ id: initial?.id, date: initial?.date, table_id: primaryId, data });
      if (result?.ok === false) throw result.error || new Error("Reservation could not be saved. Please try again.");
    } catch (error) {
      setSaveError(error?.message || String(error));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div style={{ background: tokens.neutral[0], border: `1px solid ${tokens.ink[4]}`, borderRadius: 0, padding: "14px 14px 18px", margin: "4px 0 8px", fontFamily: FONT }}>
      <div style={{ marginBottom: 14 }}>
        <div style={{ ...fieldLabel, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <span>
            Table
            {tableIds.length > 1 && <span style={{ color: tokens.text.muted, fontWeight: 400, marginLeft: 6 }}>T{sortedGroup.join("-")} · combined</span>}
          </span>
          {/* Tap moves a single booking; Combine turns tapping into add/remove so
              a multi-table party can be built on purpose (no accidental "T2-9"). */}
          <button
            type="button"
            onClick={() => setCombineMode((m) => {
              const next = !m;
              // Leaving combine mode collapses back to the primary table only.
              if (!next && tableIds.length > 1) setTableIds([primaryId]);
              return next;
            })}
            style={{
              fontFamily: FONT, fontSize: 9, letterSpacing: "0.08em", textTransform: "uppercase",
              padding: "5px 10px", borderRadius: 0, cursor: "pointer", touchAction: "manipulation",
              border: `1px solid ${combineMode ? tokens.charcoal.default : tokens.ink[4]}`,
              background: combineMode ? tokens.charcoal.default : tokens.neutral[0],
              color: combineMode ? tokens.neutral[0] : tokens.ink[2], fontWeight: combineMode ? 600 : 400,
            }}
          >{combineMode ? "Combining ✓" : "+ Combine"}</button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 5 }}>
          {availableTableIds.map((tid) => {
            const isSel = tableIds.includes(tid);
            const conflictResv = findConflict(tid);
            const conflict = !!conflictResv;
            return (
              <button
                key={tid}
                onClick={() => {
                  if (conflict) {
                    setConflictPrompt({ tid, conflictResv });
                    setConflictResolveMode(false);
                    return;
                  }
                  setTableIds((prev) => {
                    if (combineMode) {
                      // add / remove this table from the combined group (keep ≥1)
                      return prev.includes(tid) ? (prev.length > 1 ? prev.filter((x) => x !== tid) : prev) : [...prev, tid];
                    }
                    // move: a tap relocates the booking to the tapped table
                    return [tid];
                  });
                }}
                style={{
                  fontFamily: FONT, fontSize: 11, padding: "9px 0",
                  border: "1px solid",
                  borderColor: isSel ? tokens.charcoal.default : conflict ? tokens.red.border : tokens.ink[4],
                  borderRadius: 0,
                  background: isSel ? tokens.tint.parchment : conflict ? tokens.red.bg : tokens.neutral[0],
                  color: isSel ? tokens.ink[1] : conflict ? tokens.red.text : tokens.ink[2],
                  cursor: "pointer",
                }}
              >
                {tableLabel(tid)}
              </button>
            );
          })}
        </div>
        <div style={{ fontFamily: FONT, fontSize: 9, color: tokens.text.muted, marginTop: 4 }}>
          {tableIds.length === 0
            ? <span style={{ color: tokens.red.text }}>Select at least one table</span>
            : combineMode ? "Tap tables to add/remove from the combined booking."
            : "Tap a table to move this booking. Use + Combine for a multi-table party."}
        </div>
        {/* The combinations the floor layouts already have — one tap books
            the party on exactly that table, so its layout gets picked. */}
        {combos.length > 0 && (
          <div style={{ display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center", marginTop: 8 }}>
            <span style={{ fontFamily: FONT, fontSize: 8, letterSpacing: "0.14em", color: tokens.ink[4], textTransform: "uppercase" }}>Layout tables</span>
            {combos.map((c) => {
              const key = c.ids.join("-");
              const on = sortedGroup.join("-") === key;
              const blocked = c.ids.some((id) => isConflict(id));
              const small = c.seats < guests;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={on}
                  disabled={blocked}
                  title={`${c.layouts.join(", ")} · ${c.seats} seats${blocked ? " · a table is already booked" : ""}`}
                  onClick={() => { setTableIds(c.ids); setCombineMode(true); }}
                  style={{
                    fontFamily: FONT, fontSize: 10, padding: "7px 9px", borderRadius: 0,
                    cursor: blocked ? "not-allowed" : "pointer", touchAction: "manipulation",
                    border: `1px solid ${on ? tokens.charcoal.default : blocked ? tokens.red.border : tokens.ink[4]}`,
                    background: on ? tokens.tint.parchment : blocked ? tokens.red.bg : tokens.neutral[0],
                    color: blocked ? tokens.red.text : small ? tokens.ink[4] : tokens.ink[1],
                    fontWeight: on ? 700 : 400,
                  }}
                >T{key} · {c.seats}</button>
              );
            })}
          </div>
        )}
        {floorPreview?.mapId && sortedGroup.length > 0 && (() => {
          const p = floorPreview.party;
          const warn = !p || !p.match || p.conflict || p.match === "loose" || p.short > 0;
          const fit = !p || !p.match ? `T${sortedGroup.join("-")} is not on this layout`
            : p.conflict ? `shares ${p.labels.join(" + ")} with another booking`
            : p.match === "loose" ? (p.labels.length > 1
              ? `no layout has T${sortedGroup.join("-")} as one table — seated across ${p.labels.join(" + ")}`
              : `part of ${p.label}`)
            : p.short > 0 ? `${p.label} seats ${p.seats} — ${guests} guests`
            : `${p.label} · ${p.seats} seats`;
          return (
            <div data-testid="resv-floor-layout" style={{ fontFamily: FONT, fontSize: 9, marginTop: 6, letterSpacing: "0.04em", color: warn ? tokens.signal.warn : tokens.ink[2] }}>
              <span style={{ textTransform: "uppercase", letterSpacing: "0.12em", color: tokens.ink[3] }}>Floor </span>
              <strong style={{ color: tokens.ink[1] }}>{floorPreview.name}</strong>
              {floorPreview.pinned ? " (pinned)" : " (auto)"} — {fit}
            </div>
          );
        })()}
      </div>

      {conflictPrompt && (() => {
        const { tid, conflictResv } = conflictPrompt;
        const cd = conflictResv.data || {};
        // Swap is only safe when BOTH reservations are single-table. If the
        // partner spans a group, a plain table_id swap would leave its
        // data.tableGroup pointing at the old table — corrupting the group.
        const partnerIsGroup = Array.isArray(cd.tableGroup) && cd.tableGroup.length > 1;
        const canSwap = tableIds.length === 1 && !!excludeId
          && typeof onSwapReservations === "function" && !partnerIsGroup;
        const otherTables = availableTableIds
          // Can't park the displaced resv on the table being freed for *this*
          // resv (the user wants tid for the current edit) or on a table this
          // form is already using.
          .filter(t => t !== tid && !tableIds.includes(t))
          .map(t => {
            const owner = reservations.find(r => {
              if (r.id === excludeId) return false;
              if (r.id === conflictResv.id) return false;
              if (r.date !== initial?.date) return false;
              const sess = r.data?.service_session || "dinner";
              if (sess !== serviceSession) return false;
              return reservationTableIds(r.data, r.table_id).includes(Number(t));
            });
            return { id: t, owner };
          });
        return (
          <div
            onClick={() => { setConflictPrompt(null); setConflictResolveMode(false); }}
            style={{
              position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)",
              display: "flex", alignItems: "center", justifyContent: "center",
              zIndex: 300, padding: 16,
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                background: tokens.neutral[0], border: `1px solid ${tokens.ink[3]}`,
                maxWidth: 460, width: "100%", padding: 18, fontFamily: FONT,
              }}
            >
              <div style={{ fontSize: "9px", letterSpacing: "0.16em", textTransform: "uppercase", color: tokens.red.text, marginBottom: 6 }}>
                [TABLE OCCUPIED]
              </div>
              <div style={{ fontSize: "12px", color: tokens.ink[0], marginBottom: 12, lineHeight: 1.5 }}>
                <strong>{tableLabel(tid)}</strong> is held by <strong>{cd.resName || "(unnamed)"}</strong>
                {cd.resTime ? ` at ${cd.resTime}` : ""}{cd.guests ? ` · ${cd.guests} pax` : ""}.
              </div>
              {!conflictResolveMode ? (
                <>
                  <div style={{ fontSize: 11, color: tokens.ink[2], marginBottom: 14, lineHeight: 1.4 }}>
                    {canSwap
                      ? <>Swap tables with this reservation, or move it to a different free table.</>
                      : <>To take this table, move the existing reservation to another table first.</>}
                  </div>
                  <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
                    <button
                      onClick={() => { setConflictPrompt(null); }}
                      style={{
                        fontFamily: FONT, fontSize: "9px", letterSpacing: "0.12em", textTransform: "uppercase",
                        padding: "8px 16px", border: `1px solid ${tokens.ink[4]}`, borderRadius: 0,
                        cursor: "pointer", background: tokens.neutral[0], color: tokens.ink[3],
                      }}
                    >CANCEL</button>
                    {canSwap && (
                      <button
                        onClick={async () => {
                          const result = await onSwapReservations(excludeId, conflictResv.id);
                          if (result?.ok === false) { setSaveError(result.error?.message || "Table swap was refused. Your changes have been kept."); return; }
                          setTableIds([tid]);
                          setConflictPrompt(null);
                        }}
                        style={{
                          fontFamily: FONT, fontSize: "9px", letterSpacing: "0.12em", textTransform: "uppercase",
                          padding: "8px 16px", border: `1px solid ${tokens.charcoal.default}`, borderRadius: 0,
                          cursor: "pointer", background: tokens.neutral[0], color: tokens.ink[0], fontWeight: 600,
                        }}
                      >SWAP {tableLabel(tableIds[0])} ↔ {tableLabel(tid)}</button>
                    )}
                    <button
                      onClick={() => setConflictResolveMode(true)}
                      disabled={typeof onResolveConflict !== "function"}
                      style={{
                        fontFamily: FONT, fontSize: "9px", letterSpacing: "0.12em", textTransform: "uppercase",
                        padding: "8px 16px", border: `1px solid ${tokens.charcoal.default}`, borderRadius: 0,
                        cursor: typeof onResolveConflict === "function" ? "pointer" : "not-allowed",
                        background: tokens.charcoal.default, color: tokens.neutral[0], fontWeight: 600,
                        opacity: typeof onResolveConflict === "function" ? 1 : 0.5,
                      }}
                    >MOVE {cd.resName ? cd.resName.split(/\s+/)[0].toUpperCase() : "IT"} TO…</button>
                  </div>
                </>
              ) : (
                <>
                  <div style={{ fontSize: 11, color: tokens.ink[2], marginBottom: 10, lineHeight: 1.4 }}>
                    Pick a free table for <strong>{cd.resName || "(unnamed)"}</strong>:
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 5, marginBottom: 12 }}>
                    {otherTables.map(({ id, owner }) => {
                      const disabled = !!owner;
                      return (
                        <button
                          key={id}
                          onClick={async () => {
                            if (disabled) return;
                            await onResolveConflict(conflictResv.id, id);
                            // Claim the freed table for this booking: MOVE onto it
                            // (replace) unless we're deliberately building a combined
                            // booking — so taking an occupied table never silently
                            // creates a phantom combined "T2-9".
                            setTableIds((prev) =>
                              combineMode ? (prev.includes(tid) ? prev : [...prev, tid]) : [tid]);
                            setConflictPrompt(null);
                            setConflictResolveMode(false);
                          }}
                          disabled={disabled}
                          style={{
                            fontFamily: FONT, fontSize: 11, padding: "10px 0",
                            border: `1px solid ${disabled ? tokens.red.border : tokens.ink[4]}`,
                            borderRadius: 0,
                            background: disabled ? tokens.red.bg : tokens.neutral[0],
                            color: disabled ? tokens.red.text : tokens.ink[1],
                            cursor: disabled ? "not-allowed" : "pointer",
                            display: "flex", flexDirection: "column", alignItems: "center", gap: 1,
                          }}
                        >
                          <span style={{ fontWeight: 700 }}>T{String(id).padStart(2, "0")}</span>
                          {owner && (
                            <span style={{ fontSize: 8, letterSpacing: "0.08em", textTransform: "uppercase", opacity: 0.7 }}>
                              {(owner.data?.resName || "held").slice(0, 8)}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                    <button
                      onClick={() => setConflictResolveMode(false)}
                      style={{
                        fontFamily: FONT, fontSize: "9px", letterSpacing: "0.12em", textTransform: "uppercase",
                        padding: "8px 16px", border: `1px solid ${tokens.ink[4]}`, borderRadius: 0,
                        cursor: "pointer", background: tokens.neutral[0], color: tokens.ink[3],
                      }}
                    >BACK</button>
                  </div>
                </>
              )}
            </div>
          </div>
        );
      })()}

      <div style={{ marginBottom: 10 }}>
        <div style={fieldLabel}>Service</div>
        <div style={{ display: "flex", gap: 5 }}>
          {[["lunch", "Lunch"], ["dinner", "Dinner"]].map(([v, l]) => (
            <button key={v} onClick={() => handleSessionChange(v)} style={{
              fontFamily: FONT, fontSize: 10, letterSpacing: 0.5, padding: "8px 0", flex: 1,
              border: "1px solid", borderColor: serviceSession === v ? tokens.charcoal.default : tokens.ink[4],
              borderRadius: 0, cursor: "pointer",
              background: serviceSession === v ? tokens.tint.parchment : tokens.neutral[0],
              color: serviceSession === v ? tokens.ink[1] : tokens.ink[3],
            }}>{l}</button>
          ))}
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 10, marginBottom: 10 }}>
        <div>
          <div style={fieldLabel}>Name</div>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Guest name…" style={baseInp} />
          <GuestMemory name={name} />
        </div>
        <div>
          <div style={fieldLabel}>Sitting</div>
          {(() => {
            const sessionTimes = serviceSession === "lunch" ? LUNCH_TIMES : DINNER_TIMES;
            return (
          <div style={{ display: "grid", gridTemplateColumns: isMobile ? `repeat(${sessionTimes.length}, 1fr)` : "repeat(2, 1fr)", gap: 5 }}>
            {sessionTimes.map((t) => (
              <button key={t} onClick={() => setTime(t === time ? "" : t)} style={{
                fontFamily: FONT, fontSize: 11, letterSpacing: 0.5, padding: "10px 0",
                border: "1px solid", borderColor: time === t ? tokens.charcoal.default : tokens.ink[4],
                borderRadius: 0, cursor: "pointer",
                background: time === t ? tokens.tint.parchment : tokens.neutral[0],
                color: time === t ? tokens.ink[1] : tokens.ink[3],
              }}>{t}</button>
            ))}
          </div>
            );
          })()}
          <label style={{ ...fieldLabel, display: "block", marginTop: 8 }}>
            Custom sitting time
            <input aria-label="Custom sitting time" type="time" value={time} onChange={e => setTime(e.target.value)} style={{ ...baseInp, marginTop: 4 }} />
          </label>
        </div>
      </div>

      {layoutChoices.length > 1 && (
        <div style={{ marginBottom: 10 }}>
          <div style={fieldLabel}>Menu layout</div>
          <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
            {layoutChoices.map(({ id, name: layoutName, live }) => {
              const on = (selectedLayoutId || "") === id;
              return (
                <button key={id || "live"} type="button" aria-pressed={on} onClick={() => setMenuProfileId(live ? "" : id)} style={{
                  fontFamily: FONT, fontSize: 10, letterSpacing: 0.5, padding: "8px 10px", flex: "1 1 auto",
                  border: "1px solid", borderColor: on ? tokens.charcoal.default : tokens.ink[4],
                  borderRadius: 0, cursor: "pointer",
                  background: on ? tokens.tint.parchment : tokens.neutral[0],
                  color: on ? tokens.ink[1] : tokens.ink[3],
                  fontWeight: on && !live ? 700 : 400,
                }}>{layoutName}{live ? " (live)" : ""}</button>
              );
            })}
          </div>
          {staleLayout && (
            <div style={{ fontFamily: FONT, fontSize: 10, color: tokens.red.text, marginTop: 4 }}>
              The layout this booking was on has been deleted — it is served from the live menu.
            </div>
          )}
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "1fr 1fr auto", gap: 10, alignItems: "flex-start", marginBottom: 10 }}>
        <div>
          <div style={fieldLabel}>Menu</div>
          <div style={{ display: "flex", gap: 5 }}>
            {[["long", "Long"], ["short", "Short"]].map(([v, l]) => (
              <button key={v} onClick={() => setMenuType(menuType === v ? "" : v)} style={{
                fontFamily: FONT, fontSize: 10, letterSpacing: 0.5, padding: "8px 0", flex: 1,
                border: "1px solid", borderColor: menuType === v ? tokens.charcoal.default : tokens.ink[4],
                borderRadius: 0, cursor: "pointer",
                background: menuType === v ? tokens.tint.parchment : tokens.neutral[0],
                color: menuType === v ? tokens.ink[1] : tokens.ink[3],
              }}>{l}</button>
            ))}
          </div>
        </div>
        <div>
          <div style={fieldLabel}>Language</div>
          <div style={{ display: "flex", gap: 5 }}>
            {[["en", "EN"], ["si", "SLO"]].map(([v, l]) => (
              <button key={v} onClick={() => setLang(v)} style={{
                fontFamily: FONT, fontSize: 10, letterSpacing: 0.5, padding: "8px 0", flex: 1,
                border: "1px solid", borderColor: lang === v ? tokens.charcoal.default : tokens.ink[4],
                borderRadius: 0, cursor: "pointer",
                background: lang === v ? tokens.tint.parchment : tokens.neutral[0],
                color: lang === v ? tokens.ink[1] : tokens.ink[3],
              }}>{l}</button>
            ))}
          </div>
        </div>
        <div>
          <div style={fieldLabel}>Guests</div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <button onClick={() => setGuests((g) => Math.max(1, g - 1))} style={circBtnSm}>−</button>
            <span style={{ fontFamily: FONT, fontSize: 15, minWidth: 22, textAlign: "center", color: tokens.ink[0] }}>{guests}</span>
            <button onClick={() => setGuests((g) => Math.min(14, g + 1))} style={circBtnSm}>+</button>
          </div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 10, marginBottom: 10, alignItems: "flex-start" }}>
        <div>
          <div style={fieldLabel}>Guest type</div>
          <div style={{ display: "flex", gap: 5 }}>
            {[["", "Regular"], ...(showHotelGuests ? [["hotel", "Hotel"]] : [])].map(([v, l]) => (
              <button key={v || "r"} onClick={() => { setGuestType(v); if (v !== "hotel") setRooms([]); }} style={{
                fontFamily: FONT, fontSize: 9, letterSpacing: 0.5, padding: "8px 0", flex: 1,
                border: "1px solid", borderColor: guestType === v ? tokens.charcoal.default : tokens.ink[4],
                borderRadius: 0, cursor: "pointer",
                background: guestType === v ? tokens.tint.parchment : tokens.neutral[0],
                color: guestType === v ? tokens.ink[1] : tokens.ink[3],
              }}>{l}</button>
            ))}
          </div>
        </div>
        {guestType === "hotel" && (
          <div>
            <div style={fieldLabel}>
              Rooms
              {rooms.length > 0 && <span style={{ color: tokens.text.muted, fontWeight: 400, marginLeft: 6 }}>#{[...rooms].sort((a, b) => String(a).localeCompare(String(b))).join(", ")}</span>}
            </div>
            {safeRoomOptions.length > 0 ? (
              <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                {safeRoomOptions.map((r) => {
                  const isSel = rooms.includes(r);
                  return (
                    <button key={r} onClick={() => setRooms((prev) => prev.includes(r) ? prev.filter((x) => x !== r) : [...prev, r])} style={{
                      fontFamily: FONT, fontSize: 11, padding: "10px 10px", touchAction: "manipulation",
                      border: "1px solid", borderColor: isSel ? tokens.charcoal.default : tokens.ink[4],
                      borderRadius: 0, cursor: "pointer",
                      background: isSel ? tokens.tint.parchment : tokens.neutral[0],
                      color: tokens.ink[1],
                      fontWeight: isSel ? 600 : 400,
                    }}>{r}</button>
                  );
                })}
              </div>
            ) : (
              <input
                value={rooms.join(", ")}
                aria-label="Hotel room number"
                placeholder="room no."
                onChange={(event) => setRooms(event.target.value.split(",").map((room) => room.trim()))}
                style={{ ...baseInp, width: "100%", fontSize: MOBILE_SAFE_INPUT_SIZE }}
              />
            )}
          </div>
        )}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
        <input type="checkbox" id={`resvbd-${initial?.id || "new"}`} checked={birthday} onChange={(e) => setBirthday(e.target.checked)} style={{ width: 14, height: 14, cursor: "pointer" }} />
        <label htmlFor={`resvbd-${initial?.id || "new"}`} style={{ fontFamily: FONT, fontSize: 9, letterSpacing: 1, cursor: "pointer" }}>Cake</label>
        {birthday && <input value={cakeNote} onChange={(e) => setCakeNote(e.target.value)} placeholder="occasion (e.g. Mrs Bday)" style={{ ...baseInp, flex: 1, minWidth: 100, fontSize: MOBILE_SAFE_INPUT_SIZE, padding: "4px 8px" }} />}
      </div>

      <div style={{ marginBottom: 10 }}>
        <div style={{ ...fieldLabel, marginBottom: 8 }}>Dietary restrictions</div>

        {/* Which guest is being described. Everything tapped below lands on
            this person, so the kitchen ticket prints one combined line per
            cover instead of one line per restriction. */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 5, alignItems: "center", marginBottom: 10 }}>
          <span style={{ fontFamily: FONT, fontSize: "8px", letterSpacing: "0.14em", color: tokens.ink[4], textTransform: "uppercase", flexShrink: 0 }}>Guest</span>
          {/* Default slot: we don't know who yet. Restrictions added here each
              stand alone until someone pins them to a seat during service. */}
          {(() => {
            const active = activeGuest === null;
            const count = notesForGuest(null).length;
            return (
              <button onClick={() => setActiveGuest(null)} title="Don't know who yet — each restriction counts as its own guest" style={{
                fontFamily: FONT, fontSize: 9, letterSpacing: 0.5, padding: "8px 10px",
                borderRadius: 0, cursor: "pointer", touchAction: "manipulation",
                border: `1px ${active ? "solid" : "dashed"} ${active ? tokens.charcoal.default : tokens.neutral[200]}`,
                background: active ? tokens.charcoal.default : tokens.neutral[50],
                color: active ? tokens.neutral[0] : tokens.text.muted,
                fontWeight: active ? 600 : 400,
              }}>
                ?{count > 0 ? ` · ${count}` : ""}
              </button>
            );
          })()}
          {shownGuestIds.map((id) => {
            const active = id === activeGuest;
            const count = notesForGuest(id).length;
            return (
              <button key={id} onClick={() => setActiveGuest(id)} style={{
                fontFamily: FONT, fontSize: 9, letterSpacing: 0.5, padding: "8px 10px",
                borderRadius: 0, cursor: "pointer", touchAction: "manipulation",
                border: `1px solid ${active ? tokens.charcoal.default : tokens.neutral[200]}`,
                background: active ? tokens.charcoal.default : tokens.neutral[50],
                color: active ? tokens.neutral[0] : tokens.text.muted,
                fontWeight: active ? 600 : 400,
              }}>
                {guestNumber(id)}{count > 0 ? ` · ${count}` : ""}
              </button>
            );
          })}
          <button onClick={addGuest} style={{
            fontFamily: FONT, fontSize: 9, letterSpacing: 0.5, padding: "8px 10px",
            borderRadius: 0, cursor: "pointer", touchAction: "manipulation",
            border: `1px dashed ${tokens.ink[4]}`, background: tokens.neutral[0], color: tokens.text.muted,
          }}>+ Guest</button>
        </div>

        {Object.entries(RESTRICTION_GROUPS).map(([group, groupLabel]) => {
          const items = RESTRICTIONS.filter((r) => r.group === group);
          const mine = new Set(notesForGuest(activeGuest));
          return (
            <div key={group} style={{ marginBottom: 10 }}>
              <div style={{ fontFamily: FONT, fontSize: "8px", letterSpacing: "0.14em", color: tokens.ink[4], textTransform: "uppercase", marginBottom: 5 }}>{groupLabel}</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                {items.map((opt) => {
                  // Badge = how many PEOPLE at the table carry it; the filled
                  // state = whether the guest being edited right now does.
                  const cnt = guestGroups.filter((g) => g.notes.includes(opt.key)).length;
                  const on = mine.has(opt.key);
                  return (
                    <button key={opt.key} onClick={() => toggleRestriction(opt.key)} style={{
                      fontFamily: FONT, fontSize: 9, letterSpacing: 0.5, padding: "10px 9px",
                      borderRadius: 0, cursor: "pointer", touchAction: "manipulation",
                      border: `1px solid ${on || cnt > 0 ? tokens.red.border : tokens.neutral[200]}`,
                      background: on ? tokens.red.bg : tokens.neutral[50],
                      color: on || cnt > 0 ? tokens.red.text : tokens.text.muted,
                      fontWeight: on ? 600 : 400,
                    }}>
                      {opt.emoji} {opt.label}
                      {cnt > 0 && <span style={{ marginLeft: 4, background: tokens.red.border, color: tokens.neutral[0], borderRadius: 0, fontSize: 8, padding: "1px 4px" }}>{cnt}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
        <div style={{ marginTop: 10 }}>
          <div style={{ fontFamily: FONT, fontSize: "8px", letterSpacing: "0.14em", color: tokens.ink[4], textTransform: "uppercase", marginBottom: 5 }}>Custom</div>
          {!showCustomInput ? (
            <button onClick={() => setShowCustomInput(true)} style={{
              fontFamily: FONT, fontSize: 9, letterSpacing: 0.5, padding: "10px 12px",
              borderRadius: 0, cursor: "pointer", touchAction: "manipulation",
              border: `1px dashed ${tokens.ink[4]}`,
              background: tokens.neutral[0],
              color: tokens.text.muted,
            }}>
              + Custom restriction
            </button>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: 8, border: `1px solid ${tokens.ink[4]}`, background: tokens.neutral[50] }}>
              <input
                type="text"
                value={customLabel}
                onChange={(e) => setCustomLabel(e.target.value)}
                placeholder="Short label (e.g. NO RABBIT)"
                style={{ ...baseInp, fontSize: MOBILE_SAFE_INPUT_SIZE, padding: "6px 8px" }}
              />
              <input
                type="text"
                value={customDetail}
                onChange={(e) => setCustomDetail(e.target.value)}
                placeholder="Details (optional, e.g. lard, spread, stocks ok)"
                style={{ ...baseInp, fontSize: MOBILE_SAFE_INPUT_SIZE, padding: "6px 8px" }}
              />
              <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                <button onClick={() => { setShowCustomInput(false); setCustomLabel(""); setCustomDetail(""); }} style={{
                  fontFamily: FONT, fontSize: "9px", letterSpacing: "0.12em", textTransform: "uppercase",
                  padding: "6px 12px", border: `1px solid ${tokens.ink[4]}`, borderRadius: 0,
                  cursor: "pointer", background: tokens.neutral[0], color: tokens.ink[3],
                }}>Cancel</button>
                <button onClick={() => {
                  const label = customLabel.trim();
                  if (!label) return;
                  setRestrictions((rs) => [...rs, { pos: null, note: label, detail: customDetail.trim(), ...(activeGuest ? { guest: activeGuest } : {}) }]);
                  setCustomLabel(""); setCustomDetail(""); setShowCustomInput(false);
                }} disabled={!customLabel.trim()} style={{
                  fontFamily: FONT, fontSize: "9px", letterSpacing: "0.12em", textTransform: "uppercase",
                  padding: "6px 14px", border: `1px solid ${tokens.charcoal.default}`, borderRadius: 0,
                  cursor: customLabel.trim() ? "pointer" : "not-allowed",
                  background: tokens.charcoal.default, color: tokens.neutral[0],
                  fontWeight: 600, opacity: customLabel.trim() ? 1 : 0.5,
                }}>Add</button>
              </div>
            </div>
          )}
        </div>
        {/* One row per guest — what the kitchen will read as one cover. */}
        {guestGroups.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 10 }}>
            {guestGroups.map((g) => (
              <div key={g.key} style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                {/* An unattributed entry says so: "?" — one cover, guest
                    unknown. Only a named guest claims a combined line. */}
                <button onClick={() => setActiveGuest(g.guest || null)} style={{
                  fontFamily: FONT, fontSize: 8, letterSpacing: "0.12em", textTransform: "uppercase",
                  color: tokens.ink[3], background: "none", border: "none", padding: 0,
                  cursor: "pointer", flexShrink: 0, minWidth: 46, textAlign: "left",
                }}>{g.guest ? `Guest ${guestNumber(g.guest)}` : "?"}</button>
                {g.entries.map((r, i) => {
                  const def = RESTRICTIONS.find((x) => x.key === r.note);
                  const label = def ? `${def.emoji} ${def.label}` : r.note;
                  const detail = !def && r.detail ? r.detail : "";
                  return (
                    <div key={`${r.note}-${i}`} style={{ display: "flex", alignItems: "center", gap: 5, padding: "4px 8px", background: tokens.red.bg, border: `1px solid ${tokens.red.border}`, borderRadius: 0 }}>
                      <span style={{ fontFamily: FONT, fontSize: 10, color: tokens.red.text }}>
                        {label}
                        {detail && <span style={{ opacity: 0.75, marginLeft: 4 }}>({detail})</span>}
                      </span>
                      <button
                        onClick={() => setRestrictions((rs) => rs.filter((x) => x !== r))}
                        aria-label={`Remove ${label}`}
                        style={{ background: "none", border: "none", color: tokens.red.border, cursor: "pointer", fontSize: 14, lineHeight: 1, padding: 0, width: 28, height: 28, display: "inline-flex", alignItems: "center", justifyContent: "center", touchAction: "manipulation", flexShrink: 0 }}>×</button>
                    </div>
                  );
                })}
                {g.guest && (
                  <button onClick={() => removeGuest(g.guest)} aria-label={`Remove guest ${guestNumber(g.guest)}`} style={{
                    fontFamily: FONT, fontSize: 8, letterSpacing: "0.10em", textTransform: "uppercase",
                    padding: "4px 7px", border: `1px solid ${tokens.neutral[200]}`, borderRadius: 0,
                    background: tokens.neutral[0], color: tokens.text.muted, cursor: "pointer", touchAction: "manipulation",
                  }}>clear</button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div style={{ marginBottom: 14 }}>
        <div style={fieldLabel}>Notes</div>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="VIP, pace, special requests…" style={{ ...baseInp, minHeight: 56, resize: "vertical", lineHeight: 1.5 }} />
      </div>

      {saveError && <div role="alert" style={{ color: tokens.red.text, fontSize: 12, marginBottom: 10 }}>{saveError}</div>}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button disabled={saving} onClick={() => { if (canDismiss()) onCancel(); }} style={{ fontFamily: FONT, fontSize: "9px", letterSpacing: "0.12em", textTransform: "uppercase", padding: "8px 16px", border: `1px solid ${tokens.ink[4]}`, borderRadius: 0, cursor: "pointer", background: tokens.neutral[0], color: tokens.ink[3] }}>CANCEL</button>
        <button onClick={handleSave} disabled={!primaryId || saving} style={{ fontFamily: FONT, fontSize: "9px", letterSpacing: "0.12em", textTransform: "uppercase", padding: "8px 20px", border: `1px solid ${tokens.charcoal.default}`, borderRadius: 0, cursor: "pointer", background: tokens.charcoal.default, color: tokens.neutral[0], fontWeight: 600, opacity: (!primaryId || saving) ? 0.5 : 1 }}>
          {saving ? "SAVING…" : "SAVE"}
        </button>
      </div>
    </div>
  );
}
