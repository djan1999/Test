// ── The kitchen panel at its real 1080p ───────────────────────────────────────
// The 32" panel used to run at Android density 1.5, so the browser saw
// 1280×720 and the compact ticket sizes were tuned for that. Switched to its
// true 1920×1080 the same px sizes came out at two thirds of the size, on a
// wall nobody reads from up close. Above 1800×1000 the board, its header and
// the minimap take wall-sized type; everything below keeps what it had.
//
// jsdom does no layout, so these pin which sizes apply where. The fit itself
// (fifteen courses in a half-screen ticket at 1920×1080, the 1280×720 board
// unchanged) was measured in Chromium.

import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import KitchenBoard from "../components/kitchen/KitchenBoard.jsx";
import Header from "../components/ui/Header.jsx";
import { normalizeKitchenColumns, KITCHEN_COLUMN_OPTIONS } from "../lib/kitchenColumns.js";

if (typeof window !== "undefined" && !window.ResizeObserver) {
  window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
}

const COURSES = Array.from({ length: 15 }, (_, i) => ({
  position: i + 1,
  menu: { name: `Course ${i + 1}`, sub: "" },
  menu_si: null, wp: null, na: null, os: null, premium: null,
  hazards: null, is_snack: false, is_active: true,
  course_key: `c${i + 1}`, optional_flag: "", course_category: "main",
  kitchen_note: "", restrictions: {},
}));
const seat = (id) => ({ id, water: "—", pairing: "", extras: {}, aperitifs: [], glasses: [], cocktails: [], spirits: [], beers: [] });
const table = (id) => ({
  id, active: true, guests: 2, tableGroup: [], restrictions: [],
  seats: [seat(1), seat(2)], kitchenLog: {}, kitchenAlert: null,
  courseOverrides: {}, kitchenCourseNotes: {}, menuType: "long", lang: "en",
  resName: `GUEST ${id}`, resTime: "18:30", arrivedAt: "19:05",
});

const origW = window.innerWidth, origH = window.innerHeight;
const setViewport = (w, h) => { window.innerWidth = w; window.innerHeight = h; };
const renderBoard = (props = {}) => {
  let r;
  act(() => { r = render(<KitchenBoard tables={[table(1)]} menuCourses={COURSES} upd={vi.fn()} updMany={vi.fn()} {...props} />); });
  return r;
};
const gridColumns = (container) => [...container.querySelectorAll("div")].find(d => d.style.display === "grid")?.style.gridTemplateColumns;
const courseFontSize = () => screen.getByText("Course 2").style.fontSize;
const tableNumberSize = () => screen.getByText("T1").style.fontSize;

describe("kitchen board on the 1080p panel", () => {
  afterEach(() => { window.innerWidth = origW; window.innerHeight = origH; });

  it("takes wall-sized type at 1920×1080", () => {
    setViewport(1920, 1080);
    renderBoard();
    expect(courseFontSize()).toBe("15.5px");
    expect(tableNumberSize()).toBe("26px");
  });

  it("keeps the compact sizes on the 1280×720 panel", () => {
    setViewport(1280, 720);
    renderBoard();
    expect(courseFontSize()).toBe("11.5px");
    expect(tableNumberSize()).toBe("19px");
  });

  it("keeps the compact sizes in a laptop window that is wide but not tall", () => {
    // A 1920-wide browser window with its toolbars: below the height floor.
    setViewport(1920, 940);
    renderBoard();
    expect(courseFontSize()).toBe("11.5px");
  });

  it("switches when the panel is resized into or out of 1080p", () => {
    setViewport(1280, 720);
    renderBoard();
    expect(courseFontSize()).toBe("11.5px");
    act(() => { setViewport(1920, 1080); window.dispatchEvent(new Event("resize")); });
    expect(courseFontSize()).toBe("15.5px");
  });
});

describe("kitchen header on the 1080p panel", () => {
  const viewSwitch = { options: [["tickets", "tickets"], ["terrace", "terrace"]], active: "tickets", onChange: vi.fn() };

  it("grows the view switch into a finger-sized target when large", () => {
    render(<Header modeLabel="KITCHEN" large viewSwitch={viewSwitch} onExit={vi.fn()} />);
    expect(screen.getByRole("button", { name: "terrace" }).style.fontSize).toBe("12px");
    expect(screen.getByRole("button", { name: "EXIT" }).style.fontSize).toBe("12px");
  });

  it("is unchanged when not large", () => {
    setViewport(1280, 720);
    render(<Header modeLabel="KITCHEN" viewSwitch={viewSwitch} onExit={vi.fn()} />);
    expect(screen.getByRole("button", { name: "terrace" }).style.fontSize).toBe("8px");
    expect(screen.getByRole("button", { name: "EXIT" }).style.fontSize).toBe("9px");
    window.innerWidth = origW; window.innerHeight = origH;
  });
});

describe("ticket columns on the 1080p panel", () => {
  afterEach(() => { window.innerWidth = origW; window.innerHeight = origH; });

  it("offers 5, 6 or 7 and falls back to 5 for anything else", () => {
    expect(KITCHEN_COLUMN_OPTIONS).toEqual([5, 6, 7]);
    expect(normalizeKitchenColumns("6")).toBe(6);
    expect(normalizeKitchenColumns(7)).toBe(7);
    expect(normalizeKitchenColumns(null)).toBe(5);
    expect(normalizeKitchenColumns("12")).toBe(5);
  });

  it("runs the chosen number of columns at 1920×1080", () => {
    setViewport(1920, 1080);
    const { container } = renderBoard({ columns: 7 });
    expect(gridColumns(container)).toBe("repeat(7, minmax(0, 1fr))");
  });

  it("keeps five columns on the 1280×720 panel whatever is chosen", () => {
    // Seven columns of a 1280px screen are too narrow to read.
    setViewport(1280, 720);
    const { container } = renderBoard({ columns: 7 });
    expect(gridColumns(container)).toBe("repeat(5, minmax(0, 1fr))");
  });

  it("steps the header down at seven columns but keeps the course text", () => {
    setViewport(1920, 1080);
    renderBoard({ columns: 7 });
    expect(tableNumberSize()).toBe("22px");
    expect(courseFontSize()).toBe("15.5px");
  });

  it("puts a COLUMNS switch in the header that reports the pick", () => {
    const onChange = vi.fn();
    render(<Header modeLabel="KITCHEN" large columnSwitch={{ options: [5, 6, 7], active: 5, onChange }} onExit={vi.fn()} />);
    expect(screen.getByRole("button", { name: "5 columns" })).toHaveAttribute("aria-pressed", "true");
    act(() => { screen.getByRole("button", { name: "7 columns" }).click(); });
    expect(onChange).toHaveBeenCalledWith(7);
  });
});
