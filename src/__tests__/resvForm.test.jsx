// ── ResvForm — terrace-flow keys survive an edit ─────────────────────────────
// The form rebuilds the reservation's data blob from its fields on SAVE. It
// used to carry over only courseOverrides/kitchenCourseNotes, silently
// dropping visit_state / terrace_table — so the most routine mid-service
// edit (allergy, guest count) teleported a live terrace party back to
// 'booked': ghost tile. These tests pin the carry-through, and the one
// deliberate exception: a booking cleared off the board re-enters as a
// FRESH visit (flow keys + clearedFromBoard drop).

import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ResvForm from "../components/reservations/ResvForm.jsx";
import CenteredModal from "../components/ui/CenteredModal.jsx";
import { blankTable } from "../utils/tableHelpers.js";
import { buildDefaultFloorMaps, describeServiceLayout } from "../utils/floorMaps.js";

if (typeof window !== "undefined" && !window.ResizeObserver) {
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

const NOW = "2026-07-10T19:30:00.000Z";
const tables = Array.from({ length: 10 }, (_, i) => blankTable(i + 1));

const makeInitial = (dataExtra = {}) => ({
  id: "res-1",
  date: "2026-07-10",
  table_id: 3,
  data: {
    resName: "NOVAK", resTime: "19:30", guests: 2, tableGroup: [],
    service_session: "dinner",
    ...dataExtra,
  },
});

const saveForm = async (initial) => {
  const onSave = vi.fn(async () => {});
  render(
    <ResvForm
      initial={initial}
      tables={tables}
      reservations={[]}
      excludeId="res-1"
      onSave={onSave}
      onCancel={vi.fn()}
    />
  );
  fireEvent.click(screen.getByText("SAVE"));
  await waitFor(() => expect(onSave).toHaveBeenCalled());
  return onSave.mock.calls[0][0];
};

describe("reservation save and draft safety", () => {
  const form = (props = {}) => render(<ResvForm initial={makeInitial()} tables={tables} reservations={[]} onSave={vi.fn()} onCancel={vi.fn()} {...props} />);

  it("clears a dinner time when changing to lunch and accepts a custom sitting", async () => {
    const onSave = vi.fn().mockResolvedValue({ ok: true });
    form({ onSave });
    fireEvent.click(screen.getByText("Lunch"));
    expect(screen.getByLabelText("Custom sitting time")).toHaveValue("");
    fireEvent.change(screen.getByLabelText("Custom sitting time"), { target: { value: "12:45" } });
    fireEvent.click(screen.getByText("SAVE"));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0].data).toMatchObject({ service_session: "lunch", resTime: "12:45" });
  });

  it.each(["throw", "result"])("preserves edits and allows retry after a %s failure", async (mode) => {
    const onSave = vi.fn();
    if (mode === "throw") onSave.mockRejectedValueOnce(new Error("Connection failed"));
    else onSave.mockResolvedValueOnce({ ok: false, error: new Error("Connection failed") });
    onSave.mockResolvedValueOnce({ ok: true });
    form({ onSave });
    fireEvent.change(screen.getByPlaceholderText("Guest name…"), { target: { value: "Updated guest" } });
    fireEvent.click(screen.getByText("SAVE"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Connection failed");
    expect(screen.getByPlaceholderText("Guest name…")).toHaveValue("Updated guest");
    fireEvent.click(screen.getByText("SAVE"));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
  });

  it("blocks repeated saves while one is pending", async () => {
    let resolve;
    const onSave = vi.fn(() => new Promise(r => { resolve = r; }));
    form({ onSave });
    const save = screen.getByText("SAVE");
    fireEvent.click(save);
    fireEvent.click(save);
    expect(onSave).toHaveBeenCalledTimes(1);
    resolve({ ok: true });
    await waitFor(() => expect(screen.getByText("SAVE")).toBeEnabled());
  });

  it("asks before Escape discards a dirty modal and keeps the form on refusal", () => {
    const close = vi.fn();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<CenteredModal label="Edit reservation" onClose={close}><ResvForm initial={makeInitial()} tables={tables} reservations={[]} onSave={vi.fn()} onCancel={close} /></CenteredModal>);
    fireEvent.change(screen.getByPlaceholderText("Guest name…"), { target: { value: "Unsaved draft" } });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(confirm).toHaveBeenCalledWith("Discard unsaved reservation changes?");
    expect(close).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(close).toHaveBeenCalledTimes(1);
    confirm.mockRestore();
  });
});

describe("ResvForm — flow-key carry-through", () => {
  it("a live terrace party's flow state survives an edit", async () => {
    const saved = await saveForm(makeInitial({
      visit_state: "terrace", terrace_table: "T23", terrace_map_id: "terrace_main",
      moved_at: null,
    }));
    expect(saved.data).toMatchObject({
      resName: "NOVAK",
      visit_state: "terrace", terrace_table: "T23", terrace_map_id: "terrace_main",
      moved_at: null,
    });
    expect(saved.data.clearedFromBoard).toBeUndefined();
  });

  it("the retired last_bite_fired_at stamp drops on edit (no longer a flow key)", async () => {
    const saved = await saveForm(makeInitial({
      visit_state: "terrace", terrace_table: "T23", last_bite_fired_at: NOW,
    }));
    expect(saved.data.visit_state).toBe("terrace");
    expect("last_bite_fired_at" in saved.data).toBe(false);
  });

  it("a booking cleared off the board re-enters as a fresh visit — no flow keys, no clearedFromBoard", async () => {
    const saved = await saveForm(makeInitial({
      clearedFromBoard: true, visit_state: "done", terrace_table: null, moved_at: NOW,
    }));
    expect(saved.data.clearedFromBoard).toBeUndefined();
    expect(saved.data.visit_state).toBeUndefined();
    expect(saved.data.terrace_table).toBeUndefined();
    expect(saved.data.moved_at).toBeUndefined();
  });

  it("legacy rows (never entered the flow) stay byte-identical — no spurious keys", async () => {
    const saved = await saveForm(makeInitial());
    expect("visit_state" in saved.data).toBe(false);
    expect("terrace_table" in saved.data).toBe(false);
    expect("last_bite_fired_at" in saved.data).toBe(false);
  });
});

describe("ResvForm — hotel room fallback", () => {
  it("accepts free-text rooms when hotel mode has no configured room list", async () => {
    const onSave = vi.fn(async () => {});
    render(
      <ResvForm
        initial={makeInitial()}
        tables={tables}
        reservations={[]}
        excludeId="res-1"
        onSave={onSave}
        onCancel={vi.fn()}
        hotelGuestsEnabled
        roomOptions={[]}
      />
    );
    fireEvent.click(screen.getByText("Hotel"));
    fireEvent.change(screen.getByLabelText("Hotel room number"), { target: { value: "204, 205" } });
    fireEvent.click(screen.getByText("SAVE"));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0].data).toMatchObject({
      guestType: "hotel",
      room: "204",
      rooms: ["204", "205"],
    });
  });
});

// ── ResvForm — restrictions belong to a GUEST ────────────────────────────────
// A guest who is "no pork + no alcohol" is ONE cover. Entered as two loose
// entries they printed two separate "1×" lines on the kitchen ticket, which
// the pass reads as two people.

describe("ResvForm — per-guest restrictions", () => {
  const openForm = () => {
    const onSave = vi.fn(async () => {});
    render(
      <ResvForm
        initial={makeInitial()}
        tables={tables}
        reservations={[]}
        excludeId="res-1"
        onSave={onSave}
        onCancel={vi.fn()}
      />
    );
    return onSave;
  };

  const save = async (onSave) => {
    fireEvent.click(screen.getByText("SAVE"));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    return onSave.mock.calls[0][0];
  };

  it("naming a guest first lands the restrictions on that ONE person", async () => {
    const onSave = openForm();
    fireEvent.click(screen.getByText("+ Guest"));   // deliberate: "these are one person"
    fireEvent.click(screen.getByText(/No Pork/));
    fireEvent.click(screen.getByText(/No Alcohol/));
    const saved = await save(onSave);
    const restr = saved.data.restrictions;
    expect(restr.map(r => r.note).sort()).toEqual(["no_alcohol", "no_pork"]);
    expect(restr[0].guest).toBeTruthy();
    expect(restr[0].guest).toBe(restr[1].guest);
  });

  it("+ Guest starts a second person, so the two do not merge", async () => {
    const onSave = openForm();
    fireEvent.click(screen.getByText(/No Pork/));
    fireEvent.click(screen.getByText("+ Guest"));
    fireEvent.click(screen.getByText(/Gluten Free/));
    const saved = await save(onSave);
    const restr = saved.data.restrictions;
    expect(restr).toHaveLength(2);
    expect(restr[0].guest).not.toBe(restr[1].guest);
  });

  it("tapping the same restriction twice removes it from that guest", async () => {
    const onSave = openForm();
    // [0] is the picker chip; the summary row below repeats the label once
    // the restriction is on a guest.
    fireEvent.click(screen.getAllByText(/No Pork/)[0]);
    fireEvent.click(screen.getAllByText(/No Pork/)[0]);
    const saved = await save(onSave);
    expect(saved.data.restrictions).toEqual([]);
  });

  it("existing entries load untouched — no invented attribution", async () => {
    const onSave = vi.fn(async () => {});
    render(
      <ResvForm
        initial={makeInitial({ restrictions: [{ pos: null, note: "veg" }, { pos: null, note: "veg" }] })}
        tables={tables}
        reservations={[]}
        excludeId="res-1"
        onSave={onSave}
        onCancel={vi.fn()}
      />
    );
    const saved = await save(onSave);
    const restr = saved.data.restrictions;
    // Two loose entries stay two unattributed covers. Stamping guest ids on
    // load would claim knowledge the booking never had.
    expect(restr).toEqual([{ pos: null, note: "veg" }, { pos: null, note: "veg" }]);
  });

  it("restrictions default to unattributed — one cover each until a guest is named", async () => {
    const onSave = openForm();
    fireEvent.click(screen.getByText(/No Pork/));
    fireEvent.click(screen.getByText(/No Alcohol/));
    const saved = await save(onSave);
    // No guest was named, so neither entry claims to be the same person.
    expect(saved.data.restrictions).toEqual([
      { pos: null, note: "no_pork" },
      { pos: null, note: "no_alcohol" },
    ]);
  });
});

describe("floor layout preview — the booking picks the room", () => {
  const DAY = "2026-07-10";
  // LAYOUT C: Layout A with a six-top "T1-2-3" in place of T1 and T2-3
  const mapsWithC = () => {
    const base = buildDefaultFloorMaps();
    const a = base.maps.find((m) => m.id === "dining_a");
    const six = {
      label: "T1-2-3", shape: "rect", x: 8, y: 8, w: 46, h: 10, boardIds: [1, 2, 3],
      seats: [1, 2, 3, 4, 5, 6].map((no) => ({ no, side: "N", offset: 0.5 })),
    };
    return { ...base, maps: [...base.maps, { ...a, id: "dining_c", name: "LAYOUT C", tables: [six, ...a.tables.filter((t) => !["T1", "T2-3"].includes(t.label))] }] };
  };

  it("one tap on a layout combination books it — and the floor follows", async () => {
    const maps = mapsWithC();
    const onSave = vi.fn(async () => ({ ok: true }));
    render(
      <ResvForm
        initial={{ date: DAY, table_id: null, data: { service_session: "dinner", guests: 6 } }}
        tables={tables} reservations={[]} excludeId={null}
        onSave={onSave} onCancel={vi.fn()}
        floorLayoutFor={(date, session, draft) => describeServiceLayout(maps, [], date, session, draft)}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "T1-2-3 · 6" }));
    expect(screen.getByTestId("resv-floor-layout")).toHaveTextContent("LAYOUT C (auto) — T1-2-3 · 6 seats");
    fireEvent.click(screen.getByText("SAVE"));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0]).toMatchObject({ table_id: 1, data: { tableGroup: [1, 2, 3], guests: 6 } });
  });

  it("warns when the combination is no single table in any layout", () => {
    const maps = buildDefaultFloorMaps();
    render(
      <ResvForm
        initial={{ id: "r", date: DAY, table_id: 1, data: { service_session: "dinner", guests: 6, tableGroup: [1, 2, 3] } }}
        tables={tables} reservations={[]} excludeId="r"
        onSave={vi.fn()} onCancel={vi.fn()}
        floorLayoutFor={(date, session, draft) => describeServiceLayout(maps, [], date, session, draft)}
      />
    );
    expect(screen.getByTestId("resv-floor-layout")).toHaveTextContent("no layout has T1-2-3 as one table — seated across T1 + T2-3");
  });
});
