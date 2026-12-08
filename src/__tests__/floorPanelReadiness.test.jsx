import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("../components/floor/FloorEditor.jsx", () => ({ default: () => <div data-testid="floor-editor" /> }));

import FloorPanel from "../components/admin/FloorPanel.jsx";
import { buildDefaultFloorMaps } from "../utils/floorMaps.js";

const reservation = (id, table_id) => ({
  id, table_id, date: "2026-07-15", data: { resName: `Guest ${id}`, service_session: "dinner", tableGroup: [] },
});
const renderPanel = (overrides = {}) => {
  const props = {
    floorMaps: buildDefaultFloorMaps(), tableIds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    reservations: [reservation("r2", 2)], boardTables: [],
    onUpdateFloorMaps: vi.fn(), onApplyLayoutSwitch: vi.fn(async () => ({ ok: true })),
    ...overrides,
  };
  render(<FloorPanel {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "LAYOUT B" }));
  return props;
};

describe("FloorPanel layout activation readiness", () => {
  it("blocks unresolved NEEDS TABLE plans for the current service", () => {
    // serviceDay matches the reservation's date → it is TODAY's, so it blocks.
    const props = renderPanel({ reservations: [reservation("r5", 5)], serviceDay: "2026-07-15" });
    expect(screen.getByRole("button", { name: "CONFIRM SWITCH" })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("Resolve today's conflicts");
    expect(props.onApplyLayoutSwitch).not.toHaveBeenCalled();
  });

  it("a FUTURE-dated NEEDS TABLE warns but does NOT block tonight's switch", () => {
    // Tonight (serviceDay) is clean; the stranded booking is next week.
    const props = renderPanel({
      serviceDay: "2026-07-15",
      reservations: [{ ...reservation("r5", 5), date: "2026-07-22" }],
    });
    expect(screen.getByRole("button", { name: "CONFIRM SWITCH" })).not.toBeDisabled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText(/won.t have a table under this layout/i)).toBeInTheDocument();
  });

  it("retains the active layout and surfaces an accessible error when the batch fails", async () => {
    const props = renderPanel({ onApplyLayoutSwitch: vi.fn(async () => ({ ok: false, error: new Error("batch offline") })) });
    fireEvent.click(screen.getByRole("button", { name: "CONFIRM SWITCH" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("batch offline"));
    expect(props.onUpdateFloorMaps).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "LAYOUT A" })).toBeInTheDocument();
  });

  it("shows SAVING and waits for reservation persistence before activation", async () => {
    let resolveBatch;
    const batch = new Promise((resolve) => { resolveBatch = resolve; });
    const props = renderPanel({ onApplyLayoutSwitch: vi.fn(() => batch) });
    fireEvent.click(screen.getByRole("button", { name: "CONFIRM SWITCH" }));
    expect(await screen.findByRole("button", { name: "SAVING…" })).toBeDisabled();
    expect(props.onUpdateFloorMaps).not.toHaveBeenCalled();
    resolveBatch({ ok: true });
    await waitFor(() => expect(props.onUpdateFloorMaps).toHaveBeenCalledTimes(1));
  });
});

describe("FloorPanel — AUTO layout vs a pinned day", () => {
  const DAY = "2026-07-15";
  const party = (id, ids, guests) => ({
    id, table_id: ids[0], date: DAY,
    data: { resName: id, guests, service_session: "dinner", tableGroup: ids.length > 1 ? ids : [] },
  });

  it("AUTO is on by default and names the layout the bookings pick", () => {
    // a party of 3 on T9 — only Layout B's T9 seats three
    render(<FloorPanel floorMaps={buildDefaultFloorMaps()} reservations={[party("p", [9], 3)]}
      serviceDay={DAY} serviceSession="dinner" onUpdateFloorMaps={vi.fn()} />);
    const auto = screen.getByRole("button", { name: "AUTO → LAYOUT B" });
    expect(auto).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "LAYOUT B" })).toHaveAttribute("aria-pressed", "false");
  });

  it("tapping the layout AUTO already runs pins it (through the confirm)", async () => {
    const onUpdateFloorMaps = vi.fn();
    render(<FloorPanel floorMaps={buildDefaultFloorMaps()} reservations={[]} serviceDay={DAY} serviceSession="dinner"
      onUpdateFloorMaps={onUpdateFloorMaps} onApplyLayoutSwitch={vi.fn(async () => ({ ok: true }))} />);
    fireEvent.click(screen.getByRole("button", { name: "LAYOUT A" }));
    fireEvent.click(screen.getByRole("button", { name: "CONFIRM SWITCH" }));
    await waitFor(() => expect(onUpdateFloorMaps).toHaveBeenCalledTimes(1));
    expect(onUpdateFloorMaps.mock.calls[0][0].activeDiningByDate).toEqual({ [DAY]: "dining_a" });
  });

  it("a pinned day shows PINNED and AUTO hands it back to the bookings", () => {
    const onUpdateFloorMaps = vi.fn();
    const maps = { ...buildDefaultFloorMaps(), activeDiningByDate: { [DAY]: "dining_a" } };
    render(<FloorPanel floorMaps={maps} reservations={[party("p", [9], 3)]} serviceDay={DAY} serviceSession="dinner"
      onUpdateFloorMaps={onUpdateFloorMaps} />);
    expect(screen.getByRole("button", { name: "LAYOUT A · PINNED" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/the bookings would pick LAYOUT B/)).toBeInTheDocument();
    // and says why A is not a clean fit for the party
    expect(screen.getByText(/T9 seats 2 — party of 3/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "AUTO → LAYOUT B" }));
    expect(onUpdateFloorMaps.mock.calls[0][0].activeDiningByDate).toEqual({});
  });
});
