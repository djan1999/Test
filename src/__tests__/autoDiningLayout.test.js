// ── The reservations pick the dining layout ──────────────────────────────────
// Per Djan (08.12): "if I have a layout that has the 1-2-3 combination and a
// party of 6 is booked on 1-2-3, it automatically selects that layout and
// uses it". The service's room is derived from its bookings — every view
// (floor, kitchen, minimap, seat caps) then follows it.
import { describe, it, expect } from "vitest";
import {
  buildDefaultFloorMaps, duplicateMap, boardIdsOf, resolveReservationTable,
  resolvePartyTable, layoutParties, scoreDiningLayout, pickDiningLayout,
  diningLayoutForService, resolveFloorMapsForService, describeServiceLayout,
  reservationsOfService, clearActiveDiningForDay, setActiveDiningForDay,
  getActiveDiningMap, carryFloorStatus, setFloorStatus, floorStatusOf,
  diningCombinations, isPerfectFit, sanitizeFloorMaps,
} from "../utils/floorMaps.js";

const DAY = "2026-12-08";
const res = (id, ids, guests = 2, extra = {}) => ({
  id, date: DAY, table_id: ids[0],
  data: { guests, service_session: "dinner", tableGroup: ids.length > 1 ? ids : [], resName: id, ...extra },
});

// LAYOUT C: a copy of A where T1, T2-3 are pushed into one six-top "T1-2-3".
const withLayoutC = () => {
  const base = buildDefaultFloorMaps();
  const dup = duplicateMap(base, "dining_a");
  const c = dup.maps[dup.maps.length - 1];
  const six = {
    label: "T1-2-3", shape: "rect", x: 8, y: 8, w: 46, h: 10, boardIds: [1, 2, 3],
    seats: [1, 2, 3, 4, 5, 6].map((no, i) => ({ no, side: i < 3 ? "N" : "S", offset: 0.5 })),
  };
  return {
    ...dup,
    maps: dup.maps.map((m) => (m.id === c.id
      ? { ...m, id: "dining_c", name: "LAYOUT C", tables: [six, ...m.tables.filter((t) => !["T1", "T2-3"].includes(t.label))] }
      : m)),
  };
};

describe("table identity — combinations by slot", () => {
  it("a three-number label is a LIST of slots, not a range", () => {
    expect(boardIdsOf({ label: "T1-2-3" })).toEqual([1, 2, 3]);
    expect(boardIdsOf({ label: "T2-4-9" })).toEqual([2, 4, 9]);
    expect(boardIdsOf({ label: "T2-3" })).toEqual([2, 3]);
    expect(boardIdsOf({ label: "T3-1-2" })).toEqual([]);
  });

  it("every slot of a combined table finds it, even without MEMBERS", () => {
    const c = withLayoutC().maps.find((m) => m.id === "dining_c");
    for (const id of [1, 2, 3]) {
      expect(resolveReservationTable(c, id).table.label).toBe("T1-2-3");
    }
    // exact and member matches still win over the claim
    const a = withLayoutC().maps.find((m) => m.id === "dining_a");
    expect(resolveReservationTable(a, 1)).toMatchObject({ match: "exact" });
    expect(resolveReservationTable(a, 3)).toMatchObject({ match: "member" });
  });

  it("a party fits exactly, loosely (split / inside a bigger table) or not at all", () => {
    const s = withLayoutC();
    const a = s.maps.find((m) => m.id === "dining_a");
    const c = s.maps.find((m) => m.id === "dining_c");
    expect(resolvePartyTable(c, [3, 1, 2])).toMatchObject({ match: "exact", table: { label: "T1-2-3" } });
    expect(resolvePartyTable(a, [1, 2, 3]).match).toBe("loose");
    expect(resolvePartyTable(a, [1, 2, 3]).tables.map((t) => t.label)).toEqual(["T1", "T2-3"]);
    expect(resolvePartyTable(c, [1]).match).toBe("loose"); // a two-top inside the six-top
    expect(resolvePartyTable(s.maps.find((m) => m.id === "dining_b"), [5]).match).toBe(null);
  });
});

describe("picking the layout", () => {
  it("a party of 6 on T1-2-3 selects the layout that HAS a T1-2-3", () => {
    const s = withLayoutC();
    const pick = pickDiningLayout(s, layoutParties([res("six", [1, 2, 3], 6), res("two", [9], 2)]));
    expect(pick.mapId).toBe("dining_c");
    expect(isPerfectFit(pick.fit)).toBe(true);
  });

  it("no bookings, or bookings every layout seats the same → the house default", () => {
    const s = withLayoutC();
    expect(pickDiningLayout(s, []).mapId).toBe("dining_a");
    expect(pickDiningLayout(s, layoutParties([res("x", [10])])).mapId).toBe("dining_a");
  });

  it("singles on T1 and T2 keep the room that has them as separate tables", () => {
    const s = withLayoutC();
    // under C both would share the six-top; under A T2 is inside T2-3 (loose)
    // but they don't collide — fewer conflicts wins.
    expect(pickDiningLayout(s, layoutParties([res("a", [1]), res("b", [2])])).mapId).toBe("dining_a");
  });

  it("seat counts break ties: a party of 3 on T9 picks the layout whose T9 seats three", () => {
    const s = buildDefaultFloorMaps();
    expect(pickDiningLayout(s, layoutParties([res("p", [9], 3)])).mapId).toBe("dining_b");
    expect(pickDiningLayout(s, layoutParties([res("p", [9], 2)])).mapId).toBe("dining_a");
  });

  it("a booked table a layout doesn't have rules that layout out", () => {
    const s = buildDefaultFloorMaps();
    // T5 exists only in Layout A, even if T9 would rather have B's three chairs
    const fit = pickDiningLayout(s, layoutParties([res("p", [9], 3), res("q", [5], 2)]));
    expect(fit.mapId).toBe("dining_a");
    expect(fit.ranked[1].fit.unresolved).toBe(1);
  });

  it("scores say why, per party", () => {
    const s = withLayoutC();
    const a = s.maps.find((m) => m.id === "dining_a");
    const fit = scoreDiningLayout(a, layoutParties([res("six", [1, 2, 3], 6)]));
    expect(fit).toMatchObject({ unresolved: 0, conflicts: 0, loose: 1, short: 0 });
    expect(fit.rows[0]).toMatchObject({ match: "loose", labels: ["T1", "T2-3"], seats: 6 });
  });
});

describe("the service's room", () => {
  it("is per service: lunch and dinner of one day pick their own", () => {
    const s = withLayoutC();
    const all = [res("six", [1, 2, 3], 6), res("lunch", [1], 2, { service_session: "lunch" }), res("lunch2", [2], 2, { service_session: "lunch" })];
    expect(diningLayoutForService(s, DAY, reservationsOfService(all, DAY, "dinner")).mapId).toBe("dining_c");
    expect(diningLayoutForService(s, DAY, reservationsOfService(all, DAY, "lunch")).mapId).toBe("dining_a");
  });

  it("a pinned day wins; AUTO still reports what the bookings would pick", () => {
    const s = setActiveDiningForDay(withLayoutC(), DAY, "dining_b");
    const out = diningLayoutForService(s, DAY, [res("six", [1, 2, 3], 6)]);
    expect(out).toMatchObject({ mapId: "dining_b", pinned: true, autoMapId: "dining_c" });
    const unpinned = clearActiveDiningForDay(s, DAY);
    expect(diningLayoutForService(unpinned, DAY, [res("six", [1, 2, 3], 6)])).toMatchObject({ mapId: "dining_c", pinned: false });
    expect(clearActiveDiningForDay(unpinned, DAY)).toBe(unpinned);
  });

  it("every view follows it through getActiveDiningMap", () => {
    const s = withLayoutC();
    const view = resolveFloorMapsForService(s, DAY, [res("six", [1, 2, 3], 6)]);
    expect(getActiveDiningMap(view).id).toBe("dining_c");
    expect(resolveFloorMapsForService(s, DAY, [])).toBe(s); // already the default → same object
  });

  it("a party cleared off the board keeps the room until its tables are re-booked", () => {
    const cleared = res("six", [1, 2, 3], 6, { clearedFromBoard: true });
    expect(layoutParties([cleared]).map((p) => p.id)).toEqual(["six"]);
    expect(layoutParties([cleared, res("walkin", [2])]).map((p) => p.id)).toEqual(["walkin"]);
  });

  it("the sanitizer keeps a pin, so a pinned day survives a reload", () => {
    const s = setActiveDiningForDay(withLayoutC(), DAY, "dining_c");
    expect(sanitizeFloorMaps(JSON.parse(JSON.stringify(s))).activeDiningByDate[DAY]).toBe("dining_c");
  });
});

describe("the booking form's preview", () => {
  it("shows the room AS IT WOULD BE with the draft saved", () => {
    const s = withLayoutC();
    const stored = [res("p", [1], 2)];
    const before = describeServiceLayout(s, stored, DAY, "dinner");
    expect(before.mapId).toBe("dining_a");
    // editing the same booking up to six on T1-2-3 moves the room to C
    const after = describeServiceLayout(s, stored, DAY, "dinner", { id: "p", tableIds: [1, 2, 3], guests: 6 });
    expect(after.mapId).toBe("dining_c");
    expect(after.party).toMatchObject({ match: "exact", label: "T1-2-3", seats: 6 });
    // a NEW booking is added alongside the stored ones
    const added = describeServiceLayout(s, stored, DAY, "dinner", { tableIds: [9], guests: 2 });
    expect(added.fit.rows).toHaveLength(2);
  });

  it("lists every combination the layouts offer, once", () => {
    const combos = diningCombinations(withLayoutC());
    expect(combos.map((c) => c.ids.join("-"))).toEqual(["1-2-3", "2-3"]);
    expect(combos.find((c) => c.ids.join("-") === "2-3").layouts).toEqual(["LAYOUT A", "LAYOUT B"]);
    expect(combos.find((c) => c.ids.join("-") === "1-2-3").seats).toBe(6);
  });
});

describe("SET strips follow the room", () => {
  it("a strip moves to the same table (same slots) of the next layout", () => {
    const s = buildDefaultFloorMaps();
    const [a, b] = ["dining_a", "dining_b"].map((id) => s.maps.find((m) => m.id === id));
    let fs = setFloorStatus({}, "dining_a", "T2-3", "SET");
    fs = setFloorStatus(fs, "dining_a", "T5", "SET"); // B has no T5
    const next = carryFloorStatus(fs, a, b);
    expect(floorStatusOf(next, "dining_b", "T2-3")).toBe("SET");
    expect(floorStatusOf(next, "dining_a", "T2-3")).toBe(null);
    expect(floorStatusOf(next, "dining_a", "T5")).toBe("SET"); // stays, not lost
    expect(carryFloorStatus(next, a, b)).toEqual(next); // idempotent
  });
});
