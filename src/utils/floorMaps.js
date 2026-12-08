// Floor maps: the spatial model behind the terrace flow and the kitchen
// floor view. Maps live in the `floor_maps_v1` service_settings row (written
// through lib/stateStore — the PowerSync seam — never directly).
//
// The dining board itself stays the fixed 10-slot service_tables grid; a map
// "logical table" points at the board slot(s) it occupies via `boardIds`.
// Merges are explicit (`members`), and boardIds are explicit PER TABLE rather
// than derived from members: in Layout B the physical T6+T7 rectangles form
// the T6-7 merge while a round two-top stands at the T7 position still called
// T7 — so the merge claims board slot 6 only and the round table claims 7.
// Deriving claims from member labels would make those two tables collide on
// slot 7. Seed data (incl. seat numbering) is transcribed from Djan's house
// diagrams; `confirm: true` marks the numberings his diagrams left unmarked.
import { reservationTableIds, resolveReservationSession } from "./tableHelpers.js";

export const FLOOR_MAPS_KEY = "floor_maps_v1";
export const FLOOR_STATUS_KEY = "floor_status_v1";

// Canvas extent in map units — the one coordinate system every consumer
// (renderer, editor clamps, seat projection) shares.
export const MAP_W = 100;
export const MAP_H = 92;

// Bumped whenever the seed geometry below changes. Stored blobs carry the
// version they were seeded/reset from; older blobs are NEVER auto-overwritten
// — EDIT mode shows a RESET banner instead (the geometry-trap fix).
// v3: seed sheets (walls / doors / zones / planters).
export const GEOMETRY_VERSION = 3;

const COMPASS_DEG = { N: 0, NE: 45, E: 90, SE: 135, S: 180, SW: 225, W: 270, NW: 315 };

// Rect seat from a compass corner/edge: side + offset along that side.
const rs = (no, side, offset = 0.5, extra) => ({ no, side, offset, ...(extra || {}) });
// Round seat at a compass point (angle in degrees, 0 = N, clockwise).
const cs = (no, compass, extra) => ({ no, angle: COMPASS_DEG[compass], ...(extra || {}) });

const CORNER = {
  SW: ["S", 0.22], NW: ["N", 0.22], NE: ["N", 0.78], SE: ["S", 0.78],
};
// Merge 4-top seat from a corner name (two seats per long side).
const ms = (no, corner, extra) => rs(no, CORNER[corner][0], CORNER[corner][1], extra);

const CONFIRM = { confirm: true }; // numbering unmarked on the diagrams — CONFIRM WITH DJAN

// The architecture is data, not hardcoded SVG: each map carries a `sheet` of
// walls (polylines, closed = room), openings cut into wall segments (doors
// with leaf + swing arc, or plain passages), hatched zones and planters.
export const emptySheet = () => ({ walls: [], openings: [], zones: [], planters: [] });

const DINING_SHEET = () => ({
  walls: [{ id: "w1", pts: [[2, 2], [98, 2], [98, 90], [2, 90]], closed: true, dashed: false }],
  openings: [{ id: "o1", wallId: "w1", seg: 0, t: 0.64, width: 10, kind: "door", swing: 1, hinge: 1 }],
  zones: [{ id: "z1", x: 2, y: 82, w: 96, h: 8, label: "PASS / KITCHEN" }],
  planters: [],
});
const TERRACE_SHEET = () => ({
  walls: [{ id: "w1", pts: [[2, 2], [98, 2], [98, 90], [2, 90]], closed: true, dashed: true }],
  openings: [{ id: "o1", wallId: "w1", seg: 3, t: 0.85, width: 13, kind: "door", swing: 1, hinge: 1 }],
  zones: [],
  planters: [{ id: "p1", x: 13, y: 85, r: 3 }, { id: "p2", x: 34, y: 85, r: 3 }, { id: "p3", x: 55, y: 85, r: 3 }],
});

export function buildDefaultFloorMaps() {
  return {
    geometryVersion: GEOMETRY_VERSION,
    maps: [
      {
        id: "dining_a",
        kind: "dining",
        name: "LAYOUT A",
        sheet: DINING_SHEET(),
        tables: [
          { label: "T1", shape: "rect", x: 8, y: 8, w: 12, h: 9, boardIds: [1],
            seats: [rs(1, "W"), rs(2, "E")] },
          { label: "T2-3", shape: "rect", x: 30, y: 8, w: 24, h: 10, boardIds: [2, 3],
            members: ["T2", "T3"],
            seats: [ms(1, "SW"), ms(2, "NW"), ms(3, "NE"), ms(4, "SE")] },
          { label: "T4", shape: "rect", x: 68, y: 8, w: 12, h: 9, boardIds: [4],
            seats: [rs(1, "W"), rs(2, "E")] },
          { label: "T5", shape: "round", x: 8, y: 38, w: 11, h: 11, boardIds: [5],
            seats: [cs(1, "NW"), cs(2, "NE")] },
          { label: "T6", shape: "rect", x: 32, y: 38, w: 12, h: 9, boardIds: [6],
            seats: [rs(1, "N"), rs(2, "S")] },
          { label: "T7", shape: "rect", x: 52, y: 38, w: 12, h: 9, boardIds: [7],
            seats: [rs(1, "N", 0.5, CONFIRM), rs(2, "S", 0.5, CONFIRM)] },
          { label: "T8", shape: "rect", x: 8, y: 68, w: 12, h: 9, boardIds: [8],
            seats: [rs(1, "W", 0.5, CONFIRM), rs(2, "E", 0.5, CONFIRM)] },
          { label: "T9", shape: "round", x: 34, y: 68, w: 11, h: 11, boardIds: [9],
            seats: [cs(1, "E"), cs(2, "W")] },
          { label: "T10", shape: "round", x: 58, y: 68, w: 11, h: 11, boardIds: [10],
            seats: [cs(1, "E"), cs(2, "W")] },
        ],
      },
      {
        id: "dining_b",
        kind: "dining",
        name: "LAYOUT B",
        sheet: DINING_SHEET(),
        tables: [
          { label: "T1", shape: "rect", x: 8, y: 8, w: 12, h: 9, boardIds: [1],
            seats: [rs(1, "W"), rs(2, "E")] },
          { label: "T2-3", shape: "rect", x: 30, y: 8, w: 24, h: 10, boardIds: [2, 3],
            members: ["T2", "T3"],
            seats: [ms(1, "SW"), ms(2, "NW"), ms(3, "NE"), ms(4, "SE")] },
          { label: "T4", shape: "rect", x: 68, y: 8, w: 12, h: 9, boardIds: [4],
            seats: [rs(1, "W"), rs(2, "E")] },
          // Physical T6+T7 pushed together; claims slot 6 only (7 belongs to
          // the round two-top standing at the old T7 position, still "T7").
          { label: "T6-7", shape: "rect", x: 30, y: 38, w: 26, h: 9, boardIds: [6],
            members: ["T6", "T7"],
            seats: [ms(1, "NW"), ms(2, "NE"), ms(3, "SE"), ms(4, "SW")] },
          { label: "T7", shape: "round", x: 64, y: 38, w: 10, h: 10, boardIds: [7],
            seats: [cs(1, "N", CONFIRM), cs(2, "S", CONFIRM)] },
          { label: "T8", shape: "rect", x: 8, y: 68, w: 12, h: 9, boardIds: [8],
            seats: [rs(1, "W", 0.5, CONFIRM), rs(2, "E", 0.5, CONFIRM)] },
          { label: "T9", shape: "round", x: 34, y: 68, w: 11, h: 11, boardIds: [9],
            seats: [cs(1, "NE"), cs(2, "SE"), cs(3, "W")] },
          { label: "T10", shape: "round", x: 58, y: 68, w: 11, h: 11, boardIds: [10],
            seats: [cs(1, "E"), cs(2, "W")] },
        ],
      },
      {
        id: "terrace_main",
        kind: "terrace",
        name: "TERRACE",
        sheet: TERRACE_SHEET(),
        tables: [21, 22, 23, 24, 25, 26].map((n, i) => ({
          label: `T${n}`, shape: "rect",
          x: 8 + (i % 3) * 26, y: 18 + Math.floor(i / 3) * 36, w: 14, h: 10,
          seats: [rs(1, "W"), rs(2, "E")],
        })),
      },
    ],
    activeDiningMapId: "dining_a",
    config: {},
  };
}

// Stored state → valid state (defaults + backfill), never throws on junk.
export function sanitizeFloorMaps(state) {
  const def = buildDefaultFloorMaps();
  if (!state || typeof state !== "object" || !Array.isArray(state.maps) || !state.maps.length) return def;
  const maps = state.maps.filter((m) => m && m.id && Array.isArray(m.tables));
  if (!maps.length) return def;
  const activeDiningMapId = maps.some((m) => m.id === state.activeDiningMapId && m.kind === "dining")
    ? state.activeDiningMapId
    : (maps.find((m) => m.kind === "dining") || maps[0]).id;
  return {
    // Version 1 ≡ pre-version blobs (the terrace-flow seeds). Per-map keys the
    // sanitizer doesn't know (e.g. the Phase-2 `sheet` reservation) survive
    // because maps are kept whole, never rebuilt field-by-field.
    geometryVersion: Number.isInteger(state.geometryVersion) ? state.geometryVersion : 1,
    maps,
    activeDiningMapId,
    activeDiningByDate: sanitizeDayBindings(state.activeDiningByDate, maps),
    config: { ...(state.config || {}) },
  };
}

// ── per-DAY active layout ───────────────────────────────────────────────────
// `activeDiningMapId` is the house default. `activeDiningByDate` overrides it
// for one service day, so a Tuesday that needs the 6-top room does not drag
// Wednesday with it (reported 12.08: "the floor editor doesn't let me use a
// different layout for today's service because it wouldn't function on
// tomorrow's"). Bindings for maps that no longer exist are dropped, and the
// window is bounded so the settings blob cannot grow without limit.
const DAY_BINDING_KEEP = 120; // most recent days retained

export function sanitizeDayBindings(raw, maps) {
  const known = new Set((maps || []).filter((m) => m.kind === "dining").map((m) => m.id));
  const entries = Object.entries(raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {})
    .filter(([day, id]) => /^\d{4}-\d{2}-\d{2}$/.test(day) && known.has(id))
    .sort(([a], [b]) => (a < b ? 1 : -1)) // newest first
    .slice(0, DAY_BINDING_KEEP);
  return Object.fromEntries(entries);
}

/** The dining map in force for `day` — the day's binding, else the default. */
export const activeDiningMapIdForDay = (state, day) =>
  (day && state?.activeDiningByDate?.[day]) || state?.activeDiningMapId || null;

/**
 * A floorMaps view whose `activeDiningMapId` IS the given day's layout. Every
 * existing consumer calls `getActiveDiningMap(floorMaps)`, so resolving the
 * day once at the top means the whole app — floor view, kitchen view, minimap,
 * seat caps, NEEDS TABLE — follows the day's room with no further wiring.
 */
export function resolveFloorMapsForDay(state, day) {
  const id = activeDiningMapIdForDay(state, day);
  return id && id !== state?.activeDiningMapId ? { ...state, activeDiningMapId: id } : state;
}

/** Bind `mapId` to `day` (the activation), leaving other days untouched. */
export function setActiveDiningForDay(state, day, mapId) {
  if (!day || !mapId) return state;
  return {
    ...state,
    activeDiningByDate: sanitizeDayBindings(
      { ...(state.activeDiningByDate || {}), [day]: mapId },
      state.maps,
    ),
  };
}

export const getActiveDiningMap = (state) =>
  state.maps.find((m) => m.id === state.activeDiningMapId && m.kind === "dining") ||
  state.maps.find((m) => m.kind === "dining") || null;

export const getTerraceMap = (state, mapId) =>
  (mapId && state.maps.find((m) => m.id === mapId && m.kind === "terrace")) ||
  state.maps.find((m) => m.kind === "terrace") || null;

export const findMapTable = (map, label) =>
  (map?.tables || []).find((t) => t.label === label) || null;

// ── reservation ↔ active-layout resolution ─────────────────────────────────
// Board slots are integers; map labels are `T${n}` (merges use `members`).
// Order per spec: exact label match beats member match ("res T7 in Layout B →
// the round T7, never the merge"). Last resort is the table that CLAIMS the
// slot (boardIds / label fallback): a combined table built in the editor is
// linked by its SLOTS chips and usually carries no MEMBERS, and every slot of
// it must still find it — "T1-2-3" has to answer for 1, 2 and 3 or the party
// sitting there reads NEEDS TABLE on the very layout made for it. Only then
// no match → NEEDS TABLE.
export function resolveReservationTable(map, tableId) {
  const id = Number(tableId);
  const label = `T${id}`;
  const exact = (map?.tables || []).find((t) => t.label === label);
  if (exact) return { table: exact, match: "exact" };
  const member = (map?.tables || []).find((t) => Array.isArray(t.members) && t.members.includes(label));
  if (member) return { table: member, match: "member" };
  const claim = (map?.tables || []).find((t) => boardIdsOf(t).includes(id));
  if (claim) return { table: claim, match: "slot" };
  return { table: null, match: null };
}

// Labels usually encode the board slots ("T4" → 4, "T2-3" → 2 and 3), so an
// UNLINKED table falls back to reading its label rather than resolving to
// nothing. A fresh map built in the editor never claims slots (addTable
// doesn't, duplicate deliberately drops them) — before this fallback,
// activating a new dining room rendered every table dead mid-service: no
// seats, no status, no SET (15.07 incident). Explicit boardIds always win,
// so the Layout-B T6-7/T7 aliasing stays expressible exactly as before; a
// duplicate's primed label ("T4'") stays unlinked by design.
// Three or more numbers are a LIST, not a range: "T1-2-3" is how a three-table
// combination gets named, and "T2-4-9" must not swallow 3 or 5–8.
const labelBoardIds = (label) => {
  const m = /^T?(\d+(?:-\d+)*)$/.exec(String(label || "").trim().toUpperCase());
  if (!m) return [];
  const nums = m[1].split("-").map(Number);
  if (nums.length > 2) {
    const strictlyUp = nums.every((n, i) => i === 0 || n > nums[i - 1]);
    return strictlyUp && nums.length <= 12 ? nums : [];
  }
  const a = nums[0];
  const b = nums.length === 2 ? nums[1] : a;
  if (b < a || b - a > 11) return [];
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
};

export const boardIdsOf = (mapTable) =>
  Array.isArray(mapTable?.boardIds) && mapTable.boardIds.length
    ? mapTable.boardIds.map(Number)
    : labelBoardIds(mapTable?.label);

// Seat count for the board table a party is assigned to, under a given map —
// caps the restriction seat selector ("T9 offers 3 seats under Layout B,
// only 2 under Layout A"). Unresolved tables → null (caller keeps today's
// guest-count cap).
export function mapSeatCountForBoardTable(map, tableId) {
  const { table } = resolveReservationTable(map, tableId);
  return table ? (table.seats || []).length : null;
}

// ── AUTOMATIC layout: the reservations pick the room ────────────────────────
// Per Djan (08.12): the layout must follow the seating plan, not the other way
// round. "If a layout has the 1-2-3 combination and a party of 6 is booked on
// 1-2-3, it selects that layout and uses it." Until now the day's room was a
// manual pick in Admin → Floor, and a combined booking under a layout without
// that combination drew the party across two tiles with the wrong chairs.
//
// So the room is DERIVED: for one service (day + session), every dining
// layout is scored against that service's bookings and the best fit is the
// layout in force. Nothing is stored — every device computes the same answer
// from the same reservations and maps, so there is no write to race and no
// binding to forget. A day can still be PINNED to one layout (the existing
// `activeDiningByDate` binding); a pin always wins, and removing it hands the
// day back to the reservations.
//
// Fit, in order (lower is better — see LAYOUT_FIT_ORDER):
//   1. unresolved — parties with a slot no table of the layout holds
//   2. conflicts  — parties that would share a tile with another party
//   3. loose      — parties whose combination is NOT one table of the layout
//                   (split across tiles, or tucked into a bigger merge)
//   4. short      — guests without a chair
//   5. spare      — empty chairs at the parties' tables
// Ties go to the house default, then to the stored map order — so a service
// whose bookings don't tell layouts apart runs in the room it always did.

const slotSet = (ids) =>
  [...new Set((ids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].sort((a, b) => a - b);
const slotKey = (ids) => slotSet(ids).join(",");
const memberSlotsOf = (mapTable) =>
  (Array.isArray(mapTable?.members) ? mapTable.members : []).flatMap(labelBoardIds);

/**
 * Where a party booked on `ids` sits under `map`.
 *   exact → ONE table that is precisely that combination (by claimed slots;
 *           a multi-table booking may also match a merge by its members)
 *   loose → every slot resolves, but not as one table of this layout
 *   null  → at least one slot is not on this layout (NEEDS TABLE)
 * `tables` lists every tile the party would occupy.
 */
export function resolvePartyTable(map, ids) {
  const want = slotSet(ids);
  const none = { table: null, match: null, tables: [] };
  if (!map || !want.length) return none;
  const key = want.join(",");
  const all = map.tables || [];
  const bySlots = all.find((t) => slotKey(boardIdsOf(t)) === key);
  if (bySlots) return { table: bySlots, match: "exact", tables: [bySlots] };
  if (want.length > 1) {
    const byMembers = all.find((t) => slotKey(memberSlotsOf(t)) === key);
    if (byMembers) return { table: byMembers, match: "exact", tables: [byMembers] };
  }
  const hosts = [];
  for (const id of want) {
    const { table } = resolveReservationTable(map, id);
    if (!table) return none;
    if (!hosts.includes(table)) hosts.push(table);
  }
  return { table: hosts[0], match: "loose", tables: hosts };
}

/** The bookings of one service: same day, same session. */
export const reservationsOfService = (reservations, day, session) =>
  (reservations || []).filter((r) => r && day && String(r.date) === String(day)
    && (!session || resolveReservationSession(r.data) === session));

/**
 * Reservations → the parties that shape the room: { id, ids, guests, name }.
 * A party cleared off the board still counts — the furniture stays where it
 * was set until someone else takes those tables, and dropping it would snap
 * the room back mid-service the moment the big table leaves — UNLESS a live
 * booking has since claimed one of its slots.
 */
export function layoutParties(reservations) {
  const live = [];
  const cleared = [];
  for (const r of reservations || []) {
    if (!r) continue;
    const ids = slotSet(reservationTableIds(r.data, r.table_id));
    if (!ids.length) continue;
    const party = { id: r.id, ids, guests: Math.max(1, Number(r.data?.guests) || 2), name: r.data?.resName || "" };
    (r.data?.clearedFromBoard ? cleared : live).push(party);
  }
  const taken = new Set(live.flatMap((p) => p.ids));
  for (const p of cleared) {
    if (p.ids.some((id) => taken.has(id))) continue;
    p.ids.forEach((id) => taken.add(id));
    live.push(p);
  }
  return live;
}

const LAYOUT_FIT_ORDER = ["unresolved", "conflicts", "loose", "short", "spare"];
const compareFit = (a, b) => {
  for (const k of LAYOUT_FIT_ORDER) if (a[k] !== b[k]) return a[k] - b[k];
  return 0;
};

/** How well `map` seats `parties` — totals plus one row per party. */
export function scoreDiningLayout(map, parties) {
  const rows = (parties || []).map((p) => {
    const { table, match, tables } = resolvePartyTable(map, p.ids);
    const seats = tables.reduce((n, t) => n + (t.seats || []).length, 0);
    return {
      id: p.id, ids: p.ids, guests: p.guests, name: p.name || "",
      match,
      label: table ? table.label : null,
      labels: tables.map((t) => t.label),
      seats: match ? seats : null,
      short: match ? Math.max(0, p.guests - seats) : 0,
      spare: match ? Math.max(0, seats - p.guests) : 0,
      conflict: false,
    };
  });
  const hostOf = new Map(); // tile label → first party on it
  for (const row of rows) {
    for (const label of row.labels) {
      const other = hostOf.get(label);
      if (other) { row.conflict = true; other.conflict = true; }
      else hostOf.set(label, row);
    }
  }
  const count = (fn) => rows.reduce((n, r) => n + fn(r), 0);
  return {
    mapId: map?.id ?? null,
    unresolved: count((r) => (r.match ? 0 : 1)),
    conflicts: count((r) => (r.conflict ? 1 : 0)),
    loose: count((r) => (r.match === "loose" ? 1 : 0)),
    exact: count((r) => (r.match === "exact" ? 1 : 0)),
    short: count((r) => r.short),
    spare: count((r) => r.spare),
    rows,
  };
}

/** True when every party sits at exactly its own table with a chair each. */
export const isPerfectFit = (fit) =>
  !!fit && fit.unresolved === 0 && fit.conflicts === 0 && fit.loose === 0 && fit.short === 0;

/**
 * Rank every dining layout for `parties`; `mapId` is the best fit.
 * `ranked` is best-first: [{ mapId, name, fit }].
 */
export function pickDiningLayout(state, parties) {
  const dining = (state?.maps || []).filter((m) => m.kind === "dining");
  const ranked = dining
    .map((map, order) => ({
      map, order,
      isDefault: map.id === state.activeDiningMapId ? 1 : 0,
      fit: scoreDiningLayout(map, parties),
    }))
    .sort((a, b) => compareFit(a.fit, b.fit) || (b.isDefault - a.isDefault) || (a.order - b.order))
    .map(({ map, fit }) => ({ mapId: map.id, name: map.name, fit }));
  return { mapId: ranked[0]?.mapId ?? null, fit: ranked[0]?.fit ?? null, ranked };
}

/**
 * The dining layout in force for one service.
 * `reservations` must already be that service's (see reservationsOfService).
 *   mapId     — the layout every view uses
 *   pinned    — the day is bound to it by hand (Admin → Floor); else AUTO
 *   autoMapId — what the reservations alone would pick
 *   fit       — the score of the layout IN FORCE (per-party rows included)
 */
export function diningLayoutForService(state, day, reservations) {
  const pick = pickDiningLayout(state, layoutParties(reservations));
  const pinId = (day && state?.activeDiningByDate?.[day]) || null;
  const pinned = !!pinId && (state?.maps || []).some((m) => m.id === pinId && m.kind === "dining");
  const mapId = pinned ? pinId : pick.mapId;
  const inForce = pick.ranked.find((r) => r.mapId === mapId) || null;
  return {
    mapId,
    name: inForce?.name ?? null,
    pinned,
    autoMapId: pick.mapId,
    autoName: pick.ranked[0]?.name ?? null,
    fit: inForce?.fit ?? null,
    autoFit: pick.fit,
  };
}

/** A floorMaps view whose `activeDiningMapId` IS `mapId` (same object if it already is). */
export const withActiveDiningMap = (state, mapId) =>
  mapId && state && mapId !== state.activeDiningMapId ? { ...state, activeDiningMapId: mapId } : state;

/**
 * The floorMaps view for one service: pinned layout if the day has one, else
 * the best fit for that service's reservations. Same contract as
 * resolveFloorMapsForDay — consumers keep calling getActiveDiningMap.
 */
export const resolveFloorMapsForService = (state, day, reservations) =>
  withActiveDiningMap(state, diningLayoutForService(state, day, reservations).mapId);

/**
 * The layout for a service plus how ONE booking sits in it — what the
 * reservation form and the planner show. `draft` ({ id?, tableIds, guests })
 * replaces the stored booking with the same id (or is added as a new one), so
 * the answer is the room AS IT WOULD BE once the draft is saved.
 */
export function describeServiceLayout(state, reservations, day, session, draft = null) {
  let list = reservationsOfService(reservations, day, session);
  const draftId = draft ? (draft.id ?? "__draft__") : null;
  if (draft) {
    const ids = slotSet(draft.tableIds);
    list = list.filter((r) => r.id !== draftId);
    if (ids.length) {
      list = [...list, {
        id: draftId, date: day, table_id: ids[0],
        data: { guests: draft.guests, tableGroup: ids.length > 1 ? ids : [] },
      }];
    }
  }
  const layout = diningLayoutForService(state, day, list);
  const rowOf = (id) => (layout.fit?.rows || []).find((r) => r.id === id) || null;
  return {
    ...layout, rowOf,
    party: draftId != null ? rowOf(draftId) : null,
    combinations: diningCombinations(state),
  };
}

/**
 * Every multi-table combination the dining layouts offer — what the booking
 * form puts one tap away. Deduplicated by slot set: [{ ids, seats, layouts }]
 * (`seats` is the most any layout gives that combination).
 */
export function diningCombinations(state) {
  const byKey = new Map();
  for (const map of (state?.maps || []).filter((m) => m.kind === "dining")) {
    for (const t of map.tables || []) {
      const ids = slotSet(boardIdsOf(t));
      if (ids.length < 2) continue;
      const key = ids.join(",");
      const seats = (t.seats || []).length;
      const entry = byKey.get(key) || { ids, seats: 0, layouts: [] };
      entry.seats = Math.max(entry.seats, seats);
      if (!entry.layouts.includes(map.name)) entry.layouts.push(map.name);
      byKey.set(key, entry);
    }
  }
  return [...byKey.values()].sort((a, b) => a.ids[0] - b.ids[0] || a.ids.length - b.ids.length);
}

/** Un-pin `day`: the reservations pick its layout again. */
export function clearActiveDiningForDay(state, day) {
  if (!day || !state?.activeDiningByDate || !(day in state.activeDiningByDate)) return state;
  const { [day]: _drop, ...rest } = state.activeDiningByDate;
  return { ...state, activeDiningByDate: rest };
}

// ── layout switch planning ──────────────────────────────────────────────────
// Re-resolve every reservation of the service against the next map and return
// the confirm diff: moves, conflicts (overlapping claims within one service —
// same date + session), NEEDS TABLE rows. Nothing is applied here — the
// caller shows the diff first.
const sameIds = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

export function planLayoutSwitch(nextMap, reservations, tables = null) {
  const rows = (reservations || []).map((r) => {
    const from = reservationTableIds(r.data, r.table_id).slice().sort((a, b) => a - b);
    const { table, match } = resolveReservationTable(nextMap, r.table_id);
    const to = table ? boardIdsOf(table).slice().sort((a, b) => a - b) : null;
    return {
      id: r.id,
      name: r.data?.resName || "",
      date: r.date || null,
      session: resolveReservationSession(r.data),
      from,
      to,
      label: table ? table.label : null,
      match,
      // A SEATED party's move carries live service state (kitchen progress,
      // seat orders) with it — the confirm dialog must say so, not present
      // it as a routine re-label (15.07: the state used to stay behind).
      seated: Array.isArray(tables)
        ? from.some((id) => !!tables.find((t) => Number(t.id) === Number(id))?.active)
        : false,
      status: !to ? "needs_table" : sameIds(from, to) ? "unchanged" : "move",
    };
  });
  // Two parties in the same service (same date AND session) claiming an
  // overlapping slot set is a conflict the switch cannot silently apply.
  // The planning set spans future dates too, so the date must be in the key —
  // without it tonight's T9 collides with next week's T9.
  const claimed = new Map(); // `${date}:${session}:${slot}` → row
  for (const row of rows) {
    if (!row.to) continue;
    for (const slot of row.to) {
      const key = `${row.date}:${row.session}:${slot}`;
      const other = claimed.get(key);
      if (other) { row.status = "conflict"; other.status = "conflict"; }
      else claimed.set(key, row);
    }
  }
  return rows;
}

// A layout switch is activated FOR ONE service — today's. It re-plans every
// upcoming reservation only so the operator can SEE the downstream effect, but
// the switch belongs to today: it may be blocked, and it may move rows, only
// for the CURRENT service day. A future date's needs_table/conflict is a
// warning to resolve before that service runs (against whatever layout is
// active then), never a wall in front of tonight's room — and a future row is
// never rewritten, so tomorrow keeps its own assignments. An undated row is
// treated as current, so a genuinely unresolved row still blocks.
// A row belongs to the service being activated when its date is today's — or
// when the day is UNKNOWN (no serviceDay), in which case every row is treated
// as current so the block stays fully strict rather than silently disarming.
export const isCurrentServiceRow = (row, serviceDay) =>
  !serviceDay || !row?.date || String(row.date) === String(serviceDay);

// The unresolved rows that may actually stop this switch: today's only.
export function layoutSwitchBlockers(rows, serviceDay) {
  return (Array.isArray(rows) ? rows : []).filter(
    (r) => (r.status === "conflict" || r.status === "needs_table") && isCurrentServiceRow(r, serviceDay),
  );
}

// One planned row → the next { table_id, data } for that reservation.
// Only 'move' rows are applied; conflicts/needs_table stay untouched.
export function applyLayoutSwitchRow(row, reservation) {
  if (!row || row.status !== "move" || !row.to) return null;
  return {
    ...reservation,
    table_id: row.to[0],
    data: { ...(reservation.data || {}), tableGroup: row.to.length > 1 ? row.to : [] },
  };
}

// ── seat geometry (kept here so it is pure + testable; FloorMap.jsx renders) ─
// Returns one point per seat ON the table outline, in map units. `out` is the
// unit outward normal so the renderer can offset chair marks off the edge.
//
// Chairs are ALWAYS perfectly distributed — the stored positions only decide
// ORDER (and where a drag re-inserts a seat):
//   · rect: seats sharing a side spread evenly along it (one centers, two at
//     quarter points, three at sixths, …).
//   · round: seats form a perfect ring (2 opposite, 3 at 120°, …); the
//     ring's ROTATION is fitted to the stored angles (circular mean) and
//     snapped to 15° steps, so dragging any chair rotates the whole ring
//     onto a clean compass footing and tables align with each other.
export function seatDisplayPoints(table) {
  const { x, y, w, h } = table;
  const seats = table.seats || [];

  const bySide = { N: [], S: [], W: [], E: [] };
  const roundSeats = [];
  seats.forEach((s, i) => {
    if (s.angle == null) bySide[bySide[s.side] ? s.side : "E"].push({ s, i });
    else roundSeats.push({ s, i });
  });

  const evenOffset = new Map(); // seat array index → distributed offset
  for (const side of Object.keys(bySide)) {
    const row = bySide[side].sort((a, b) => ((a.s.offset ?? 0.5) - (b.s.offset ?? 0.5)) || (a.i - b.i));
    row.forEach((e, rank) => evenOffset.set(e.i, (rank + 0.5) / row.length));
  }

  const evenAngle = new Map(); // seat array index → distributed ring angle
  if (roundSeats.length) {
    const step = 360 / roundSeats.length;
    const ring = roundSeats.sort((a, b) => ((a.s.angle ?? 0) - (b.s.angle ?? 0)) || (a.i - b.i));
    let vx = 0, vy = 0;
    ring.forEach((e, rank) => {
      const off = (((e.s.angle ?? 0) - rank * step) * Math.PI) / 180;
      vx += Math.cos(off); vy += Math.sin(off);
    });
    // Snap the ring to the nearest 15°. The mean direction is rounded to 6dp
    // FIRST because a tie lands on an exact half-step and floating point
    // decides it at random: T9's stored angles (0, 165) average to -7.5°,
    // which atan2 returns as -7.499999999999998, so Math.round tipped the
    // whole ring to -15° and drew both chairs 15° off-axis. Visible on the
    // kitchen minimap (chair BARS carry the tilt) and invisible in the floor
    // editor (numbered DOTS look the same at any angle) — reported 12.08.
    // Quantising first makes an exact tie resolve consistently (half up).
    const meanDeg = Number((Math.atan2(vy, vx) * 180 / Math.PI).toFixed(6));
    const base = Math.round(meanDeg / 15) * 15;
    ring.forEach((e, rank) => evenAngle.set(e.i, (((base + rank * step) % 360) + 360) % 360));
  }

  return seats.map((s, i) => {
    if (s.angle != null) {
      const cx = x + w / 2, cy = y + h / 2, r = Math.min(w, h) / 2;
      const rad = ((evenAngle.get(i) ?? s.angle) * Math.PI) / 180;
      const ox = Math.sin(rad), oy = -Math.cos(rad);
      return { no: s.no, confirm: !!s.confirm, x: cx + r * ox, y: cy + r * oy, out: { x: ox, y: oy } };
    }
    const t = evenOffset.get(i) ?? 0.5;
    switch (s.side) {
      case "N": return { no: s.no, confirm: !!s.confirm, x: x + t * w, y, out: { x: 0, y: -1 } };
      case "S": return { no: s.no, confirm: !!s.confirm, x: x + t * w, y: y + h, out: { x: 0, y: 1 } };
      case "W": return { no: s.no, confirm: !!s.confirm, x, y: y + t * h, out: { x: -1, y: 0 } };
      case "E": default: return { no: s.no, confirm: !!s.confirm, x: x + w, y: y + t * h, out: { x: 1, y: 0 } };
    }
  });
}

// ── SEATS mode renumbering ───────────────────────────────────────────────────
// Tap chair marks in sequence to number them; numbers commit only when every
// seat has been tapped (tapping the first chair again restarts — the caller
// resets its sequence). Partial sequences return a preview with untapped
// seats blanked so the editor shows progress honestly.
export function assignSeatNumbers(seats, tappedIndices) {
  const order = [];
  for (const i of tappedIndices || []) {
    if (Number.isInteger(i) && i >= 0 && i < (seats || []).length && !order.includes(i)) order.push(i);
  }
  const complete = order.length === (seats || []).length && order.length > 0;
  const next = (seats || []).map((s, i) => {
    const at = order.indexOf(i);
    if (at === -1) return complete ? s : { ...s, no: null };
    const { confirm, ...rest } = s;
    return { ...rest, no: at + 1 }; // an explicit renumber clears the CONFIRM marker
  });
  return { seats: next, complete };
}

// ── geometry editor ops ─────────────────────────────────────────────────────
// Every mutation the floor editor can make, as a pure (state → state)
// function. Invalid input returns the SAME state object so callers can skip
// a persist with a cheap identity check. All writes still flow through
// updateFloorMaps → stateStore; nothing here touches storage.

const patchMaps = (state, mapId, fn) => {
  const map = state.maps.find((m) => m.id === mapId);
  if (!map) return state;
  const next = fn(map);
  return next === map ? state : { ...state, maps: state.maps.map((m) => (m.id === mapId ? next : m)) };
};

const patchTable = (state, mapId, label, fn) =>
  patchMaps(state, mapId, (map) => {
    const table = map.tables.find((t) => t.label === label);
    if (!table) return map;
    const next = fn(table, map);
    return next === table ? map : { ...map, tables: map.tables.map((t) => (t.label === label ? next : t)) };
  });

const snapUnit = (v) => Math.round(Number(v) || 0);
const clampTablePos = (t) => ({
  ...t,
  x: Math.min(Math.max(t.x, 0), MAP_W - t.w),
  y: Math.min(Math.max(t.y, 0), MAP_H - t.h),
});

// Magnetic alignment: a dropped table pulls its edges level with any other
// table's edges within reach, per axis — "exactly the same" placement without
// pixel-precise dragging. Edges only (not centers), so positions stay on the
// integer grid. Besides edge-alignment, it also offers CHAIR-CLEARANCE stops:
// positions exactly one chair band (7 units) off a neighbour's edge, so two
// tables dropped near each other land with room for both tables' chairs
// instead of overlapping them.
const MAGNET = 1.5;
// Wide enough for two FACING chair rows with stacked note pills (each ~5
// units deep) plus a sliver of aisle.
const CHAIR_CLEARANCE = 11;
const magnetAxis = (pos, size, others) => {
  let best = null;
  for (const o of others) {
    for (const target of [o.p, o.p + o.s, o.p - CHAIR_CLEARANCE, o.p + o.s + CHAIR_CLEARANCE]) {
      for (const mine of [0, size]) {
        const d = target - (pos + mine);
        if (Math.abs(d) <= MAGNET && (best == null || Math.abs(d) < Math.abs(best))) best = d;
      }
    }
  }
  return best == null ? pos : pos + best;
};

export const moveTable = (state, mapId, label, x, y) =>
  patchTable(state, mapId, label, (t, map) => {
    const others = map.tables.filter((o) => o.label !== label);
    return clampTablePos({
      ...t,
      x: magnetAxis(snapUnit(x), t.w, others.map((o) => ({ p: o.x, s: o.w }))),
      y: magnetAxis(snapUnit(y), t.h, others.map((o) => ({ p: o.y, s: o.h }))),
    });
  });

const MIN_SIDE = 4;
export const resizeTable = (state, mapId, label, w, h) =>
  patchTable(state, mapId, label, (t) => clampTablePos({
    ...t,
    w: Math.min(Math.max(snapUnit(w), MIN_SIDE), MAP_W),
    h: Math.min(Math.max(snapUnit(h), MIN_SIDE), MAP_H),
  }));

// Rotate = swap w/h (the mockup's ⟳). Position re-clamps so a rotation near
// an edge can't push the table off the sheet.
export const rotateTable = (state, mapId, label) =>
  patchTable(state, mapId, label, (t) => clampTablePos({ ...t, w: t.h, h: t.w }));

export const setTableShape = (state, mapId, label, shape) =>
  shape === "rect" || shape === "round"
    ? patchTable(state, mapId, label, (t) => ({ ...t, shape }))
    : state;

// Labels are the identity every other structure points at (statuses, merge
// members, the renumber flow) — a rename must stay non-empty and unique in
// its map. Strips keyed by the old label simply orphan (sanitizer-tolerated).
// Uniqueness includes MERGE MEMBERS (same rule as addTable): renaming a
// table to "T2" beside the T2-3 merge would win the exact-label reservation
// resolution and silently shadow the merge — every slot-2 booking would
// resolve to the renamed table (wrong seats, wrong SET tile, wrong cap).
export function renameTable(state, mapId, label, nextLabel) {
  const clean = String(nextLabel || "").trim().toUpperCase();
  if (!clean || clean === label) return state;
  return patchMaps(state, mapId, (map) =>
    map.tables.some((t) => t.label === clean
      || (t.label !== label && Array.isArray(t.members) && t.members.includes(clean)))
      ? map
      : { ...map, tables: map.tables.map((t) => (t.label === label ? { ...t, label: clean } : t)) });
}

const uniqueLabel = (map, base) => {
  let candidate = base;
  while (map.tables.some((t) => t.label === candidate)) candidate += "'";
  return candidate;
};

// Duplicate keeps geometry + seats but DROPS boardIds/members: a copy that
// inherited slot claims would collide with its source in the same map, and
// merges are explicit by design. Djan re-claims slots via the inspector.
export const duplicateTable = (state, mapId, label) =>
  patchMaps(state, mapId, (map) => {
    const src = map.tables.find((t) => t.label === label);
    if (!src) return map;
    const { boardIds, members, ...rest } = src;
    const copy = clampTablePos({
      ...rest,
      label: uniqueLabel(map, src.label),
      x: src.x + 3, y: src.y + 3,
      seats: (src.seats || []).map((s) => ({ ...s })),
    });
    return { ...map, tables: [...map.tables, copy] };
  });

// New tables take the first free T-number. "Free" also excludes merge
// members: a plain T2 next to the T2-3 merge would win the exact-match
// resolution for reservations on slot 2 and silently shadow the merge.
export const addTable = (state, mapId) =>
  patchMaps(state, mapId, (map) => {
    const taken = (label) =>
      map.tables.some((t) => t.label === label || (Array.isArray(t.members) && t.members.includes(label)));
    let n = 1;
    while (taken(`T${n}`)) n++;
    const t = clampTablePos({
      label: `T${n}`, shape: "rect", x: 44, y: 40, w: 12, h: 9,
      seats: [{ no: 1, side: "W", offset: 0.5 }, { no: 2, side: "E", offset: 0.5 }],
    });
    return { ...map, tables: [...map.tables, t] };
  });

export const deleteTable = (state, mapId, label) =>
  patchMaps(state, mapId, (map) =>
    map.tables.some((t) => t.label === label)
      ? { ...map, tables: map.tables.filter((t) => t.label !== label) }
      : map);

// ── seat editor ops ─────────────────────────────────────────────────────────

// New seats land on a rotating default edge/angle and take the next number —
// explicitly placed, so no CONFIRM marker. Djan drags them into place.
const SEAT_SIDES = ["N", "S", "W", "E"];
export const addSeat = (state, mapId, label) =>
  patchTable(state, mapId, label, (t) => {
    const seats = t.seats || [];
    const no = seats.length + 1;
    const seat = t.shape === "round"
      ? { no, angle: (seats.length * 90) % 360 }
      : { no, side: SEAT_SIDES[seats.length % SEAT_SIDES.length], offset: 0.5 };
    return { ...t, seats: [...seats, seat] };
  });

// Removing a seat compacts the numbering (1..n in the surviving seats' order)
// so the restriction selector's cap and the house numbers stay contiguous.
export const removeSeat = (state, mapId, label, index) =>
  patchTable(state, mapId, label, (t) => {
    const seats = t.seats || [];
    const at = index == null ? seats.length - 1 : index;
    if (at < 0 || at >= seats.length) return t;
    const kept = seats.filter((_, i) => i !== at);
    const order = kept.map((s, i) => ({ s, i })).sort((a, b) => (a.s.no ?? 99) - (b.s.no ?? 99));
    const renumbered = kept.slice();
    order.forEach(({ i }, rank) => { renumbered[i] = { ...kept[i], no: rank + 1 }; });
    return { ...t, seats: renumbered };
  });

// Drag a seat along the table outline. Rect: nearest side + offset along it;
// round: compass angle (0 = N, clockwise — the inverse of seatDisplayPoints).
// Number and CONFIRM marker travel with the seat — moving is not renumbering.
//
// Magnetic: offsets pull onto the canonical house stops (0.22 corner / 0.5
// middle / 0.78 corner) and otherwise land on a 0.05 grid; round-table angles
// land on 15° steps (compass points are multiples). Identical seat layouts
// across tables without pixel-precise dragging.
const SEAT_STOPS = [0.22, 0.5, 0.78];
const magnetOffset = (raw) => {
  for (const stop of SEAT_STOPS) {
    if (Math.abs(raw - stop) <= 0.06) return stop;
  }
  return Math.round(raw * 20) / 20;
};

export const moveSeat = (state, mapId, label, index, point) =>
  patchTable(state, mapId, label, (t) => {
    const seats = t.seats || [];
    const seat = seats[index];
    if (!seat || !point) return t;
    const [px, py] = [Number(point.x), Number(point.y)];
    if (!Number.isFinite(px) || !Number.isFinite(py)) return t;
    let placed;
    if (t.shape === "round") {
      const cx = t.x + t.w / 2, cy = t.y + t.h / 2;
      const angle = (Math.atan2(px - cx, -(py - cy)) * 180 / Math.PI + 360) % 360;
      const { side, offset, ...rest } = seat;
      placed = { ...rest, angle: Math.round(angle / 15) * 15 % 360 };
    } else {
      const fx = Math.min(Math.max((px - t.x) / t.w, 0), 1);
      const fy = Math.min(Math.max((py - t.y) / t.h, 0), 1);
      const edges = [
        { side: "N", d: Math.abs(py - t.y), offset: fx },
        { side: "S", d: Math.abs(py - (t.y + t.h)), offset: fx },
        { side: "W", d: Math.abs(px - t.x), offset: fy },
        { side: "E", d: Math.abs(px - (t.x + t.w)), offset: fy },
      ].sort((a, b) => a.d - b.d);
      const { angle, ...rest } = seat;
      placed = { ...rest, side: edges[0].side, offset: magnetOffset(edges[0].offset) };
    }
    return { ...t, seats: seats.map((s, i) => (i === index ? placed : s)) };
  });

// ── merge editor ops ────────────────────────────────────────────────────────
// members = which physical tables form this logical table; boardIds = which
// board slots it claims. Claims stay EXPLICIT per table, never derived from
// members — see the Layout-B T6-7/T7 note at the top of this file.

export const setTableMembers = (state, mapId, label, members) =>
  patchTable(state, mapId, label, (t) => {
    const clean = [...new Set((members || []).map((m) => String(m).trim().toUpperCase()).filter(Boolean))];
    // a single member is a merge under construction — the inspector chips
    // toggle one label per tap, so refusing <2 made merges impossible to
    // build from the UI; only an empty list clears the merge
    if (!clean.length) { const { members: _drop, ...rest } = t; return rest; }
    return { ...t, members: clean };
  });

export const setTableBoardIds = (state, mapId, label, boardIds) =>
  patchTable(state, mapId, label, (t) => ({
    ...t,
    boardIds: [...new Set((boardIds || []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 999))]
      .sort((a, b) => a - b),
  }));

// ── SHEET layer: walls / doors / zones / planters ───────────────────────────
// Pure geometry + editor ops for the architecture layer. Walls are polylines
// (closed = a room); openings are cut INTO a wall segment (position t along
// the segment, width in map units) and render as a door leaf + swing arc or
// as a plain passage with jamb ticks. Zones are hatched stamps, planters are
// circles. Everything lives under each map's `sheet` key.

const arr = (x) => (Array.isArray(x) ? x : []);
// Tolerant accessor — stored sheets may be absent or partial.
export const sheetOf = (map) => {
  const s = (map && typeof map.sheet === "object" && map.sheet) || {};
  return { walls: arr(s.walls), openings: arr(s.openings), zones: arr(s.zones), planters: arr(s.planters) };
};

const patchSheet = (state, mapId, fn) =>
  patchMaps(state, mapId, (m) => {
    const sheet = fn(sheetOf(m));
    return sheet ? { ...m, sheet } : m;
  });

const nextSheetId = (items, prefix) => {
  let n = 1;
  for (const it of items) {
    const m = String(it.id || "").match(new RegExp(`^${prefix}(\\d+)$`));
    if (m) n = Math.max(n, Number(m[1]) + 1);
  }
  return `${prefix}${n}`;
};

const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

export const wallSegments = (wall) => {
  const pts = arr(wall?.pts);
  const out = [];
  const m = wall?.closed ? pts.length : pts.length - 1;
  for (let i = 0; i < m; i++) out.push({ p1: pts[i], p2: pts[(i + 1) % pts.length], i });
  return out;
};

// Closest point on a segment → { d, t, pt }.
export function nearestOnSegment(p, p1, p2) {
  const vx = p2[0] - p1[0], vy = p2[1] - p1[1];
  const L2 = vx * vx + vy * vy || 1;
  let t = ((p[0] - p1[0]) * vx + (p[1] - p1[1]) * vy) / L2;
  t = Math.max(0, Math.min(1, t));
  const pt = [p1[0] + vx * t, p1[1] + vy * t];
  return { d: dist(p, pt), t, pt };
}

// Everything the renderer needs for one opening: gap endpoints A/B, hinge
// point, leaf end, arc sweep, center, and the segment's unit normal.
export function doorGeometry(o, walls) {
  const wall = arr(walls).find((w) => w.id === o.wallId);
  if (!wall) return null;
  const seg = wallSegments(wall)[o.seg];
  if (!seg) return null;
  const { p1, p2 } = seg;
  const L = dist(p1, p2);
  if (!L) return null;
  const dir = [(p2[0] - p1[0]) / L, (p2[1] - p1[1]) / L];
  const n0 = [-dir[1], dir[0]];
  const nrm = [n0[0] * (o.swing || 1), n0[1] * (o.swing || 1)];
  const gs = o.t * L - o.width / 2, ge = o.t * L + o.width / 2;
  const A = [p1[0] + dir[0] * gs, p1[1] + dir[1] * gs];
  const B = [p1[0] + dir[0] * ge, p1[1] + dir[1] * ge];
  const h = o.hinge ? B : A;
  const j = o.hinge ? A : B;
  const leafEnd = [h[0] + nrm[0] * o.width, h[1] + nrm[1] * o.width];
  const cross = (j[0] - h[0]) * (leafEnd[1] - h[1]) - (j[1] - h[1]) * (leafEnd[0] - h[0]);
  return { A, B, h, j, leafEnd, sweep: cross < 0 ? 0 : 1, center: [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], n0 };
}

// One wall segment minus its openings → the solid runs to draw, as [a, b]
// distances along the segment.
export function segmentRuns(wall, segIndex, openings, segLength) {
  const ops = arr(openings)
    .filter((o) => o.wallId === wall.id && o.seg === segIndex)
    .sort((a, b) => a.t - b.t);
  let cur = 0;
  const runs = [];
  for (const o of ops) {
    const gs = Math.max(0, o.t * segLength - o.width / 2);
    const ge = Math.min(segLength, o.t * segLength + o.width / 2);
    runs.push([cur, gs]);
    cur = ge;
  }
  runs.push([cur, segLength]);
  return runs.filter(([a, b]) => b - a > 0.3);
}

const snapPt = ([x, y]) => [
  Math.min(Math.max(snapUnit(x), 0), MAP_W),
  Math.min(Math.max(snapUnit(y), 0), MAP_H),
];

export const addWall = (state, mapId, pts, closed) =>
  patchSheet(state, mapId, (sheet) => {
    const clean = arr(pts).map(snapPt);
    if (clean.length < (closed ? 3 : 2)) return null;
    return {
      ...sheet,
      walls: [...sheet.walls, { id: nextSheetId(sheet.walls, "w"), pts: clean, closed: !!closed, dashed: false }],
    };
  });

export const setWallDashed = (state, mapId, wallId, dashed) =>
  patchSheet(state, mapId, (sheet) => ({
    ...sheet,
    walls: sheet.walls.map((w) => (w.id === wallId ? { ...w, dashed: !!dashed } : w)),
  }));

// Deleting a wall takes its openings with it — an opening without its wall
// is unrenderable.
export const deleteWall = (state, mapId, wallId) =>
  patchSheet(state, mapId, (sheet) => ({
    ...sheet,
    walls: sheet.walls.filter((w) => w.id !== wallId),
    openings: sheet.openings.filter((o) => o.wallId !== wallId),
  }));

const DOOR_MIN = 6, DOOR_MAX = 30, DOOR_DEFAULT = 10;
const clampDoorT = (t, width, L) => {
  const margin = (width / 2 + 1) / L;
  return Math.min(Math.max(t, margin), 1 - margin);
};

// Cut an opening into the wall segment nearest the tapped point (within 6
// units). Same-state return = "tap closer to a wall".
export const addDoorAt = (state, mapId, point) =>
  patchSheet(state, mapId, (sheet) => {
    const p = [point.x, point.y];
    let best = null;
    for (const w of sheet.walls) {
      for (const { p1, p2, i } of wallSegments(w)) {
        const r = nearestOnSegment(p, p1, p2);
        if (r.d < 6 && (!best || r.d < best.d)) best = { ...r, wallId: w.id, seg: i, L: dist(p1, p2) };
      }
    }
    if (!best || best.L < DOOR_MIN + 2) return null;
    const width = Math.min(DOOR_DEFAULT, best.L - 2);
    return {
      ...sheet,
      openings: [...sheet.openings, {
        id: nextSheetId(sheet.openings, "o"),
        wallId: best.wallId, seg: best.seg,
        t: clampDoorT(best.t, width, best.L),
        width, kind: "door", swing: 1, hinge: 1,
      }],
    };
  });

export const patchOpening = (state, mapId, id, patch) =>
  patchSheet(state, mapId, (sheet) => ({
    ...sheet,
    openings: sheet.openings.map((o) => {
      if (o.id !== id) return o;
      const next = { ...o, ...patch };
      next.width = Math.min(Math.max(Number(next.width) || DOOR_DEFAULT, DOOR_MIN), DOOR_MAX);
      next.kind = next.kind === "pass" ? "pass" : "door";
      next.swing = next.swing === -1 ? -1 : 1;
      next.hinge = next.hinge ? 1 : 0;
      const wall = sheet.walls.find((w) => w.id === next.wallId);
      const seg = wall && wallSegments(wall)[next.seg];
      if (seg) next.t = clampDoorT(next.t, next.width, dist(seg.p1, seg.p2));
      return next;
    }),
  }));

export const deleteOpening = (state, mapId, id) =>
  patchSheet(state, mapId, (sheet) => ({ ...sheet, openings: sheet.openings.filter((o) => o.id !== id) }));

export const addZoneAt = (state, mapId, point) =>
  patchSheet(state, mapId, (sheet) => ({
    ...sheet,
    zones: [...sheet.zones, {
      id: nextSheetId(sheet.zones, "z"),
      x: snapPt([point.x - 13, 0])[0], y: snapPt([0, point.y - 8])[1],
      w: 26, h: 16, label: "ZONE",
    }],
  }));

export const patchZone = (state, mapId, id, patch) =>
  patchSheet(state, mapId, (sheet) => ({
    ...sheet,
    zones: sheet.zones.map((z) => {
      if (z.id !== id) return z;
      const next = { ...z, ...patch };
      if (patch.label != null) next.label = String(patch.label).trim().toUpperCase();
      next.w = Math.min(Math.max(snapUnit(next.w), 8), MAP_W);
      next.h = Math.min(Math.max(snapUnit(next.h), 5), MAP_H);
      next.x = Math.min(Math.max(snapUnit(next.x), 0), MAP_W - next.w);
      next.y = Math.min(Math.max(snapUnit(next.y), 0), MAP_H - next.h);
      return next;
    }),
  }));

export const deleteZone = (state, mapId, id) =>
  patchSheet(state, mapId, (sheet) => ({ ...sheet, zones: sheet.zones.filter((z) => z.id !== id) }));

export const addPlanterAt = (state, mapId, point) =>
  patchSheet(state, mapId, (sheet) => {
    const [x, y] = snapPt([point.x, point.y]);
    return { ...sheet, planters: [...sheet.planters, { id: nextSheetId(sheet.planters, "p"), x, y, r: 3 }] };
  });

export const patchPlanter = (state, mapId, id, patch) =>
  patchSheet(state, mapId, (sheet) => ({
    ...sheet,
    planters: sheet.planters.map((p) => {
      if (p.id !== id) return p;
      const next = { ...p, ...patch };
      next.r = Math.min(Math.max(Number(next.r) || 3, 1.5), 8);
      const [x, y] = snapPt([next.x, next.y]);
      return { ...next, x, y };
    }),
  }));

export const deletePlanter = (state, mapId, id) =>
  patchSheet(state, mapId, (sheet) => ({ ...sheet, planters: sheet.planters.filter((p) => p.id !== id) }));

// MOVE-tool tap → what did it land on. Doors win (small, on walls), then
// planters, zones, walls — the mockup's precedence.
export function hitTestSheet(sheet, point) {
  const p = [point.x, point.y];
  for (const o of sheet.openings) {
    const g = doorGeometry(o, sheet.walls);
    if (g && dist(p, g.center) < 5) return { kind: "door", id: o.id };
  }
  for (const pl of sheet.planters) {
    if (dist(p, [pl.x, pl.y]) < pl.r + 1.5) return { kind: "planter", id: pl.id };
  }
  for (const z of sheet.zones) {
    if (p[0] >= z.x && p[0] <= z.x + z.w && p[1] >= z.y && p[1] <= z.y + z.h) return { kind: "zone", id: z.id };
  }
  for (const w of sheet.walls) {
    for (const { p1, p2 } of wallSegments(w)) {
      if (nearestOnSegment(p, p1, p2).d < 2) return { kind: "wall", id: w.id };
    }
  }
  return null;
}

// ── MIRROR view transform ───────────────────────────────────────────────────
// A station's tablet can stand facing AGAINST the map's drawn orientation, so
// the floor reads flipped from where you hold it. Which way depends on the
// station, so BOTH axes are selectable (per Djan, 27.08): `upDown` reflects
// top↔bottom (what's near you draws at the far edge), `leftRight` reflects
// left↔right, and both together are the 180° turn. A pure reflection of the
// GEOMETRY applied at RENDER time: identity does not flip. Labels, boardIds,
// members and seat NUMBERS ride along untouched, so every identity-keyed
// structure (SET strips, seat swaps, reservations, the dock) behaves exactly
// the same on a mirrored floor — and text stays readable because the DATA
// reflects, never the SVG. Stored maps are never mirrored; the preference is
// per device by nature (it describes one tablet's physical disposition) and
// lives with the caller. No axes → the same map object back.
export function mirrorFloorMap(map, { upDown = false, leftRight = false } = {}) {
  if (!map || (!upDown && !leftRight)) return map;
  const mx = (x, w = 0) => (leftRight ? MAP_W - x - w : x);
  const my = (y, h = 0) => (upDown ? MAP_H - y - h : y);
  // Offsets quantise to 6dp (same trick as the ring snap in
  // seatDisplayPoints) so mirroring twice restores them EXACTLY — 1-0.78
  // alone lands a hair off 0.22 in floating point.
  const flipOffset = (t) => Number((1 - (t ?? 0.5)).toFixed(6));
  const seat = (s) => {
    if (s.angle != null) {
      // angle 0 = N, clockwise: top↔bottom is 180 − a, left↔right is −a,
      // composed in that order — both together lands on a + 180 (the turn)
      let a = s.angle;
      if (upDown) a = 180 - a;
      if (leftRight) a = -a;
      return { ...s, angle: ((a % 360) + 360) % 360 };
    }
    const onNS = s.side === "N" || s.side === "S";
    // the axis ALONG the seat's edge reflects the offset; the axis ACROSS
    // it swaps the side (N/S edges run along x, W/E edges along y)
    const side = onNS
      ? (upDown ? (s.side === "N" ? "S" : "N") : s.side)
      : (leftRight ? (s.side === "W" ? "E" : "W") : s.side);
    const flip = onNS ? leftRight : upDown;
    return { ...s, side, offset: flip ? flipOffset(s.offset) : s.offset ?? 0.5 };
  };
  const sheet = sheetOf(map);
  // ONE reflection reverses orientation, so the door leaf's computed normal
  // negates and the swing must flip to keep opening into the room; both
  // reflections together are a rotation — orientation survives, swing stays.
  const flipSwing = upDown !== leftRight;
  return {
    ...map,
    tables: (map.tables || []).map((t) => ({
      ...t,
      x: mx(t.x, t.w),
      y: my(t.y, t.h),
      seats: (t.seats || []).map(seat),
    })),
    sheet: {
      walls: sheet.walls.map((w) => ({ ...w, pts: arr(w.pts).map(([x, y]) => [mx(x), my(y)]) })),
      // Openings keep seg + t: reflection is affine, so "t along the
      // segment" lands on the reflected point by itself.
      openings: sheet.openings.map((o) =>
        flipSwing ? { ...o, swing: (o.swing || 1) === -1 ? 1 : -1 } : { ...o }),
      zones: sheet.zones.map((z) => ({ ...z, x: mx(z.x, z.w), y: my(z.y, z.h) })),
      planters: sheet.planters.map((p) => ({ ...p, x: mx(p.x), y: my(p.y) })),
    },
  };
}

// ── map ops ─────────────────────────────────────────────────────────────────

const uniqueMapId = (state, base) => {
  let id = base, n = 2;
  while (state.maps.some((m) => m.id === id)) id = `${base}_${n++}`;
  return id;
};
const uniqueMapName = (state, base) => {
  let name = base, n = 2;
  while (state.maps.some((m) => m.name === name)) name = `${base} ${n++}`;
  return name;
};

export function addMap(state, kind) {
  const k = kind === "terrace" ? "terrace" : "dining";
  return {
    ...state,
    maps: [...state.maps, {
      id: uniqueMapId(state, `${k}_new`),
      kind: k,
      name: uniqueMapName(state, k === "terrace" ? "NEW TERRACE" : "NEW LAYOUT"),
      tables: [],
      sheet: emptySheet(),
    }],
  };
}

export function renameMap(state, mapId, name) {
  const clean = String(name || "").trim().toUpperCase();
  if (!clean) return state;
  return patchMaps(state, mapId, (m) => ({ ...m, name: clean }));
}

// Duplicating a dining layout is how "LAYOUT C" nights are created: deep copy
// of every table (seats included) under a fresh id + "<NAME> COPY".
export function duplicateMap(state, mapId) {
  const src = state.maps.find((m) => m.id === mapId);
  if (!src) return state;
  const srcSheet = sheetOf(src);
  const copy = {
    ...src,
    id: uniqueMapId(state, `${src.id}_copy`),
    name: uniqueMapName(state, `${src.name} COPY`),
    tables: src.tables.map((t) => ({ ...t, seats: (t.seats || []).map((s) => ({ ...s })) })),
    sheet: {
      walls: srcSheet.walls.map((w) => ({ ...w, pts: w.pts.map((p) => [...p]) })),
      openings: srcSheet.openings.map((o) => ({ ...o })),
      zones: srcSheet.zones.map((z) => ({ ...z })),
      planters: srcSheet.planters.map((p) => ({ ...p })),
    },
  };
  return { ...state, maps: [...state.maps, copy] };
}

// Guards: the last map of a kind is undeletable (the room can't vanish);
// deleting the active dining map falls back to another dining map.
export function deleteMap(state, mapId) {
  const map = state.maps.find((m) => m.id === mapId);
  if (!map) return state;
  if (state.maps.filter((m) => m.kind === map.kind).length <= 1) return state;
  const maps = state.maps.filter((m) => m.id !== mapId);
  const activeDiningMapId = state.activeDiningMapId === mapId
    ? maps.find((m) => m.kind === "dining").id
    : state.activeDiningMapId;
  return { ...state, maps, activeDiningMapId };
}

export const hasDefaultGeometry = (mapId) =>
  buildDefaultFloorMaps().maps.some((m) => m.id === mapId);

// RESET TO DEFAULTS: replaces ONLY this map's tables + sheet from the seed,
// keeping every other map (including user-created ones) intact. Stamps the
// blob's geometryVersion current — the banner is a nudge toward the newest
// seeds, not a per-map ledger, so one conscious reset acknowledges them.
export function resetMapToDefaults(state, mapId) {
  const seed = buildDefaultFloorMaps().maps.find((m) => m.id === mapId);
  if (!seed) return state;
  const next = patchMaps(state, mapId, (m) => ({ ...m, tables: seed.tables, sheet: seed.sheet || emptySheet() }));
  return next === state ? state : { ...next, geometryVersion: GEOMETRY_VERSION };
}

// ── floor status (SET markers) ──────────────────────────────────────────────
// One settings row for every map's hands-call markers:
//   floor_status_v1 = { [mapId]: { [label]: 'SET' } }
// Keyed per map per spec — dining layouts don't share markers across a switch
// (layout switches are pre-service). DIRTY was removed per Djan; stored
// DIRTY values from older builds sanitize away on load.

const STATUS_VALUES = ["SET"];

export function sanitizeFloorStatus(state) {
  if (!state || typeof state !== "object") return {};
  const out = {};
  for (const [mapId, byLabel] of Object.entries(state)) {
    if (!byLabel || typeof byLabel !== "object") continue;
    const clean = {};
    for (const [label, val] of Object.entries(byLabel)) {
      if (STATUS_VALUES.includes(val)) clean[label] = val;
    }
    if (Object.keys(clean).length) out[mapId] = clean;
  }
  return out;
}

export const floorStatusOf = (status, mapId, label) =>
  STATUS_VALUES.includes(status?.[mapId]?.[label]) ? status[mapId][label] : null;

// Strips are keyed [mapId][label]; the geometry ops (rename/delete) stay
// deliberately strip-blind, and addTable RE-MINTS freed labels (first free
// T${n}) — so a stale strip on a reused label showed a SET the table never
// earned, and sendableIds forwarded it to the kitchen as a phantom SET.
// Prune every strip whose map or label no longer exists in the maps state.
export function pruneFloorStatus(status, mapsState) {
  const clean = sanitizeFloorStatus(status);
  const out = {};
  for (const [mapId, byLabel] of Object.entries(clean)) {
    const map = (mapsState?.maps || []).find(m => m.id === mapId);
    if (!map) continue;
    const labels = new Set((map.tables || []).map(t => t.label));
    const kept = Object.fromEntries(Object.entries(byLabel).filter(([l]) => labels.has(l)));
    if (Object.keys(kept).length) out[mapId] = kept;
  }
  return out;
}

export function setFloorStatus(status, mapId, label, val) {
  if (!mapId || !label) return sanitizeFloorStatus(status);
  const clean = sanitizeFloorStatus(status);
  const byLabel = { ...(clean[mapId] || {}) };
  if (val) byLabel[label] = val; else delete byLabel[label];
  if (Object.keys(byLabel).length) return { ...clean, [mapId]: byLabel };
  const { [mapId]: _drop, ...rest } = clean;
  return rest;
}

// Tap = SET toggle.
export function cycleFloorStatus(status, mapId, label) {
  const cur = floorStatusOf(status, mapId, label);
  return setFloorStatus(status, mapId, label, cur ? null : "SET");
}

// Rename follow-through: the maps blob renames the table, but the SET strip
// is keyed by the OLD label — without this it was pruned away on the edit
// (a live hands-call silently lost mid-service, 15.07 audit). Move it.
export const renameFloorStatusLabel = (status, mapId, from, to) => {
  const s = sanitizeFloorStatus(status);
  const strip = s?.[mapId]?.[from];
  if (!strip || !to || from === to) return s;
  const mapStrips = { ...s[mapId] };
  delete mapStrips[from];
  mapStrips[to] = strip;
  return { ...s, [mapId]: mapStrips };
};

// The dining layout can now change DURING a service (a table joined to a
// party re-picks the room). Strips are keyed per map, so without this every
// pending hands-call would vanish from the floor the moment the layout moved.
// A strip follows its table to the next layout when that layout has the SAME
// table — same claimed slots, whatever its label. Strips on tables the next
// layout doesn't have stay where they are (they still clear with their course
// on every map, and reappear untouched if the room moves back).
export function carryFloorStatus(status, fromMap, toMap) {
  const clean = sanitizeFloorStatus(status);
  if (!fromMap || !toMap || fromMap.id === toMap.id) return clean;
  let next = clean;
  for (const [label, val] of Object.entries(clean[fromMap.id] || {})) {
    const key = slotKey(boardIdsOf(findMapTable(fromMap, label)));
    if (!key) continue;
    const twin = (toMap.tables || []).find((t) => slotKey(boardIdsOf(t)) === key);
    if (!twin) continue;
    next = setFloorStatus(setFloorStatus(next, fromMap.id, label, null), toMap.id, twin.label, val);
  }
  return next;
}

// A SET strip announces ONE course — when that course goes out the marker is
// done and must drop by itself (strips used to persist until someone un-tapped
// them, even across services). Given the board-table ids whose courseReady
// just resolved (the whole tableGroup for merges), clear their strips on every
// map: dining tiles match through boardIds, terrace tiles through the party's
// reservation (the day's terrace occupancy).
export function clearStripsForBoardGroup(status, mapsState, reservations, ids) {
  const groupIds = new Set((ids || []).map(Number));
  let next = sanitizeFloorStatus(status);
  if (!groupIds.size) return next;
  const occ = terraceOccupancy(reservations);
  for (const m of mapsState?.maps || []) {
    for (const t of m.tables || []) {
      if (!floorStatusOf(next, m.id, t.label)) continue;
      const match = m.kind === "terrace"
        ? (() => {
            const r = occ[t.label];
            if (!r) return false;
            const grp = Array.isArray(r.data?.tableGroup) ? r.data.tableGroup.map(Number) : [];
            const rIds = grp.length > 1 ? grp : [Number(r.table_id)];
            return rIds.some((id) => groupIds.has(id));
          })()
        : boardIdsOf(t).some((id) => groupIds.has(Number(id)));
      if (match) next = setFloorStatus(next, m.id, t.label, null);
    }
  }
  return next;
}

// ── ticker counts ───────────────────────────────────────────────────────────
// Pure aggregation for the strip above the canvas: COVERS · SEATED · RES ·
// SET n. `entries` is the visible map's per-table presentation (status, pax,
// strip) — derivation stays with the caller, counting here.
export function mapTicker(entries) {
  const t = { covers: 0, seated: 0, reserved: 0, set: 0 };
  for (const e of entries || []) {
    if (!e) continue;
    if (e.status === "occupied") { t.seated++; t.covers += Number(e.pax) || 0; }
    if (e.status === "reserved") t.reserved++;
    if (e.strip === "SET") t.set++;
  }
  return t;
}

// ── terrace occupancy ───────────────────────────────────────────────────────
// Terrace labels are physical waiting-area positions, not dining-board ids;
// their occupancy is derived from the day's reservations.
export function terraceOccupancy(reservations) {
  const byLabel = {};
  for (const r of reservations || []) {
    const d = r.data || {};
    if ((d.visit_state || "booked") === "terrace" && d.terrace_table) byLabel[d.terrace_table] = r;
  }
  return byLabel;
}
