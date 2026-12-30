import { Fragment, lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { DndContext, DragOverlay, MouseSensor, TouchSensor, MeasuringStrategy, closestCenter, pointerWithin, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, arrayMove, rectSortingStrategy, useSortable } from "@dnd-kit/sortable";
import { RESTRICTIONS, restrLabel } from "../../constants/dietary.js";
import { optionalPairingsFromCourses, courseRestrictionModCounts, overrideModCounts } from "../../utils/menuUtils.js";
import { groupRestrictionsByGuest } from "../../utils/restrictionGroups.js";
import { fmt, parseHHMM } from "../../utils/tableHelpers.js";
import { tokens } from "../../styles/tokens.js";
import { getVisibleCoursesForTable, getCourseProgressState } from "../../utils/courseProgress.js";
import { resolveTableTemplate, tableLayoutOverride, profileBadge } from "../../utils/menuLayoutProfiles.js";
import { estimateNextFire, fireGapsForTable } from "../../utils/fireCadence.js";
import { gapsForMenuType } from "../../utils/archiveInsights.js";
import { extraPairingLabel, extraPairingForSeat, pairingName } from "../../constants/pairings.js";
import { POUR_MODE_LABEL, POUR_MODE_TITLE, normalizePourMode, seatPourMode } from "../../utils/pourMode.js";
import { digestivoAnchorKeys, isDigestivoAnchor, digestivoSeatOrders, digestivoCount } from "../../utils/digestivo.js";
import { useIsMobile } from "../../hooks/useIsMobile.js";
import { useIsWallPanel } from "../../hooks/useIsWallPanel.js";
import { normalizeKitchenColumns } from "../../lib/kitchenColumns.js";
import { shareGroups, shareMates } from "../../utils/seatExtras.js";

// Lazy so the minimap's floor geometry only loads on the large kitchen panel
// that actually shows it — a phone/tablet board never pays for it.
const KitchenMinimap = lazy(() => import("./KitchenMinimap.jsx"));

// Viewport width from which the board uses the dense large-display layout
// (5-up grid + compact tickets). A 32" 1280×720 kitchen panel lands above it;
// tablets and phones stay on the roomy layout.
const LARGE_BOARD_BP = 1100;

// ── The same panel at its real 1080p ──────────────────────────
// The compact sizes were tuned while Android drew the 32" panel at density 1.5
// (a 1280×720 viewport). Set to its true 1920×1080 the panel draws them at two
// thirds of that size: the grid and the two-row fit scale on their own, the
// px sizes do not. These overrides (see hooks/useIsWallPanel.js for when they
// apply) are measured, not guessed: at 1920×1080 with a 15-course menu a ticket
// comes out ~490px against a ~495px half-screen cap, so all fifteen courses
// show without scrolling at 15.5px (the 720 panel scrolled its list at 11.5px).
// Longer menus give way in the course list, exactly as before.
const WALL_DZ = {
  headerPad: "5px 10px", tNum: "26px", tNumGroup: "19px",
  counterFont: "19px", badgePad: "1px 5px", badgeFont: "10px",
  metaFont: "13px", metaSubFont: "11px",
  rowPad: "2px 10px", seatChipPad: "1px 6px", seatFont: "11px",
  coursePad: "3.5px 10px 3.5px 8px", courseFont: "15.5px", courseLH: 1.1, courseGlyph: "14px", modsFont: "12.5px",
  fireFont: "15px", firePad: "6px 8px", setFont: "13px", undoFont: "11px",
};
// Seven columns (~263px tickets): the header's one-line "2 PAX 18:30 arr.
// 19:05" clipped its arrival time at wall size, so the table number, counter
// and that row step down. Course text — what the chef reads across the room —
// keeps its wall size.
const WALL_NARROW_DZ = {
  tNum: "22px", tNumGroup: "16px", counterFont: "16px",
  metaFont: "11.5px", metaSubFont: "9.5px", badgeFont: "9px",
};


// ── Two rows, no scroll ───────────────────────────────────────
// A wall panel is read from across the kitchen, not scrolled: whatever is on
// it has to BE on it. The tickets used to be sized by their own content, and
// on a real menu two rows came out just past the bottom of the screen — the
// second row's FIRE bar had to be scrolled to, on a screen nobody is standing
// close enough to scroll.
//
// So a ticket is capped at half the space between the board's top edge and the
// bottom of the screen. Under the cap nothing changes (a short ticket stays
// short); over it, the course list — the one elastic part — gives way and
// scrolls inside the ticket instead of pushing the row down. Two rows then fit
// by construction, on a 1280×720 panel or one mounted portrait.
//
// Below these floors the cap is dropped rather than forced: a short window or a
// phone gets naturally-sized tickets and a page scroll, which beats a ticket
// squeezed too small to read across a kitchen.
const FIT_ROWS_MIN_W = 700;   // narrower than this is a phone, one column
const FIT_ROWS_MIN_H = 300;   // a ticket shorter than this is not worth capping
// Space under the last row: the board's own bottom padding plus a little air
// so a capped row never sits flush against the screen edge.
const BOARD_BOTTOM_GUTTER = 18;

// The cap: half of what's below the grid's top edge. Measured rather than
// assumed, because everything above it — header, a past-date warning, a
// sandbox banner — comes and goes.
function useTicketRowHeight(gridRef, enabled, gap) {
  const [rowH, setRowH] = useState(null);

  useEffect(() => {
    if (!enabled) { setRowH(null); return; }

    const measure = () => {
      const el = gridRef.current;
      if (!el) return;
      // Document-relative, not viewport-relative: measured while the board is
      // scrolled down (which is exactly the state this fix exists to end) a
      // raw rect.top is negative and would hand every row a screen and a half.
      const top = el.getBoundingClientRect().top + window.scrollY;
      const h = Math.floor((window.innerHeight - top - BOARD_BOTTOM_GUTTER - gap) / 2);
      const next = h >= FIT_ROWS_MIN_H ? h : null;
      // Settles in one pass: capping the tickets changes the board's height,
      // not the grid's top, so the re-measure this triggers computes the same
      // number and React bails out of the render.
      setRowH(prev => (prev === next ? prev : next));
    };

    measure();
    window.addEventListener("resize", measure);
    // The chrome above the grid can grow or shrink without the window
    // changing size (a warning banner appearing, the header wrapping a row).
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(document.body);
    return () => {
      window.removeEventListener("resize", measure);
      ro?.disconnect();
    };
  }, [enabled, gap, gridRef]);

  return rowH;
}

// ── Where a dragged card lands ────────────────────────────────
// WHERE THE FINGER IS, not what the card overlaps. dnd-kit's rectIntersection
// scores each cell by how much of the DRAGGED CARD covers it, and a ticket is
// ten times the height of an unseated banner: dragged one row straight up, a
// ticket still overlapped the hole it came from far more than the banner it
// was sitting on, so the board kept answering "you are over yourself" and
// nothing swapped. Dragging up AND sideways cleared its own column and worked,
// which is why this read as "I have to bring it in from the side".
//
// pointerWithin asks the only question the chef is asking: what is under my
// finger? closestCenter covers the rest — a finger over a gap between cards,
// or out past the last one — so a drop always lands somewhere sensible.
export function ticketCollisions(args) {
  const under = pointerWithin(args);
  return under.length > 0 ? under : closestCenter(args);
}

// In-ticket dividers. Deliberately softer than the grammar hairline (ink[4]):
// 17 course rows × 5 tickets reads as a glowing grid otherwise. Crucially the
// dividers are NOT borders — sections/rows are solid blocks separated by 1px
// flex gaps over this background. Android's forced dark mode lightens border
// colors (bright grid lines on the panel) but darkens backgrounds, so
// gap-based dividers stay subtle in both light and dark rendering.
const RULE_SOFT = tokens.neutral[200];
const CARD_BORDER = tokens.neutral[300];

const FONT = tokens.font;
// Shared empty-notes fallback — MUST be module-stable (see the comment at its
// use site): an inline {} here re-armed an infinite render loop every render.
const NO_COURSE_NOTES = {};

// The party's layout badge ("4 HANDS") — shown only when the table is booked
// on a layout other than the live menu, so the pass knows at a glance that
// this ticket runs a different course list.
export function LayoutBadge({ table, profiles, assignments, pad = "1px 5px", fontSize = "8px" }) {
  const profile = tableLayoutOverride(table, profiles, assignments);
  if (!profile) return null;
  return (
    <span title={`Menu layout: ${profile.name}`} style={{
      fontFamily: FONT, fontSize, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase",
      padding: pad, borderRadius: 0, flexShrink: 0, whiteSpace: "nowrap",
      background: tokens.charcoal.default, color: tokens.neutral[0],
    }}>{profileBadge(profile)}</span>
  );
}

export function KitchenTicket({ table, menuCourses, upd, dragHandleRef, dragListeners, profiles = [], assignments = {}, kitchenTemplate = null, editable = false, quickNotes = {}, compact = false, wall = false, narrow = false, quickAccess = false, heightCap = null, roomGaps = [], historyGaps = [] }) {
  // Density. Compact keeps two full rows of tickets on a 720px-tall kitchen
  // display (32" 1280×720 → 5 columns × 2 rows = 10 tickets). Gated to large
  // boards by the caller.
  //
  // The course list is height-capped and scrolls (see courseListMax), so a
  // ticket's height no longer grows with its menu: a 19-course long menu takes
  // exactly as much wall as a 6-course short one. That fixed budget is what
  // pays for the type here being a real size instead of the 9px it had to be
  // when every course had to fit on screen at once.
  //
  // courseListMax is the budget wherever a ticket sizes itself alone — the
  // reservation preview, the drag overlay, a phone. On the wall the board also
  // hands down a heightCap (half the screen); the list then stops being a fixed
  // 208px and becomes whatever that cap leaves after this ticket's own chrome,
  // so a ticket carrying an unassigned-restriction row and a SET banner takes
  // it out of its course list rather than out of the row below it.
  const dz = compact ? {
    headerPad: "5px 9px", tNum: "19px", tNumGroup: "15px", nameFont: "11.5px", nameWrap: "nowrap",
    counterFont: "15px", badgePad: "0 4px", showGrip: false,
    rowPad: "3px 9px", paceBtnPad: "4px 8px", seatChipPad: "1px 5px", seatFont: "8.5px", assignBtnPad: "5px 9px",
    coursePad: "4px 9px 4px 7px", courseFont: "11.5px", courseLH: 1.2, courseGap: 6, courseGlyph: "12px", modsFont: "9.5px",
    footerPad: "5px 10px", archiveBtnPad: "5px 9px",
    courseListMax: 208, fireFont: "12px", firePad: "9px 8px", setFont: "10px", undoFont: "9px",
    badgeFont: "8px", metaFont: "10px", metaSubFont: "9px",
    ...(wall ? WALL_DZ : null),
    ...(wall && narrow ? WALL_NARROW_DZ : null),
  } : {
    headerPad: "7px 10px", tNum: "22px", tNumGroup: "16px", nameFont: "12px", nameWrap: "wrap",
    counterFont: "16px", badgePad: "1px 5px", showGrip: true,
    rowPad: "5px 10px", paceBtnPad: "9px 10px", seatChipPad: "2px 5px", seatFont: "8px", assignBtnPad: "9px 10px",
    coursePad: "7px 10px 7px 8px", courseFont: "13px", courseLH: 1.25, courseGap: 7, courseGlyph: "13px", modsFont: "10px",
    footerPad: "7px 12px", archiveBtnPad: "9px 10px",
    courseListMax: 300, fireFont: "13px", firePad: "13px 10px", setFont: "11px", undoFont: "10px",
    badgeFont: "8px", metaFont: "10px", metaSubFont: "9px",
  };
  const seats = table.seats || [];
  // Array.isArray, not `|| []` — a truthy non-array here threw on .map and
  // took the ticket (and with it the board) down.
  const restrictions = Array.isArray(table.restrictions) ? table.restrictions : [];
  const log = table.kitchenLog || {};
  // Which PERSON (guest group key) is currently being pinned to a chair.
  const [assigningRestrIdx, setAssigningRestrIdx] = useState(null);
  // Restrictions still floating — never pinned, or pinned to a position that
  // matches no live seat. Grouped per person so one guest's whole set moves
  // to a chair in a single tap and reads as one cover on the pass.
  const unassignedGroups = (() => {
    const seatIds = new Set(seats.map(s => s.id));
    return groupRestrictionsByGuest(
      restrictions.filter(r => r?.note && (r.pos == null || !seatIds.has(r.pos)))
    );
  })();
  // STABLE fallback, never an inline {}: kitchenCourseNotes is a dependency
  // of the draft-sync effect below, and a table without the field (walk-ins,
  // directly-seeded tables — reservation templating is what usually adds it)
  // got a NEW {} identity every render. First re-render after mount → effect
  // fires → setDraftNotes(new {}) → re-render → new {} → … an infinite
  // synchronous render loop that froze the kitchen display the moment such a
  // ticket was on screen and ANY state changed (a fired course, a send).
  const kitchenCourseNotes = table.kitchenCourseNotes || NO_COURSE_NOTES;
  // Edit mode (only when `editable` prop set — i.e. ticket preview in reservations).
  // Per-course edits stage into draftNotes and commit explicitly via the Save button,
  // so the user can review changes before persisting them to the reservation row.
  const [showEdit, setShowEdit] = useState(false);
  const [pickingRestr, setPickingRestr] = useState(null);
  const [customNote, setCustomNote] = useState("");
  const [draftNotes, setDraftNotes] = useState(kitchenCourseNotes);

  // Quick access (live kitchen board only): a TAP on the header opens a drawer
  // for pace / optional extras / dietaries, while HOLD-and-move still drags the
  // ticket (dnd-kit's 200-250ms activation delay separates the two gestures).
  // The pointer guard ignores the synthetic click that can follow a drag.
  const [showQuick, setShowQuick] = useState(false);
  const [quickPick, setQuickPick] = useState(null); // { type: "extra", key, label }
  const [showDietList, setShowDietList] = useState(false);
  const headTap = useRef(null);
  // The height-capped course list, and the row the ticket keeps in view.
  const courseListRef = useRef(null);
  const nextCourseRef = useRef(null);
  // A tap that ENDS a scroll of the course list must not fire a course. Same
  // gesture split the header already uses for drag-vs-tap: remember where the
  // pointer went down, and ignore the click if it travelled or dwelled.
  const courseTap = useRef(null);
  // The last FIRE or SET this screen made on this ticket. UNDO takes back the
  // last ACTION, and fire/set stamps are HH:MM — too coarse to order two taps
  // in the same minute. This ref settles it for the case that actually
  // matters (the chef undoing what they just did); anything it can't answer
  // falls back to comparing those stamps, which still covers another screen's
  // action and a freshly mounted board.
  const lastActionRef = useRef(null);   // { kind: "fire"|"set", key, clearedSet? }
  const onHeaderPointerDown = (e) => {
    headTap.current = { x: e.clientX, y: e.clientY, t: Date.now() };
    dragListeners?.onPointerDown?.(e);
  };
  const onHeaderClick = (e) => {
    if (!quickAccess) return;
    const h = headTap.current;
    if (h && (Date.now() - h.t > 500 || Math.abs(e.clientX - h.x) > 12 || Math.abs(e.clientY - h.y) > 12)) return;
    setShowQuick(v => !v);
    setQuickPick(null);
    setShowDietList(false);
  };
  const onCoursePointerDown = (e) => { courseTap.current = { x: e.clientX, y: e.clientY, t: Date.now() }; };
  const courseTapWasScroll = (e) => {
    const c = courseTap.current;
    return !!c && (Date.now() - c.t > 500 || Math.abs(e.clientX - c.x) > 10 || Math.abs(e.clientY - c.y) > 10);
  };
  // Functional update (same rule as fire() below): building the array from
  // the render-captured `seats` overwrote whatever landed on the table
  // between render and tap — a fold from another device, a second rapid tap.
  const setExtraOrdered = (key, seatId, ordered) => {
    upd(table.id, "seats", (prev) => (prev || []).map(s => (seatId == null || s.id === seatId)
      ? { ...s, extras: { ...(s.extras || {}), [key]: { ...((s.extras || {})[key] || {}), ordered } } }
      : s));
  };

  useEffect(() => {
    if (!showEdit) setDraftNotes(kitchenCourseNotes);
  }, [showEdit, kitchenCourseNotes]);

  // Functional updates — restrictions are ALLERGY data. Building the next
  // array from the render-captured `restrictions` and writing it whole meant
  // a kitchen "extra spicy" tap could persist an array missing the nut
  // allergy service added a beat earlier (whole-field last-write-wins).
  const addKitchenRestr = (note, seatId) => {
    if (!note?.trim()) return;
    upd(table.id, "restrictions", (prev) =>
      [...(prev || []), { note: note.trim(), pos: (seatId ?? null), kitchenAdded: true }]);
    setPickingRestr(null);
    setCustomNote("");
  };
  // Remove by IDENTITY, not by render index: the captured array can be a beat
  // behind another device's write, and an index that shifted underneath us
  // deletes somebody else's allergy.
  const removeKitchenRestr = (entry) => {
    if (!entry) return;
    upd(table.id, "restrictions", (prev) => {
      const list = prev || [];
      const idx = list.findIndex(r =>
        r?.note === entry.note
        && (r?.pos ?? null) === (entry.pos ?? null)
        && (r?.guest || "") === (entry.guest || "")
        && !!r?.kitchenAdded === !!entry.kitchenAdded);
      return idx === -1 ? list : list.filter((_, i) => i !== idx);
    });
  };
  const updateDraftEntry = (key, patch) => {
    setDraftNotes((prev) => {
      const current = prev[key] || {};
      const next = { ...current, ...patch };
      if (!next.name) delete next.name;
      if (!next.note) delete next.note;
      if (next.presets && Object.keys(next.presets).length === 0) delete next.presets;
      if (next.modOverrides && Object.keys(next.modOverrides).length === 0) delete next.modOverrides;
      const out = { ...prev };
      if (!next.name && !next.note && !next.presets && !next.modOverrides) delete out[key];
      else out[key] = next;
      return out;
    });
  };
  // Per-ticket rewrite of an auto-applied restriction text, keyed by the
  // ORIGINAL derived label. The bar renders pre-filled with the applied text,
  // so an EMPTIED bar has to stay empty — deleting the key on blank made the
  // default text spring straight back into the field mid-edit and you could
  // never retype it. Blank is stored, and a blank override never reaches the
  // ticket (applyModOverride ignores it), so the default still shows there.
  // ↺ removes the key outright and restores the pre-filled default.
  const setDraftModOverride = (key, mod, text) => {
    const current = { ...(draftNotes[key]?.modOverrides || {}) };
    current[mod] = text;
    updateDraftEntry(key, { modOverrides: current });
  };
  const clearDraftModOverride = (key, mod) => {
    const current = { ...(draftNotes[key]?.modOverrides || {}) };
    delete current[mod];
    updateDraftEntry(key, { modOverrides: current });
  };
  const bumpDraftPreset = (key, text) => {
    const current = draftNotes[key]?.presets || {};
    updateDraftEntry(key, { presets: { ...current, [text]: (current[text] || 0) + 1 } });
  };
  const clearDraftPreset = (key, text) => {
    const current = { ...(draftNotes[key]?.presets || {}) };
    delete current[text];
    updateDraftEntry(key, { presets: current });
  };
  const clearDraftEntry = (key) => {
    setDraftNotes((prev) => {
      const out = { ...prev };
      delete out[key];
      return out;
    });
  };
  // A bar emptied during the edit keeps its blank override in the DRAFT (so
  // the field stays empty under the cursor instead of the default text
  // springing back), but a blank is not a rewrite — it means "use the
  // default". Strip them on the way out so nothing but real edits is stored,
  // and an entry left with nothing disappears entirely.
  const saveDraftNotes = () => {
    const clean = {};
    for (const [key, entry] of Object.entries(draftNotes)) {
      const next = { ...entry };
      if (next.modOverrides) {
        const kept = Object.fromEntries(
          Object.entries(next.modOverrides).filter(([, text]) => String(text || "").trim()));
        if (Object.keys(kept).length) next.modOverrides = kept;
        else delete next.modOverrides;
      }
      if (next.name || next.note || next.presets || next.modOverrides) clean[key] = next;
    }
    upd(table.id, "kitchenCourseNotes", clean);
    setShowEdit(false);
  };
  const cancelDraftNotes = () => {
    setDraftNotes(kitchenCourseNotes);
    setShowEdit(false);
    setPickingRestr(null);
    setCustomNote("");
  };

  const fire = (courseKey) => {
    const now = fmt(new Date());
    // Functional update: two fires in quick succession on the same table must
    // both land — building from the render-captured `log` dropped the earlier
    // one when the second click won the race.
    upd(table.id, "kitchenLog", (prev) => ({ ...(prev || {}), [courseKey]: { firedAt: now } }));
    // Firing the course service asked for fulfils the "table is set" signal.
    const clearedSet = table.courseReady?.key === courseKey ? table.courseReady : null;
    if (clearedSet) upd(table.id, "courseReady", null);
    // Remember the SET this fire consumed, so undoing the fire puts the ticket
    // back exactly as it stood rather than half-way.
    lastActionRef.current = { kind: "fire", key: courseKey, clearedSet };
  };
  const unfire = (courseKey, restoreSet = null) => {
    upd(table.id, "kitchenLog", (prev) => {
      const newLog = { ...(prev || {}) };
      delete newLog[courseKey];
      return newLog;
    });
    if (restoreSet) upd(table.id, "courseReady", restoreSet);
    lastActionRef.current = null;
  };
  // SET — raise (or take back) the "table is set for the next course" signal
  // from the kitchen side. Service raises the same flag from the table sheet;
  // until now the kitchen could only READ it, so a pass that plated ahead had
  // no way to say so. Tapping SET again on the same course clears it.
  const setNext = (course) => {
    if (!course) return;
    if (table.courseReady?.key === course.key) {
      upd(table.id, "courseReady", null);
      lastActionRef.current = null;   // taking a set back IS an undo
      return;
    }
    upd(table.id, "courseReady", {
      key: course.key, index: course.index, name: course.name, at: fmt(new Date()),
    });
    lastActionRef.current = { kind: "set", key: course.key };
  };

  // Assign a whole PERSON to a chair, not one restriction at a time: the
  // guest who is "no pork + no alcohol + no fish" is one guest, and pinning
  // them chip by chip left half their restrictions floating as separate
  // prospective covers. Matching is by note+guest rather than by index — the
  // render-captured array can be a beat behind another device's write.
  const assignRestrToSeat = (seatId) => {
    if (assigningRestrIdx === null) return;
    const group = unassignedGroups.find(g => g.key === assigningRestrIdx);
    if (!group) { setAssigningRestrIdx(null); return; }
    const wanted = group.entries.map(r => `${r.note}|${r.guest || ""}|${r.pos ?? ""}`);
    upd(table.id, "restrictions", (prev) => {
      const remaining = [...wanted];
      return (prev || []).map((r) => {
        const idx = remaining.indexOf(`${r?.note}|${r?.guest || ""}|${r?.pos ?? ""}`);
        if (idx === -1) return r;
        remaining.splice(idx, 1);
        return { ...r, pos: seatId };
      });
    });
    setAssigningRestrIdx(null);
  };

  const pairingColor = { Wine: tokens.ink[2], "Non-Alc": tokens.ink[2], Premium: tokens.ink[2], "Our Story": tokens.ink[2] };
  const pairingBg   = { Wine: tokens.neutral[0], "Non-Alc": tokens.neutral[0], Premium: tokens.neutral[0], "Our Story": tokens.neutral[0] };
  const optionalPairings = optionalPairingsFromCourses(menuCourses || []);

  const normFlag = s => String(s || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  const normCategory = (course) => {
    const raw = normFlag(course?.course_category);
    if (raw === "main" || raw === "optional" || raw === "celebration") return raw;
    return normFlag(course?.optional_flag) ? "optional" : "main";
  };
  const orderedOptionalSeatsByKey = (menuCourses || []).reduce((acc, course) => {
    const key = normFlag(course?.optional_flag);
    if (!key) return acc;
    // Celebration courses (e.g. Cake) auto-include all seats when table.birthday is on
    const category = normFlag(course?.course_category);
    const isCelebration = category === "celebration" || (category !== "optional" && category !== "main" && normFlag(course?.optional_flag));
    if (isCelebration && table.birthday) {
      acc[key] = [...seats];
    } else {
      acc[key] = seats.filter((s) => !!s.extras?.[key]?.ordered);
    }
    return acc;
  }, {});
  const optionalSeatsForCourse = (course) => {
    const key = normFlag(course?.optional_flag);
    if (!key) return [];
    return orderedOptionalSeatsByKey[key] || [];
  };
  const optionalKeyForCourse = (course) => normFlag(course?.optional_flag || "");
  // Seats a course is served to, for restriction counting: null = everyone
  // (a regular course); for an optional/celebration dish, the chairs that
  // ordered it (all of them for a birthday cake).
  const servedSeatIdsForCourse = (course) => {
    const key = optionalKeyForCourse(course);
    if (!key || normCategory(course) === "main") return null;
    const ordered = orderedOptionalSeatsByKey[key] || [];
    // Nobody has it yet (the editor previews unordered dishes so restrictions
    // can be set in advance): keep everyone's restrictions in view.
    return ordered.length ? ordered.map(s => s.id) : null;
  };
  const optionalSeatMap = orderedOptionalSeatsByKey;

  // Optional add-on courses (beetroot, cheese, pear…) offered in the quick
  // drawer. Celebration courses are excluded — the Cake toggle drives those
  // via table.birthday.
  const quickExtraDefs = quickAccess ? (menuCourses || []).reduce((acc, c) => {
    const flag = normFlag(c?.optional_flag);
    if (!flag || normCategory(c) === "celebration") return acc;
    if (!acc.some(d => d.key === flag)) acc.push({ key: flag, label: c?.menu?.name || flag });
    return acc;
  }, []) : [];

  // Per-seat optional pairing state for courses with optional_pairing_flag
  const optionalPairingAlertByPairingKey = (() => {
    const result = {};
    (menuCourses || []).forEach(course => {
      const pKey = normFlag(course?.optional_pairing_flag);
      if (!pKey) return;
      const defaultOn = course.optional_pairing_default_on !== false;
      const alco = [], nonalc = [];
      seats.forEach(s => {
        const ps = s.optionalPairings?.[pKey];
        const ordered = ps?.ordered !== undefined ? !!ps.ordered : defaultOn;
        if (!ordered) return;
        const isNonAlc = ps?.mode === "nonalc" || (!ps?.mode && String(s.pairing || "").trim() === "Non-Alc");
        (isNonAlc ? nonalc : alco).push(s.id);
      });
      if (alco.length || nonalc.length) {
        const parts = [];
        if (alco.length) parts.push(`${alco.map(id => `P${id}`).join(" ")} ALCO`);
        if (nonalc.length) parts.push(`${nonalc.map(id => `P${id}`).join(" ")} N/A`);
        result[pKey] = parts.join(" · ");
      }
    });
    return result;
  })();

  const isShort = String(table.menuType || "").trim().toLowerCase() === "short";

  // ── The digestivo service line ─────────────────────────────────────────────
  // Admin flags the course the digestivo goes out AHEAD of; service records
  // the picks on the seats. Both have to hold for the row to exist, and the
  // row is printed in the course list at the anchor's position so the pass
  // reads it in the order the room will run it — not as a footnote after the
  // plate has gone.
  const digestivoAnchors = digestivoAnchorKeys(menuCourses || []);
  const digestivoOrders = digestivoSeatOrders(seats);
  const digestivoTotal = digestivoCount(seats);

  // Courses to show — delegated to shared helper. When a kitchen profile is
  // assigned for this table.menuType, the profile's row-based menuTemplate
  // drives course visibility/order via deriveCourseKeysFromTemplate; otherwise
  // we fall back to the legacy show_on_short / position rules so older
  // sessions stay stable.
  const courseOptions = kitchenTemplate
    ? { kitchenTemplate }
    : { kitchenTemplate: resolveTableTemplate(table, profiles, assignments) };
  const visibleCoursesForTable = getVisibleCoursesForTable(table, menuCourses || [], courseOptions);
  // Edit mode shows EVERY course, including optional dishes nobody has
  // ordered yet (cheese, an extra course, the cake). A restriction or a note
  // has to be settable on them in advance — the dish is added at the table or
  // during the menu, and it must arrive carrying the guest's restrictions
  // rather than as a blank plate the pass has to remember to modify.
  const editableCourseEntries = (editable && showEdit)
    ? getVisibleCoursesForTable(table, menuCourses || [], { ...courseOptions, includeUnordered: true })
    : visibleCoursesForTable;
  const kitchenItemByCourseKey = editableCourseEntries.reduce((acc, vc) => {
    if (vc.kitchenItem) acc[vc.key] = vc.kitchenItem;
    return acc;
  }, {});
  const courses = visibleCoursesForTable.map(c => c.rawCourse);

  // What FIRE / SET act on, and what UNDO takes back. `nextFire` is the first
  // unfired course in menu order; `lastFired` is the latest by the CLOCK, not
  // by menu position — the pass fires out of order often enough that "the last
  // course in the list holding a time" is the wrong thing to undo.
  const { nextFire } = getCourseProgressState(table, visibleCoursesForTable);
  const lastFired = visibleCoursesForTable
    .filter(c => c.firedAt)
    .sort((a, b) => (parseHHMM(a.firedAt) ?? 0) - (parseHHMM(b.firedAt) ?? 0))
    .pop() || null;

  // What UNDO takes back: the last ACTION on this ticket, fire OR set.
  //
  // The remembered action is checked against live state first — another screen
  // may have fired or cleared since, and a stale memory must never undo
  // something that already moved on. When there is nothing to trust, the
  // persisted stamps decide: a standing SET raised no earlier than the last
  // fire is the later action.
  const pendingSet = table.courseReady && !log[table.courseReady.key]?.firedAt
    ? table.courseReady : null;
  const undoTarget = (() => {
    const la = lastActionRef.current;
    if (la?.kind === "set" && pendingSet?.key === la.key) {
      return { kind: "set", name: pendingSet.name };
    }
    if (la?.kind === "fire" && log[la.key]?.firedAt) {
      const course = visibleCoursesForTable.find(c => c.key === la.key);
      if (course) return { kind: "fire", key: course.key, name: course.name, restoreSet: la.clearedSet };
    }
    if (pendingSet && (!lastFired || (parseHHMM(pendingSet.at) ?? 0) >= (parseHHMM(lastFired.firedAt) ?? 0))) {
      return { kind: "set", name: pendingSet.name };
    }
    if (lastFired) return { kind: "fire", key: lastFired.key, name: lastFired.name, restoreSet: null };
    return null;
  })();
  const runUndo = () => {
    if (!undoTarget) return;
    if (undoTarget.kind === "set") { upd(table.id, "courseReady", null); lastActionRef.current = null; return; }
    unfire(undoTarget.key, undoTarget.restoreSet);
  };
  const undoLabel = undoTarget
    ? `Take back ${undoTarget.kind === "set" ? "SET" : "FIRE"} — ${undoTarget.name}`
    : "Nothing to undo";
  // The action bar belongs to the LIVE board only: the reservations ticket
  // preview is a document, not a pass surface, and has no `upd`.
  const showActionBar = !!upd && !editable;

  // Follow the menu down. Each time the next course changes — a fire here, or
  // one streamed in from another kitchen screen — bring that row into view.
  // `block: "nearest"` scrolls the list only as far as it has to, so the pass
  // keeps the courses just fired visible above the one it is working on.
  const nextFireKey = nextFire?.key || null;
  useEffect(() => {
    if (!showActionBar || !nextFireKey) return;
    const row = nextCourseRef.current;
    const list = courseListRef.current;
    if (!row || !list || list.scrollHeight <= list.clientHeight) return;
    // Manual arithmetic rather than scrollIntoView: the ticket lives inside the
    // page's own scroller and the DnD grid, and scrollIntoView would drag those
    // ancestors around too — the board jumping on every fire.
    const top = row.offsetTop - list.offsetTop;
    const bottom = top + row.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }, [nextFireKey, showActionBar]);

  const firedCount   = Object.keys(log).length;
  const totalCourses = courses.length; // extras are now included in courses

  // Duration: arrivedAt → last firedAt when all done
  const allDone = totalCourses > 0 && firedCount >= totalCourses;
  const lastFiredAt = allDone ? Object.values(log).map(e => e.firedAt).filter(Boolean).sort().pop() : null;
  const durationMins = (() => {
    const start = parseHHMM(table.arrivedAt), end = parseHHMM(lastFiredAt);
    if (start == null || end == null) return null;
    const d = end - start; return d >= 0 ? d : d + 1440;
  })();

  // Next-fire countdown — the same cadence intelligence service sees, surfaced
  // where the prep actually happens. Live board only (upd set); estimates more
  // than 45 min overdue are stale data (old service), not a late course.
  const nextEst = (!allDone && upd)
    ? estimateNextFire({ table, courses: visibleCoursesForTable, roomGaps, historyGaps })
    : null;
  const showNextEst = nextEst && nextEst.dueInMin >= -45;

  const pLabel = p => p === "Non-Alc" ? "N/A" : p === "Our Story" ? "O.S." : p === "Premium" ? "Prem" : p === "Wine" ? "Wine" : p;

  // Slow/Fast pace toggles — offered ONLY in the quick-access drawer (per
  // Djan); the header badge above is the always-visible indicator. They stop
  // pointer events so a tap never starts the header drag.
  const paceButtons = ["Slow", "Fast"].map(p => {
    const colors = { Slow: { on: tokens.ink[0], bg: tokens.neutral[0], border: tokens.charcoal.default }, Fast: { on: tokens.red.text, bg: tokens.red.bg, border: tokens.red.border } };
    const active = table.pace === p;
    const col = colors[p];
    // Stamp who set the pace and when, so service's intelligence rail can show
    // "PACE · SLOW — KITCHEN 19:42" instead of an unattributed flag.
    const setPace = () => {
      if (!upd) return;
      const next = active ? "" : p;
      upd(table.id, "pace", next);
      upd(table.id, "paceBy", next ? "kitchen" : null);
      upd(table.id, "paceAt", next ? fmt(new Date()) : null);
    };
    return (
      <button key={p}
        onPointerDown={e => e.stopPropagation()}
        onClick={e => { e.stopPropagation(); setPace(); }}
        style={{
          fontFamily: FONT, fontSize: "8px", letterSpacing: "0.10em", textTransform: "uppercase", padding: dz.paceBtnPad,
          border: `1px solid ${active ? col.border : tokens.ink[4]}`,
          borderRadius: 0, cursor: upd ? "pointer" : "default",
          background: active ? col.bg : tokens.neutral[0], color: active ? col.on : tokens.ink[3],
          transition: "all 0.1s", touchAction: "manipulation",
        }}>{p}</button>
    );
  });

  return (
    <div style={{ border: `1px solid ${CARD_BORDER}`, borderRadius: 0, overflow: "hidden", background: RULE_SOFT, display: "flex", flexDirection: "column", gap: 1, maxHeight: heightCap || undefined }}>

      {/* ── Header (drag handle) ── */}
      <div
        ref={dragHandleRef}
        {...dragListeners}
        onPointerDown={onHeaderPointerDown}
        onClick={onHeaderClick}
        role={dragListeners ? "button" : undefined}
        aria-label={dragListeners ? "Drag to reorder ticket — tap for quick access" : undefined}
        style={{ background: showQuick ? tokens.neutral[50] : tokens.neutral[0], padding: dz.headerPad, display: "flex", alignItems: "flex-start", gap: 8, flexShrink: 0, cursor: quickAccess ? "pointer" : dragListeners ? "grab" : undefined, touchAction: "none" }}
      >
        {dragListeners && dz.showGrip && (
          <span aria-hidden="true" title="Drag to reorder" style={{
            fontFamily: FONT, fontSize: 14, color: tokens.ink[4],
            lineHeight: 1, flexShrink: 0, alignSelf: "center", letterSpacing: -2,
            userSelect: "none",
          }}>⋮⋮</span>
        )}
        <span style={{ fontFamily: FONT, fontSize: table.tableGroup?.length > 1 ? dz.tNumGroup : dz.tNum, fontWeight: 800, color: tokens.ink[0], lineHeight: 1, letterSpacing: "-0.02em", flexShrink: 0 }}>
          {table.displayGroupLabel || table.displayLabel || (table.tableGroup?.length > 1 ? `T${table.tableGroup.join("-")}` : `T${table.id}`)}
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 5, flexWrap: dz.nameWrap, overflow: "hidden" }}>
            {/* No guest name on kitchen tickets (GDPR, per Djan): the pass
                screen faces the dining room. The name stays on reservations
                and the service board, where only staff read it. */}
            <LayoutBadge table={table} profiles={profiles} assignments={assignments} pad={dz.badgePad} fontSize={dz.badgeFont} />
            {table.menuType && <span style={{ fontFamily: FONT, fontSize: dz.badgeFont, fontWeight: 600, letterSpacing: "0.08em", padding: dz.badgePad, borderRadius: 0, background: tokens.ink[5], color: tokens.ink[3], flexShrink: 0 }}>{isShort ? "SHORT" : "LONG"}</span>}
            <span style={{ fontFamily: FONT, fontSize: dz.badgeFont, fontWeight: 600, letterSpacing: "0.08em", padding: dz.badgePad, borderRadius: 0, background: table.lang === "si" ? tokens.red.bg : tokens.green.bg, color: table.lang === "si" ? tokens.red.text : tokens.green.text, border: "1px solid", borderColor: table.lang === "si" ? tokens.red.border : tokens.green.border, flexShrink: 0 }}>{table.lang === "si" ? "SI" : "EN"}</span>
            {/* Pace badge — on compact boards pace is SET from the quick-access
                drawer, but nothing showed it once the drawer closed. The header
                banner is the ticket's always-visible surface, so the active
                pace lives here (same colors as the toggle buttons). */}
            {table.pace && (
              <span style={{
                fontFamily: FONT, fontSize: dz.badgeFont, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase",
                padding: dz.badgePad, borderRadius: 0, flexShrink: 0,
                background: table.pace === "Fast" ? tokens.red.bg : tokens.neutral[0],
                color: table.pace === "Fast" ? tokens.red.text : tokens.ink[0],
                border: `1px solid ${table.pace === "Fast" ? tokens.red.border : tokens.charcoal.default}`,
              }}>{table.pace}</span>
            )}
            {table.birthday && <span style={{ fontSize: "10px" }}>🎂</span>}
            {table.guestType === "hotel" && (() => {
              const rs = Array.isArray(table.rooms) && table.rooms.length ? table.rooms.filter(Boolean) : (table.room ? [table.room] : []);
              return <span style={{ fontFamily: FONT, fontSize: "8px", color: tokens.ink[3], letterSpacing: "0.06em" }}>{rs.length ? `#${rs.join(", ")}` : "Hotel"}</span>;
            })()}
          </div>
          <div style={{ display: "flex", alignItems: "baseline", gap: 6, marginTop: 1, flexWrap: dz.nameWrap, overflow: "hidden", whiteSpace: compact ? "nowrap" : "normal" }}>
            <span style={{ fontFamily: FONT, fontSize: dz.metaFont, fontWeight: 700, color: tokens.ink[0] }}>{seats.length} <span style={{ fontWeight: 400, fontSize: dz.metaSubFont, letterSpacing: "0.06em" }}>PAX</span></span>
            {table.resTime && <span style={{ fontFamily: FONT, fontSize: dz.metaFont, fontWeight: 600, color: tokens.ink[2] }}>{table.resTime}</span>}
            {table.arrivedAt && <span style={{ fontFamily: FONT, fontSize: dz.metaFont, fontWeight: 600, color: tokens.green.border }}>arr. {table.arrivedAt}</span>}
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4, flexShrink: 0 }}>
          <div style={{ fontFamily: FONT, fontSize: dz.counterFont, fontWeight: 700, color: allDone ? tokens.green.border : tokens.ink[0], lineHeight: 1 }}>{firedCount}<span style={{ fontSize: dz.metaSubFont, color: tokens.ink[3], fontWeight: 400 }}>/{totalCourses}</span></div>
          {allDone && durationMins != null && <div style={{ fontFamily: FONT, fontSize: "8px", color: tokens.green.border }}>{durationMins} min</div>}
          {showNextEst && (
            <div style={{ fontFamily: FONT, fontSize: "8px", fontWeight: 600, letterSpacing: "0.06em", whiteSpace: "nowrap", color: nextEst.dueInMin < -2 ? tokens.red.text : tokens.ink[3] }}>
              {nextEst.dueInMin > 1 ? `NEXT ~${nextEst.dueInMin}M` : nextEst.dueInMin >= -2 ? "NEXT DUE" : `OVER ${-nextEst.dueInMin}M`}
            </div>
          )}
          {editable && (
            <button
              onPointerDown={e => e.stopPropagation()}
              onClick={e => { e.stopPropagation(); if (showEdit) cancelDraftNotes(); else setShowEdit(true); }}
              style={{
                fontFamily: FONT, fontSize: "8px", letterSpacing: "0.10em", textTransform: "uppercase", padding: "8px 7px",
                border: `1px solid ${showEdit ? tokens.charcoal.default : tokens.ink[4]}`,
                borderRadius: 0, cursor: "pointer",
                background: showEdit ? tokens.tint.parchment : tokens.neutral[0],
                color: showEdit ? tokens.ink[0] : tokens.ink[3],
                touchAction: "manipulation",
              }}>{showEdit ? "✕ CANCEL" : "✏ EDIT"}</button>
          )}
        </div>
      </div>

      {/* ── Quick access drawer (live board only) — tap header to toggle ── */}
      {quickAccess && showQuick && (() => {
        const qLabel = { fontFamily: FONT, fontSize: "8px", letterSpacing: "0.12em", textTransform: "uppercase", color: tokens.ink[3], flexShrink: 0, minWidth: 30 };
        const qBtn = (active, danger) => ({
          fontFamily: FONT, fontSize: "9px", padding: "5px 8px", borderRadius: 0, cursor: "pointer",
          border: `1px solid ${active ? (danger ? tokens.red.border : tokens.green.border) : tokens.ink[4]}`,
          background: active ? (danger ? tokens.red.bg : tokens.green.bg) : tokens.neutral[0],
          color: active ? (danger ? tokens.red.text : tokens.green.text) : tokens.ink[2],
          fontWeight: active ? 600 : 400, touchAction: "manipulation",
        });
        const allOrdered = (key) => seats.length > 0 && seats.every(s => !!s.extras?.[key]?.ordered);
        return (
          <div style={{ background: tokens.neutral[50], padding: "5px 8px 6px", display: "flex", flexDirection: "column", gap: 5, flexShrink: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <span style={qLabel}>PACE</span>
              {paceButtons}
              <span style={{ flex: 1 }} />
              <button onClick={() => { setShowQuick(false); setQuickPick(null); setShowDietList(false); }} aria-label="Close quick access"
                style={{ ...qBtn(false), padding: "5px 9px", color: tokens.ink[3] }}>✕</button>
            </div>
            {quickExtraDefs.length > 0 && (
              <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
                <span style={qLabel}>ADD</span>
                {quickExtraDefs.map(d => {
                  const active = (optionalSeatMap[d.key] || []).length > 0;
                  const picking = quickPick?.type === "extra" && quickPick.key === d.key;
                  return (
                    <button key={d.key}
                      onClick={() => { setQuickPick(picking ? null : { type: "extra", key: d.key, label: d.label }); setShowDietList(false); }}
                      style={{ ...qBtn(active), ...(picking ? { border: `1px solid ${tokens.charcoal.default}`, fontWeight: 600 } : {}) }}>
                      {d.label}{active ? ` · ${(optionalSeatMap[d.key] || []).length}` : ""}
                    </button>
                  );
                })}
                <button onClick={() => upd(table.id, "birthday", !table.birthday)} style={qBtn(!!table.birthday)}>
                  🎂 Cake
                </button>
              </div>
            )}
            <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
              <span style={qLabel}>DIET</span>
              <button
                onClick={() => { setShowDietList(v => !v); setQuickPick(null); }}
                style={{ ...qBtn(showDietList, true), fontWeight: 600 }}>
                {showDietList ? "✕ Close" : "+ Add restriction"}
              </button>
            </div>
            {showDietList && (
              <div style={{ display: "flex", alignItems: "center", gap: 3, flexWrap: "wrap", paddingTop: 2, borderTop: `1px solid ${RULE_SOFT}` }}>
                {RESTRICTIONS.map(r => (
                  // One tap applies to the whole table (unassigned) — course mods
                  // light up immediately and the ⚠ UNASSIGNED bar lets staff pin
                  // it to a seat afterwards.
                  <button key={r.key}
                    onClick={() => { addKitchenRestr(r.key, null); setShowDietList(false); }}
                    style={qBtn(false, true)}>
                    {r.emoji} {r.label}
                  </button>
                ))}
              </div>
            )}
            {quickPick?.type === "extra" && (
              <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap", paddingTop: 2, borderTop: `1px solid ${RULE_SOFT}` }}>
                <span style={{ ...qLabel, color: tokens.red.text, minWidth: 0 }}>{quickPick.label} →</span>
                <button onClick={() => { setExtraOrdered(quickPick.key, null, !allOrdered(quickPick.key)); }}
                  style={qBtn(allOrdered(quickPick.key))}>All</button>
                {seats.map(s => {
                  const on = !!s.extras?.[quickPick.key]?.ordered;
                  return (
                    <button key={s.id} onClick={() => setExtraOrdered(quickPick.key, s.id, !on)} style={qBtn(on)}>P{s.id}</button>
                  );
                })}
                <button onClick={() => setQuickPick(null)} style={{ ...qBtn(false), color: tokens.ink[3] }}>✕</button>
              </div>
            )}
          </div>
        );
      })()}

      {/* ── Notes banner ── */}
      {table.notes && (
        <div style={{ background: tokens.tint.parchment, padding: dz.rowPad, display: "flex", gap: 6, alignItems: "flex-start", flexShrink: 0 }}>
          <span style={{ fontFamily: FONT, fontSize: "9px", color: tokens.ink[3], flexShrink: 0, lineHeight: 1.4 }}>📋</span>
          <span style={{ fontFamily: FONT, fontSize: "9px", color: tokens.ink[2], lineHeight: 1.35, fontStyle: "italic" }}>{table.notes}</span>
        </div>
      )}

      {/* ── Ad-hoc restriction editor (ticket-preview only) ── */}
      {editable && showEdit && (
        <div style={{ padding: "8px 10px", background: tokens.neutral[0], flexShrink: 0 }}>
          {restrictions.map((r, i) => r.kitchenAdded ? (
            <div key={i} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
              <span style={{ fontFamily: FONT, fontSize: "9px", color: tokens.red.text, fontWeight: 600 }}>
                {restrLabel(r.note)}{r.pos ? ` → P${r.pos}` : " → All"}
              </span>
              <button
                onPointerDown={e => e.stopPropagation()}
                onClick={e => { e.stopPropagation(); removeKitchenRestr(r); }}
                aria-label={`Remove restriction ${restrLabel(r.note)}`}
                style={{ fontFamily: FONT, fontSize: "10px", padding: 0, width: 32, height: 32, display: "inline-flex", alignItems: "center", justifyContent: "center", border: `1px solid ${tokens.red.border}`, borderRadius: 0, cursor: "pointer", background: tokens.neutral[0], color: tokens.red.text, touchAction: "manipulation", flexShrink: 0 }}>✕</button>
            </div>
          ) : null)}
          {!pickingRestr && (
            <>
              <div style={{ fontFamily: FONT, fontSize: "8px", letterSpacing: "0.14em", textTransform: "uppercase", color: tokens.ink[3], marginBottom: 6 }}>ADD RESTRICTION</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                {RESTRICTIONS.map(r => (
                  <button key={r.key}
                    onPointerDown={e => e.stopPropagation()}
                    onClick={e => { e.stopPropagation(); setPickingRestr(r.key); }}
                    style={{ fontFamily: FONT, fontSize: "9px", padding: "8px 8px", border: `1px solid ${tokens.ink[4]}`, borderRadius: 0, cursor: "pointer", background: tokens.neutral[0], color: tokens.ink[2], touchAction: "manipulation" }}>
                    {r.emoji} {r.label}
                  </button>
                ))}
                <button
                  onPointerDown={e => e.stopPropagation()}
                  onClick={e => { e.stopPropagation(); setPickingRestr("custom"); }}
                  style={{ fontFamily: FONT, fontSize: "9px", padding: "8px 8px", border: `1px solid ${tokens.ink[4]}`, borderRadius: 0, cursor: "pointer", background: tokens.neutral[0], color: tokens.ink[3], touchAction: "manipulation" }}>
                  + Custom
                </button>
              </div>
            </>
          )}
          {pickingRestr && pickingRestr !== "custom" && (
            <div>
              <div style={{ fontFamily: FONT, fontSize: "9px", color: tokens.ink[2], marginBottom: 6 }}>
                {restrLabel(pickingRestr)} → assign to:
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                <button onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); addKitchenRestr(pickingRestr, null); }}
                  style={{ fontFamily: FONT, fontSize: "9px", padding: "8px 10px", border: `1px solid ${tokens.charcoal.default}`, borderRadius: 0, cursor: "pointer", background: tokens.charcoal.default, color: tokens.neutral[0], fontWeight: 700, touchAction: "manipulation" }}>All</button>
                {seats.map(s => (
                  <button key={s.id} onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); addKitchenRestr(pickingRestr, s.id); }}
                    style={{ fontFamily: FONT, fontSize: "9px", padding: "8px 10px", border: `1px solid ${tokens.red.border}`, borderRadius: 0, cursor: "pointer", background: tokens.neutral[0], color: tokens.red.text, fontWeight: 700, touchAction: "manipulation" }}>P{s.id}</button>
                ))}
                <button onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); setPickingRestr(null); }}
                  style={{ fontFamily: FONT, fontSize: "9px", padding: "8px 8px", border: `1px solid ${tokens.ink[4]}`, borderRadius: 0, cursor: "pointer", background: tokens.neutral[0], color: tokens.ink[3], touchAction: "manipulation" }}>cancel</button>
              </div>
            </div>
          )}
          {pickingRestr === "custom" && (
            <div>
              <input
                value={customNote}
                onChange={e => setCustomNote(e.target.value)}
                placeholder="e.g. No Ricotta"
                onPointerDown={e => e.stopPropagation()}
                style={{ fontFamily: FONT, fontSize: "10px", padding: "5px 8px", border: `1px solid ${tokens.ink[4]}`, borderRadius: 0, width: "100%", marginBottom: 6, boxSizing: "border-box" }}
              />
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                <button onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); addKitchenRestr(customNote, null); }}
                  style={{ fontFamily: FONT, fontSize: "9px", padding: "8px 10px", border: `1px solid ${tokens.charcoal.default}`, borderRadius: 0, cursor: "pointer", background: tokens.charcoal.default, color: tokens.neutral[0], fontWeight: 700, touchAction: "manipulation" }}>All</button>
                {seats.map(s => (
                  <button key={s.id} onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); addKitchenRestr(customNote, s.id); }}
                    style={{ fontFamily: FONT, fontSize: "9px", padding: "8px 10px", border: `1px solid ${tokens.red.border}`, borderRadius: 0, cursor: "pointer", background: tokens.neutral[0], color: tokens.red.text, fontWeight: 700, touchAction: "manipulation" }}>P{s.id}</button>
                ))}
                <button onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); setPickingRestr(null); setCustomNote(""); }}
                  style={{ fontFamily: FONT, fontSize: "9px", padding: "8px 8px", border: `1px solid ${tokens.ink[4]}`, borderRadius: 0, cursor: "pointer", background: tokens.neutral[0], color: tokens.ink[3], touchAction: "manipulation" }}>cancel</button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Seats ── */}
      <div style={{ background: tokens.neutral[0], padding: dz.rowPad, flexShrink: 0 }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "3px 6px" }}>
        {seats.map(s => {
            const p = s.pairing && s.pairing !== "—" ? s.pairing : null;
            const pour = seatPourMode(s);
            const restrList = restrictions.filter(r => r.pos === s.id).map(r => r.note).filter(Boolean);
            const restrShort = k => { const d = RESTRICTIONS.find(r => r.key === k); return d ? d.label : k; };
            const gs = s.gender === "Mr" ? tokens.gender.male : s.gender === "Mrs" ? tokens.gender.female : null;
            return (
              // ONE box per seat: P-number, gender, pairing AND the seat's
              // restrictions all ride inside the same chip (per Djan, 18.07 —
              // the restriction used to float beside the box as bare red
              // text). A restricted seat's chip borders red so it still reads
              // as an alert at panel distance.
              <span key={s.id} style={{
                fontFamily: FONT, fontSize: dz.seatFont, fontWeight: 700, padding: dz.seatChipPad, borderRadius: 0,
                background: p ? (pairingBg[p] || tokens.ink[5]) : tokens.ink[5],
                color: p ? (pairingColor[p] || tokens.ink[2]) : tokens.ink[2],
                border: `1px solid ${restrList.length > 0 ? tokens.red.border : tokens.ink[4]}`,
                display: "inline-flex", alignItems: "center", gap: compact ? 3 : 4,
                whiteSpace: "nowrap",
              }}>
                P{s.id}
                {gs && <span style={{ fontSize: "7px", fontWeight: 700, padding: "0 3px", background: gs.bg, color: gs.text, letterSpacing: 0 }}>{compact ? (s.gender === "Mr" ? "M" : "F") : s.gender}</span>}
                {/* the plate the candle goes on */}
                {table.birthday && s.celebrating && <span title="Birthday guest">🎂</span>}
                {p ? ` · ${pLabel(p)}` : ""}
                {/* No pairing, but not silent either: BTG/BTB is how this
                    chair is drinking, and the pass paces the wine service on
                    it. seatPourMode guarantees it never prints beside a
                    pairing. */}
                {pour && (
                  <span title={POUR_MODE_TITLE[pour]} style={{ color: tokens.ink[2], letterSpacing: "0.06em" }}>
                    {" · "}{POUR_MODE_LABEL[pour]}
                  </span>
                )}
                {restrList.length > 0 && (
                  <span style={{ color: tokens.red.text, letterSpacing: "0.06em" }}>
                    {" · "}{restrList.map(restrShort).join(" · ")}
                  </span>
                )}
              </span>
            );
          })}
        </div>

        {/* Unassigned restrictions — tap to assign to a seat. A restriction
            pinned to a position that matches NO live seat id (chair-identity
            seats are non-contiguous; a mid-service resize can drop a P) is
            treated as unassigned too — it used to match neither the seat
            chips above nor this strip and the allergy silently vanished
            from every kitchen surface. */}
        {(() => {
          const unassigned = unassignedGroups;
          if (unassigned.length === 0) return null;
          return (
            <div style={{ marginTop: compact ? 3 : 7, paddingTop: compact ? 3 : 7, borderTop: `1px solid ${RULE_SOFT}` }}>
              <div style={{ display: "flex", gap: compact ? 4 : 6, flexWrap: "wrap", alignItems: "center" }}>
                <span style={{ fontFamily: FONT, fontSize: "8px", letterSpacing: "0.12em", color: tokens.red.text, textTransform: "uppercase", flexShrink: 0 }}>⚠ UNASSIGNED</span>
                {unassigned.map(g => (
                  // One chip per PERSON — every restriction that guest carries,
                  // pinned to a chair together.
                  <span
                    key={g.key}
                    onClick={() => setAssigningRestrIdx(assigningRestrIdx === g.key ? null : g.key)}
                    style={{
                      fontFamily: FONT, fontSize: "8px", padding: dz.assignBtnPad, borderRadius: 0,
                      border: `1px solid ${tokens.red.border}`,
                      background: assigningRestrIdx === g.key ? tokens.red.text : tokens.red.bg,
                      color: assigningRestrIdx === g.key ? tokens.neutral[0] : tokens.red.text,
                      fontWeight: 500, cursor: "pointer", userSelect: "none", touchAction: "manipulation",
                    }}
                  >{g.notes.map(restrLabel).join(" · ")} {assigningRestrIdx === g.key ? "→ pick seat" : "→"}</span>
                ))}
              </div>
              {assigningRestrIdx !== null && (
                <div style={{ display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center", marginTop: 5 }}>
                  <span style={{ fontFamily: FONT, fontSize: "8px", color: tokens.red.text, flexShrink: 0 }}>ASSIGN TO:</span>
                  {seats.map(s => (
                    <button key={s.id} onClick={() => assignRestrToSeat(s.id)} style={{
                      fontFamily: FONT, fontSize: "9px", fontWeight: 700, padding: dz.assignBtnPad,
                      border: `1px solid ${tokens.red.border}`, borderRadius: 0, cursor: "pointer",
                      background: tokens.neutral[0], color: tokens.red.text, touchAction: "manipulation",
                    }}>P{s.id}</button>
                  ))}
                  <button onClick={() => setAssigningRestrIdx(null)} style={{
                    fontFamily: FONT, fontSize: "9px", padding: dz.assignBtnPad,
                    border: `1px solid ${tokens.ink[4]}`, borderRadius: 0, cursor: "pointer",
                    background: tokens.neutral[0], color: tokens.ink[3], touchAction: "manipulation",
                  }}>cancel</button>
                </div>
              )}
            </div>
          );
        })()}
      </div>

      {/* ── "Table is set" banner — service raised courseReady; stays until
             this course fires (clearing the overlay alert does NOT clear it). */}
      {table.courseReady && !log[table.courseReady.key]?.firedAt && (
        <div style={{
          display: "flex", alignItems: "center", gap: 8, padding: dz.rowPad, flexShrink: 0,
          background: tokens.tint.parchment, borderTop: `1px solid ${tokens.signal.active}`,
          borderBottom: `1px solid ${tokens.signal.active}`,
        }}>
          <span style={{ fontFamily: FONT, fontSize: "10px", color: tokens.signal.active, flexShrink: 0 }}>●</span>
          <span style={{
            fontFamily: FONT, fontSize: dz.courseFont, fontWeight: 700, letterSpacing: "0.08em",
            textTransform: "uppercase", color: tokens.ink[0],
            minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
          }}>
            SET FOR C{String(table.courseReady.index).padStart(2, "0")} · {table.courseReady.name}
          </span>
          <span style={{ fontFamily: FONT, fontSize: "9px", color: tokens.ink[3], marginLeft: "auto", flexShrink: 0 }}>
            {table.courseReady.at}
          </span>
        </div>
      )}

      {/* ── Courses ──
          Height-capped and scrolling on the live board: the ticket follows the
          menu down as courses fire, so a 19-course table occupies exactly as
          much wall as a 6-course one and every ticket stays the same size.
          Fired courses scroll off the top rather than disappearing — scroll up
          and the whole night is still there. The ticket EDITOR is exempt: it is
          a document you read end to end, not a pass surface. */}
      <div
        ref={courseListRef}
        data-course-list=""
        style={{
          display: "flex", flexDirection: "column", gap: 1,
          ...(showActionBar
            ? {
                // The one elastic section of the ticket: under a heightCap it
                // is the only sibling that may shrink (the rest are
                // flexShrink: 0), so the header, the banners and the FIRE bar
                // keep their size and the courses absorb the whole difference.
                // The floor keeps a few rows readable if a ticket's chrome ever
                // eats the cap; past that the ticket outgrows the cap and the
                // board scrolls — the honest failure, not a clipped FIRE.
                ...(heightCap
                  ? { flex: "1 1 auto", minHeight: 96 }
                  : { maxHeight: dz.courseListMax }),
                overflowY: "auto", overscrollBehavior: "contain", touchAction: "pan-y",
              }
            : {}),
        }}
      >
        {editableCourseEntries.map((entry, idx) => {
          const course = entry.rawCourse;
          const key = course.course_key || `course_${idx}`;
          // Optional dish nobody has ordered yet — visible in edit mode only,
          // to carry restrictions/notes forward to the moment it IS added.
          const pending = !!entry.pending;
          const fired = !pending && !!log[key];
          const firedAt = pending ? null : log[key]?.firedAt;

          // Kitchen layout item (when this table's assigned kitchen layout
          // contains this course). It can override the display name and turn
          // off restriction/pairing/seat/course-note overlays per course.
          const kitchenItem = kitchenItemByCourseKey[key] || null;
          const layoutName = kitchenItem?.kitchenDisplayName?.trim?.() || "";
          const showRestrictions = kitchenItem ? kitchenItem.showRestrictions !== false : true;
          const showSeatNotes    = kitchenItem ? kitchenItem.showSeatNotes    !== false : true;
          const showCourseNotes  = kitchenItem ? kitchenItem.showCourseNotes  !== false : true;
          const showPairingAlert = kitchenItem ? kitchenItem.showPairingAlert !== false : true;

          const baseName = layoutName || course.menu?.name || key;
          const kcNotePreview = kitchenCourseNotes[key] || {};
          const mods = (() => {
            const counts = {};
            if (showRestrictions && !fired) {
              // Count per GUEST, not per seat: an unassigned restriction is one
              // prospective guest and reads "1×" from entry, not "N×" broadcast
              // across every chair until it's pinned to a seat.
              // Per-ticket text overrides (edited in the ticket editor, saved
              // on the reservation) rewrite the derived label for THIS table
              // only — admin course config stays the source for everyone else.
              // An optional/celebration dish only carries the restrictions of
              // the guests actually having it.
              const restrCounts = overrideModCounts(
                courseRestrictionModCounts(course, seats, restrictions, servedSeatIdsForCourse(course)), kcNotePreview);
              if (restrCounts) Object.assign(counts, restrCounts);
            }
            // Per-course quick-note presets are applied in reservations mode
            // and stored as { [label]: count }. Merge them in so they render
            // alongside restriction-derived mods using the same Nx format.
            if (!fired && kcNotePreview.presets && typeof kcNotePreview.presets === "object") {
              Object.entries(kcNotePreview.presets).forEach(([label, n]) => {
                const inc = Number(n) || 0;
                if (inc <= 0) return;
                counts[label] = (counts[label] || 0) + inc;
              });
            }
            return Object.keys(counts).length > 0 ? counts : null;
          })();
          const extraLabel = (() => {
            if (!showSeatNotes) return null;
            const optKey = optionalKeyForCourse(course);
            if (!optKey) return null;
            const orderedSeats = optionalSeatMap[optKey] || [];
            if (orderedSeats.length === 0) return null;
            const isBirthdayCake = table.birthday && normCategory(course) === "celebration";
            const dish = { key: optKey, id: optKey };
            // Who splits with whom, spelled out: "P1+P2 SHARE · P3·W". The
            // ticket used to append one "Share" to the whole line, which
            // could not say which chairs were splitting or how many plates
            // to start.
            const mark = (s) => {
              const p = extraPairingForSeat(s, dish, optionalPairings);
              return `P${s.id}${p ? `·${p}` : ""}`;
            };
            const byId = new Map(orderedSeats.map(s => [Number(s.id), s]));
            const marks = isBirthdayCake
              ? "ALL"
              : shareGroups(orderedSeats.map(s => ({
                  id: s.id,
                  // only chairs that actually have the dish can split it
                  mates: shareMates(s.extras?.[optKey]?.sharedWith).filter(m => byId.has(m)),
                }))).map(group => group.length > 1
                  ? `${group.map(id => mark(byId.get(id))).join("+")} SHARE`
                  : mark(byId.get(group[0]))).join(" · ");
            return marks + ((optKey === "cake" && table.cakeNote) ? ` — ${table.cakeNote}` : "");
          })();

          // Optional drink pairing alert — only shown for the Crayfish course;
          // all other courses with optional_pairing_flag are not surfaced on the ticket.
          const pairingAlert = (() => {
            if (!showPairingAlert) return null;
            const pKey = normFlag(course?.optional_pairing_flag);
            if (!pKey) return null;
            if (normFlag(course?.course_key) !== "crayfish") return null;
            return optionalPairingAlertByPairingKey[pKey] || null;
          })();

          const kcNote = kcNotePreview;
          const displayName = kcNote.name || baseName;
          const draftEntry = draftNotes[key] || {};
          const draftPresets = draftEntry.presets || {};
          const draftOverrides = draftEntry.modOverrides || {};
          // Base (pre-override) restriction texts this course derives from the
          // guest's dietaries — the rows the editor exposes for rewriting.
          const restrModBase = (editable && showEdit)
            ? courseRestrictionModCounts(course, seats, restrictions)
            : null;
          const restrModEntries = Object.entries(restrModBase || {});
          // A course with no restriction of its own still needs somewhere to
          // put a free note; so does one that already carries a note from
          // before the fields merged (or it would be stranded, unreadable and
          // uneditable, on the reservation).
          const showPlainNote = (editable && showEdit)
            && (restrModEntries.length === 0 || !!draftEntry.note);
          const chips = (editable && showEdit) ? (quickNotes[key] || []) : [];
          const draftHasAny = draftEntry.name || draftEntry.note
            || Object.keys(draftPresets).length > 0
            || Object.values(draftOverrides).some(v => String(v || "").trim());

          const isNextFire = !fired && !pending && nextFire?.key === key;

          // The digestivo line belongs ABOVE this course when admin anchored
          // it here AND somebody at the table actually ordered one. Both
          // conditions, every time: an anchor with no order is a line about
          // nothing, and an order with no anchor has nowhere to go (the
          // admin panel says so where the buttons are configured).
          const showDigestivo = digestivoOrders.length > 0 && isDigestivoAnchor(course, digestivoAnchors);

          return (
            <Fragment key={key}>
            {showDigestivo && (
              // Built to the course row's own anatomy — glyph column, name
              // line, detail wrapping underneath — because the pass reads it
              // in the same scan as the courses around it. What sets it apart
              // is what it IS: the ◑ in place of the fire circle and the inset
              // fill say "service line", not a plate this row can fire. The
              // parchment band with the charcoal edge it used to wear is the
              // ticket's NEXT-DUE highlight, so every digestivo looked like
              // the course about to go out, and the row it sat above did not.
              <div data-digestivo-line="" style={{
                background: tokens.ink[5],
                borderLeft: "4px solid transparent",
                flexShrink: 0,
                display: "flex", alignItems: "center", gap: dz.courseGap,
                padding: dz.coursePad,
              }}>
                <span style={{
                  fontFamily: FONT, fontSize: dz.courseGlyph, color: tokens.ink[3],
                  flexShrink: 0, lineHeight: 1,
                }}>◑</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{
                    fontFamily: FONT, fontSize: dz.courseFont, fontWeight: 700,
                    lineHeight: dz.courseLH, color: tokens.ink[2], letterSpacing: "0.02em",
                  }}>
                    <span>DIGESTIVO</span>
                    <span style={{
                      fontFamily: FONT, fontSize: "8px", fontWeight: 400,
                      color: tokens.ink[3], marginLeft: 6,
                    }}>{digestivoTotal}×</span>
                  </div>
                  {/* One segment per seat, wrapping the way a course's mods
                      do. The single line this replaces ellipsized, and a pass
                      reading "P1 Amaro (Pelinkovec), Coffee (Espr…" is missing
                      exactly the drink it has to pour. */}
                  <div style={{ marginTop: 2, display: "flex", flexWrap: "wrap", gap: "2px 8px" }}>
                    {digestivoOrders.map(({ seatId, names }) => (
                      <span key={seatId} style={{
                        fontFamily: FONT, fontSize: dz.modsFont, fontWeight: 600, color: tokens.ink[2],
                      }}>P{seatId} {names.join(", ")}</span>
                    ))}
                  </div>
                </div>
              </div>
            )}
            <div ref={isNextFire ? nextCourseRef : undefined} style={{
              background: fired ? tokens.green.bg : pending ? tokens.neutral[50] : isNextFire ? tokens.tint.parchment : tokens.neutral[0],
              borderLeft: fired ? `4px solid ${tokens.green.border}` : kcNote.name || kcNote.note ? `4px solid ${tokens.red.text}` : isNextFire ? `4px solid ${tokens.charcoal.default}` : "4px solid transparent",
              flexShrink: 0,
            }}>
              <div
                onPointerDown={onCoursePointerDown}
                // The row tap survives for OUT-OF-ORDER work (fire C5 before
                // C4, take one back) — FIRE/SET/UNDO below drive the normal
                // path. It is guarded so a tap that ends a scroll of this list
                // can never fire a course by accident.
                onClick={(e) => {
                  if (pending || (editable && showEdit)) return;
                  if (courseTapWasScroll(e)) return;
                  fired ? unfire(key) : fire(key);
                }}
                style={{ display: "flex", alignItems: "center", padding: dz.coursePad, gap: dz.courseGap, cursor: editable && showEdit ? "default" : "pointer" }}>
                <span style={{ fontFamily: FONT, fontSize: dz.courseGlyph, color: fired ? tokens.green.border : tokens.ink[4], flexShrink: 0, lineHeight: 1 }}>{fired ? "✓" : pending ? "＋" : "○"}</span>
                {(() => {
                  const hasSub = (pairingAlert || mods || (kcNote.note && showCourseNotes)) && !fired;
                  const modSegments = !hasSub ? [] : [
                    pairingAlert && { text: pairingAlert, color: tokens.ink[3] },
                    ...(mods ? Object.entries(mods).map(([mod, count]) => ({ text: `${count}× ${mod}`, color: tokens.red.text })) : []),
                    (kcNote.note && showCourseNotes) ? { text: `⚑ ${kcNote.note}`, color: tokens.red.text } : null,
                  ].filter(Boolean);
                  // Dietaries/mods go UNDER the course name and wrap (per Djan,
                  // 31.08). Beside the name they had to ellipsize, and a
                  // restriction cut to "NO HAZELN…" is not one the pass can
                  // cook from. Only rows carrying a mod pay the extra line, and
                  // the height-capped course list absorbs it.
                  return (
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{
                        fontFamily: FONT, fontSize: dz.courseFont, fontWeight: 700, lineHeight: dz.courseLH,
                        color: fired ? tokens.ink[4] : kcNote.name ? tokens.red.text : pending ? tokens.ink[2] : tokens.ink[0],
                        textDecoration: fired ? "line-through" : "none",
                        letterSpacing: "0.02em",
                      }}>
                        {displayName}
                        {kcNote.name && <span style={{ fontFamily: FONT, fontSize: "8px", fontWeight: 400, color: tokens.ink[3], marginLeft: 5 }}>({baseName})</span>}
                        {pending && <span style={{ fontFamily: FONT, fontSize: "7px", fontWeight: 600, letterSpacing: "0.10em", color: tokens.ink[3], border: `1px solid ${tokens.ink[4]}`, padding: "0 3px", marginLeft: 6 }}>NOT ADDED</span>}
                        {extraLabel && <span style={{ fontFamily: FONT, fontSize: "8px", fontWeight: 400, color: tokens.ink[4], marginLeft: 6 }}>{extraLabel}</span>}
                      </div>
                      {modSegments.length > 0 && (
                        <div style={{ marginTop: 2, display: "flex", flexWrap: "wrap", gap: "2px 8px" }}>
                          {modSegments.map((seg, i) => (
                            <span key={i} style={{ fontFamily: FONT, fontSize: dz.modsFont, color: seg.color, fontWeight: 600 }}>{seg.text}</span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}
                {firedAt && <span style={{ fontFamily: FONT, fontSize: 9, color: tokens.green.border, fontWeight: 700, flexShrink: 0 }}>{firedAt}</span>}
              </div>
              {editable && showEdit && (
                <div onPointerDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()} style={{ padding: "0 10px 8px 28px", display: "flex", flexDirection: "column", gap: 5, background: draftHasAny ? tokens.red.bg : "transparent" }}>
                  {/* ONE bar per line the ticket shows. The applied
                      restriction text is WRITTEN IN, not dangled as a
                      placeholder, so staff extend what the kitchen already
                      reads instead of retyping it from memory. ↺ restores the
                      admin-configured default. A course carrying no
                      restriction gets a plain note bar in its place — the
                      separate note field and the dish-rename field are gone. */}
                  {restrModEntries.map(([mod, count]) => {
                    const draft = draftOverrides[mod];
                    const touched = typeof draft === "string";
                    return (
                      <div key={mod} style={{ display: "flex", alignItems: "center", gap: 5 }}>
                        <span style={{ fontFamily: FONT, fontSize: "9px", fontWeight: 700, color: tokens.red.text, flexShrink: 0 }}>{count}×</span>
                        <input
                          value={touched ? draft : mod}
                          onChange={e => setDraftModOverride(key, mod, e.target.value)}
                          placeholder={mod}
                          aria-label={`Restriction text for ${mod}`}
                          style={{ fontFamily: FONT, fontSize: "10px", padding: "8px 7px", border: `1px solid ${touched && draft.trim() ? tokens.red.border : tokens.ink[4]}`, borderRadius: 0, flex: 1, minWidth: 0, boxSizing: "border-box", background: touched && draft.trim() ? tokens.red.bg : tokens.neutral[0] }}
                        />
                        {touched && (
                          <button
                            onPointerDown={e => e.stopPropagation()}
                            onClick={e => { e.stopPropagation(); clearDraftModOverride(key, mod); }}
                            aria-label={`Reset restriction text for ${mod}`}
                            title="Reset to default"
                            style={{ fontFamily: FONT, fontSize: "10px", padding: 0, width: 30, height: 30, display: "inline-flex", alignItems: "center", justifyContent: "center", border: `1px solid ${tokens.red.border}`, borderRadius: 0, cursor: "pointer", background: tokens.neutral[0], color: tokens.red.text, touchAction: "manipulation", flexShrink: 0 }}>↺</button>
                        )}
                      </div>
                    );
                  })}
                  {showPlainNote && (
                    <input
                      value={draftEntry.note || ""}
                      onChange={e => updateDraftEntry(key, { note: e.target.value })}
                      placeholder="Note (e.g. No Ricotta)…"
                      style={{ fontFamily: FONT, fontSize: "10px", padding: "8px 7px", border: `1px solid ${tokens.ink[4]}`, borderRadius: 0, width: "100%", boxSizing: "border-box" }}
                    />
                  )}
                  {chips.length > 0 && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                      {chips.map(chip => {
                        const count = draftPresets[chip] || 0;
                        const active = count > 0;
                        return (
                          <button key={chip}
                            onPointerDown={e => e.stopPropagation()}
                            onClick={e => { e.stopPropagation(); bumpDraftPreset(key, chip); }}
                            onContextMenu={e => { e.preventDefault(); if (active) clearDraftPreset(key, chip); }}
                            title={active ? "Click to add another, right-click × to clear" : "Click to apply"}
                            style={{
                              fontFamily: FONT, fontSize: 9, letterSpacing: 0.3, padding: "6px 9px",
                              border: `1px solid ${active ? tokens.red.border : tokens.ink[4]}`,
                              borderRadius: 0, cursor: "pointer", touchAction: "manipulation",
                              background: active ? tokens.red.bg : tokens.neutral[0],
                              color: active ? tokens.red.text : tokens.ink[2],
                              fontWeight: active ? 600 : 400,
                            }}>
                            {active && <span style={{ marginRight: 4, fontWeight: 700 }}>{count}×</span>}
                            {chip}
                            {active && (
                              <span
                                role="button"
                                tabIndex={0}
                                onClick={e => { e.stopPropagation(); clearDraftPreset(key, chip); }}
                                onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.stopPropagation(); e.preventDefault(); clearDraftPreset(key, chip); } }}
                                aria-label={`Clear ${chip}`}
                                style={{ marginLeft: 4, color: tokens.red.border, cursor: "pointer", fontSize: 12, lineHeight: 1, display: "inline-block" }}
                              >×</span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {draftHasAny && (
                    <button
                      onPointerDown={e => e.stopPropagation()}
                      onClick={e => { e.stopPropagation(); clearDraftEntry(key); }}
                      style={{ fontFamily: FONT, fontSize: 9, padding: "6px 8px", border: `1px solid ${tokens.red.border}`, borderRadius: 0, cursor: "pointer", background: tokens.neutral[0], color: tokens.red.text, alignSelf: "flex-start", touchAction: "manipulation" }}>Clear this course</button>
                  )}
                </div>
              )}
            </div>
            </Fragment>
          );
        })}
      </div>

      {/* ── FIRE / SET / UNDO ──
          The pass's three verbs, weighted by how often they are used and how
          costly a mistake is: FIRE takes the room, SET is secondary, UNDO is
          deliberately the smallest target on the ticket. They act on the next
          unfired course and the last-fired one, so the common path never needs
          the chef to aim at a 12px row. */}
      {showActionBar && !allDone && (
        <div
          onPointerDown={e => e.stopPropagation()}
          style={{ display: "flex", gap: 1, background: RULE_SOFT, flexShrink: 0 }}
        >
          {/* Two lines, not "FIRE — Sour Soup" on one: at five columns the
              single line ellipsized into "FIRE — SOUR SO…", which hides the
              only thing the chef needs to check before committing. The verb
              stays large and the dish gets the full width beneath it. */}
          <button
            disabled={!nextFire}
            aria-label={nextFire ? `Fire ${nextFire.name}` : "All courses fired"}
            onClick={e => { e.stopPropagation(); if (nextFire) fire(nextFire.key); }}
            style={{
              flex: 5, minWidth: 0, fontFamily: FONT, padding: dz.firePad,
              border: "none", borderRadius: 0, cursor: nextFire ? "pointer" : "default",
              background: nextFire ? tokens.charcoal.default : tokens.neutral[50],
              color: nextFire ? tokens.neutral[0] : tokens.ink[4],
              display: "flex", flexDirection: "column", alignItems: "center", gap: 1,
              overflow: "hidden", touchAction: "manipulation",
            }}
          >
            <span style={{ fontSize: dz.fireFont, fontWeight: 800, letterSpacing: "0.14em", lineHeight: 1 }}>
              {nextFire ? "FIRE" : "ALL FIRED"}
            </span>
            {nextFire && (
              <span style={{
                fontSize: dz.setFont, fontWeight: 600, letterSpacing: "0.04em", lineHeight: 1.15,
                textTransform: "uppercase", maxWidth: "100%",
                overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
              }}>{nextFire.name}</span>
            )}
          </button>
          <button
            disabled={!nextFire}
            onClick={e => { e.stopPropagation(); setNext(nextFire); }}
            title={table.courseReady?.key === nextFire?.key ? "Take back the SET signal" : "Tell service this course is set"}
            style={{
              flex: 2, minWidth: 0, fontFamily: FONT, fontSize: dz.setFont, fontWeight: 700,
              letterSpacing: "0.08em", textTransform: "uppercase", padding: dz.firePad,
              border: "none", borderRadius: 0, cursor: nextFire ? "pointer" : "default",
              background: table.courseReady?.key === nextFire?.key ? tokens.tint.parchment : tokens.neutral[0],
              color: nextFire ? tokens.ink[0] : tokens.ink[4],
              whiteSpace: "nowrap", touchAction: "manipulation",
            }}
          >{table.courseReady?.key === nextFire?.key ? "SET ✓" : "SET"}</button>
          <button
            disabled={!undoTarget}
            onClick={e => { e.stopPropagation(); runUndo(); }}
            title={undoLabel}
            aria-label={undoLabel}
            style={{
              flex: 1, minWidth: 0, fontFamily: FONT, fontSize: dz.undoFont, fontWeight: 600,
              letterSpacing: "0.06em", textTransform: "uppercase", padding: dz.firePad,
              border: "none", borderRadius: 0, cursor: undoTarget ? "pointer" : "default",
              background: tokens.neutral[0], color: undoTarget ? tokens.ink[3] : tokens.ink[5],
              whiteSpace: "nowrap", touchAction: "manipulation",
            }}
          >UNDO</button>
        </div>
      )}

      {/* ── Save / cancel bar (ticket-preview only) ── */}
      {editable && showEdit && (
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 6, padding: "10px 10px 12px", background: tokens.neutral[0], flexShrink: 0 }}>
          <button
            onPointerDown={e => e.stopPropagation()}
            onClick={e => { e.stopPropagation(); cancelDraftNotes(); }}
            style={{ fontFamily: FONT, fontSize: "9px", letterSpacing: "0.12em", textTransform: "uppercase", padding: "8px 16px", border: `1px solid ${tokens.ink[4]}`, borderRadius: 0, cursor: "pointer", background: tokens.neutral[0], color: tokens.ink[3], touchAction: "manipulation" }}>CANCEL</button>
          <button
            onPointerDown={e => e.stopPropagation()}
            onClick={e => { e.stopPropagation(); saveDraftNotes(); }}
            style={{ fontFamily: FONT, fontSize: "9px", letterSpacing: "0.12em", textTransform: "uppercase", padding: "8px 20px", border: `1px solid ${tokens.charcoal.default}`, borderRadius: 0, cursor: "pointer", background: tokens.charcoal.default, color: tokens.neutral[0], fontWeight: 600, touchAction: "manipulation" }}>SAVE</button>
        </div>
      )}

      {/* ── Done footer ── */}
      {allDone && (() => {
        const fmtDuration = (mins) => {
          if (mins == null) return null;
          const h = Math.floor(mins / 60), m = mins % 60;
          return h > 0 ? `${h}h ${m}m` : `${m}m`;
        };
        const timeRange = table.arrivedAt && lastFiredAt ? `${table.arrivedAt}–${lastFiredAt}` : null;
        const durLabel  = fmtDuration(durationMins);
        return (
          <div style={{ background: tokens.green.bg, borderTop: `2px solid ${tokens.green.border}`, padding: dz.footerPad, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexShrink: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontFamily: FONT, fontSize: 13, color: tokens.green.border }}>✓</span>
              <div style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                {durLabel && <span style={{ fontFamily: FONT, fontSize: 10, color: tokens.green.border, fontWeight: 700, letterSpacing: 0.5 }}>{durLabel}</span>}
                {timeRange && <span style={{ fontFamily: FONT, fontSize: 9, color: tokens.green.text, letterSpacing: 0.3 }}>{timeRange}</span>}
                {!durLabel && !timeRange && <span style={{ fontFamily: FONT, fontSize: 10, color: tokens.green.border, fontWeight: 700, letterSpacing: 1 }}>COMPLETE</span>}
              </div>
            </div>
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              {/* UNDO survives completion — the action bar is gone by now, and
                  a mis-tapped last course must not need a hunt through the
                  scrolled list to take back. */}
              {showActionBar && undoTarget && (
                <button
                  onClick={e => { e.stopPropagation(); runUndo(); }}
                  title={undoLabel}
                  aria-label={undoLabel}
                  style={{
                    fontFamily: FONT, fontSize: compact ? 8 : 9, letterSpacing: compact ? 1 : 1.5, padding: dz.archiveBtnPad,
                    border: `1px solid ${tokens.ink[4]}`, borderRadius: 0, cursor: "pointer",
                    background: tokens.neutral[0], color: tokens.ink[3], textTransform: "uppercase", touchAction: "manipulation",
                  }}
                >Undo</button>
              )}
              <button
                onClick={e => { e.stopPropagation(); upd && upd(table.id, "kitchenArchived", true); }}
                style={{
                  fontFamily: FONT, fontSize: compact ? 8 : 9, letterSpacing: compact ? 1 : 1.5, padding: dz.archiveBtnPad,
                  border: `1px solid ${tokens.green.border}`, borderRadius: 0, cursor: "pointer",
                  background: tokens.neutral[0], color: tokens.green.border, textTransform: "uppercase", touchAction: "manipulation",
                }}
              >Archive</button>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

export function SortableTicket({ table, menuCourses, upd, isDragging, anyDragging, profiles = [], assignments = {}, compact = false, wall = false, narrow = false, quickAccess = false, heightCap = null, roomGaps = [], historyGaps = [] }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition } = useSortable({
    id: table.id,
  });
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      style={{
        // Fill the grid cell so ticket width tracks the column count.
        width: "100%", minWidth: 0,
        // The hole the lifted ticket left, drawn as an outline rather than a
        // border so marking it costs the slot no height.
        ...(isDragging ? {
          outline: `2px dashed ${tokens.green.border}`, outlineOffset: "-2px",
          background: tokens.green.bg,
        } : null),
        // Only apply transform while a drag is active — prevents stale transforms
        // from persisting after drag ends and causing cards to appear displaced.
        transform: anyDragging && transform ? `translate3d(${Math.round(transform.x)}px, ${Math.round(transform.y)}px, 0)` : undefined,
        transition: isDragging ? 'none' : (anyDragging ? transition : undefined),
        userSelect: "none", WebkitUserSelect: "none",
        touchAction: "pan-y",
      }}
    >
      {/* Lifting a ticket used to swap it for a 120px ghost, so its slot
          collapsed and the whole grid reflowed UNDER the finger the instant
          the drag began — the tickets you were aiming at moved away as you
          reached them. The ticket stays mounted and merely goes invisible:
          the slot keeps its exact size and nothing below it shifts. */}
      <div style={{
        visibility: isDragging ? "hidden" : undefined,
        // Never zero: a ticket lifted out of an empty board still needs a slot.
        minHeight: isDragging ? 120 : undefined,
      }}>
        <KitchenTicket
          table={table}
          menuCourses={menuCourses}
          upd={upd}
          dragHandleRef={setActivatorNodeRef}
          dragListeners={listeners}
          profiles={profiles}
          assignments={assignments}
          compact={compact}
          wall={wall}
          narrow={narrow}
          quickAccess={quickAccess}
          heightCap={heightCap}
          roomGaps={roomGaps}
          historyGaps={historyGaps}
        />
      </div>
    </div>
  );
}

// Upcoming banners join the same sortable grid as the tickets — the expediter
// can drag one out of the way (or slot a party that arrived early wherever the
// wall needs it), exactly like an unexpanded ticket. The whole card is the
// drag handle; the sensors' hold-delay keeps scrolling working. A TAP (same
// gesture split as the ticket header: short, no movement) opens the
// seat-only sheet — the kitchen can seat an arrived party itself.
export function SortableBanner({ table, isDragging, anyDragging, compact = false, onTap = null, profiles = [], assignments = {} }) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({
    id: table.id,
  });
  const tapRef = useRef(null);
  const onPointerDown = (e) => {
    tapRef.current = { x: e.clientX, y: e.clientY, t: Date.now() };
    listeners?.onPointerDown?.(e);
  };
  const onClick = (e) => {
    if (!onTap) return;
    const h = tapRef.current;
    // Ignore the synthetic click after a drag / long-hold.
    if (h && (Date.now() - h.t > 500 || Math.abs(e.clientX - h.x) > 12 || Math.abs(e.clientY - h.y) > 12)) return;
    onTap(table.id);
  };
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onPointerDown={onPointerDown}
      onClick={onClick}
      role="button"
      aria-label={onTap ? "Tap to seat, drag to reorder" : "Drag to reorder upcoming table"}
      style={{
        width: "100%", minWidth: 0,
        transform: anyDragging && transform ? `translate3d(${Math.round(transform.x)}px, ${Math.round(transform.y)}px, 0)` : undefined,
        transition: isDragging ? 'none' : (anyDragging ? transition : undefined),
        userSelect: "none", WebkitUserSelect: "none",
        touchAction: "pan-y", cursor: "grab",
        // The hole the lifted banner left — same treatment as a ticket's.
        ...(isDragging ? {
          outline: `2px dashed ${tokens.green.border}`, outlineOffset: "-2px",
          background: tokens.green.bg,
        } : null),
      }}
    >
      <div style={{ visibility: isDragging ? "hidden" : undefined, minHeight: isDragging ? 48 : undefined }}>
        <UpcomingBanner table={table} compact={compact} profiles={profiles} assignments={assignments} />
      </div>
    </div>
  );
}

export function KitchenAlertOverlay({ alerts, onConfirm }) {
  if (alerts.length === 0) return null;
  const PAIR_COLORS = {
    Wine:      { color: tokens.ink[2], bg: tokens.neutral[0], border: tokens.ink[4] },
    "Non-Alc": { color: tokens.ink[2], bg: tokens.neutral[0], border: tokens.ink[4] },
    Premium:   { color: tokens.ink[2], bg: tokens.neutral[0], border: tokens.ink[4] },
    "Our Story":{ color: tokens.ink[2], bg: tokens.neutral[0], border: tokens.ink[4] },
  };
  return (
    // The scroller and the centering are SEPARATE layers. Centering with
    // justify-content on the scroller itself broke under a busy service: a
    // burst of Sends overflowed the viewport, the cards (overflow:hidden flex
    // children of a fixed-height column) shrank into each other, and the
    // overflow spilled past BOTH edges — above the top is beyond scrollTop 0,
    // so the upper CONFIRMs could not be reached at all. The inner column's
    // auto margins center it while it fits and collapse to 0 when it doesn't,
    // so every card keeps its full height and every CONFIRM scrolls into reach.
    <div role="dialog" aria-label="Kitchen pairing alerts" style={{
      position: "fixed", inset: 0, zIndex: 9999,
      background: "rgba(0,0,0,0.72)",
      display: "flex", flexDirection: "column", alignItems: "center",
      padding: "24px 16px", overflowY: "auto",
      paddingTop: "calc(24px + env(safe-area-inset-top))",
      paddingBottom: "calc(24px + env(safe-area-inset-bottom))",
    }}>
      <div style={{
        margin: "auto", width: "100%",
        display: "flex", flexDirection: "column", alignItems: "center", gap: 16,
      }}>
      {alerts.map(({ tableId, alert }) => {
        const seats = alert.seats || [];
        const pairSeats = seats.filter(s => s.pairing && s.pairing !== "—");
        // Build extras groups — support both new array format and legacy {beet, cheese} format
        const extrasMap = {};
        seats.forEach(s => {
          if (Array.isArray(s.extras)) {
            s.extras.forEach(ex => {
              if (!extrasMap[ex.key]) extrasMap[ex.key] = { name: ex.name, seats: [], anyShared: false, unassignedRestrictions: new Set() };
              (ex.unassignedRestrictions || []).forEach(warning => extrasMap[ex.key].unassignedRestrictions?.add(warning));
              const sw = shareMates(ex.sharedWith);
              extrasMap[ex.key].seats.push({ id: s.id, gender: s.gender || null, pairing: ex.pairing, sharedWith: sw, restriction: ex.restriction ?? null });
              if (sw.length) extrasMap[ex.key].anyShared = true;
            });
          } else {
            // legacy format
            if (s.beet) {
              if (!extrasMap.beetroot) extrasMap.beetroot = { name: "Beetroot", seats: [], anyShared: false };
              extrasMap.beetroot.seats.push({ id: s.id, gender: s.gender || null, pairing: s.beet.pairing, sharedWith: [] });
            }
            if (s.cheese) {
              if (!extrasMap.cheese) extrasMap.cheese = { name: "Cheese", seats: [], anyShared: false };
              extrasMap.cheese.seats.push({ id: s.id, gender: s.gender || null, pairing: "—", sharedWith: [] });
            }
          }
        });
        const extrasGroups = Object.values(extrasMap);
        // BTG / BTB travels on the same delta seats as the pairings — a Send
        // that changed only how an unpaired guest is drinking has to raise a
        // popup that SAYS so, or the kitchen sees an empty alert and confirms
        // nothing. Digestivos do NOT: they are a service line on the ticket,
        // read when the pass reaches the course they sit above, and a popup
        // for one would interrupt the line over a coffee.
        const pourSeats = seats.filter(s => !!normalizePourMode(s.pourMode));
        const ts = new Date(alert.timestamp);
        const timeStr = `${String(ts.getHours()).padStart(2,"0")}:${String(ts.getMinutes()).padStart(2,"0")}`;
        return (
          <div key={tableId} style={{
            background: tokens.neutral[0], borderRadius: 0, maxWidth: 480, width: "100%",
            border: `1px solid ${tokens.ink[4]}`,
            overflow: "hidden", flexShrink: 0,
          }}>
            {/* Header */}
            <div style={{
              background: tokens.neutral[0], padding: "14px 20px",
              borderBottom: `1px solid ${tokens.ink[4]}`,
              display: "flex", alignItems: "center", justifyContent: "space-between",
            }}>
              <div>
                <span style={{ fontFamily: FONT, fontSize: "14px", fontWeight: 700, letterSpacing: "0.10em", textTransform: "uppercase", color: tokens.ink[0] }}>
                  T{tableId}
                </span>
              </div>
              <span style={{ fontFamily: FONT, fontSize: "9px", color: tokens.ink[3], letterSpacing: "0.10em" }}>{timeStr}</span>
            </div>
            {/* Body */}
            <div style={{ padding: "16px 20px", display: "flex", flexDirection: "column", gap: 10 }}>
              {alert.course && (
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span style={{ fontFamily: FONT, fontSize: "8px", letterSpacing: "0.14em", textTransform: "uppercase", color: tokens.ink[3], minWidth: 60 }}>SET FOR</span>
                  <span style={{
                    fontFamily: FONT, fontSize: "13px", fontWeight: 700, letterSpacing: "0.08em",
                    textTransform: "uppercase", color: tokens.ink[0],
                    padding: "4px 10px", background: tokens.tint.parchment,
                    border: `1px solid ${tokens.signal.active}`,
                  }}>
                    C{String(alert.course.index).padStart(2, "0")} · {alert.course.name}
                  </span>
                </div>
              )}
              {/* Dietaries that change the SET course, per chair — read like a
                  called beetroot: "P2 · POTATO CRACKLINGS" in a red chip. */}
              {alert.course && (alert.course.restrictions?.length > 0 || alert.course.unassignedRestrictions?.length > 0) && (
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                  <span style={{ fontFamily: FONT, fontSize: "8px", letterSpacing: "0.14em", textTransform: "uppercase", color: tokens.ink[3], minWidth: 60 }}>RESTRICTION</span>
                  {alert.course.unassignedRestrictions?.length > 0 && (
                    <div role="alert" style={{ width: "100%", color: tokens.red.text, fontWeight: 700, fontSize: 11 }}>
                      Seat assignment needed — {alert.course.unassignedRestrictions.join(" · ")}
                    </div>
                  )}
                  {(alert.course.restrictions || []).map(r => (
                    <span key={r.pos} style={{
                      fontFamily: FONT, fontSize: "10px", padding: "3px 8px", borderRadius: 0, fontWeight: 700,
                      background: tokens.red.bg, border: `1px solid ${tokens.red.border}`, color: tokens.red.text,
                    }}>P{r.pos} · {r.mod}</span>
                  ))}
                </div>
              )}
              {pairSeats.length > 0 && (() => {
                // Group seats by pairing type, then by who splits one pairing
                const pairingGroups = {};
                pairSeats.forEach(s => {
                  if (!pairingGroups[s.pairing]) pairingGroups[s.pairing] = [];
                  pairingGroups[s.pairing].push(s);
                });
                return Object.entries(pairingGroups).map(([pType, group]) => {
                  const c = PAIR_COLORS[pType] || {};
                  const shares = shareGroups(group.map(s => ({ id: s.id, mates: s.pairingSharedWith })));
                  return (
                    <div key={pType} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                      <span style={{ fontFamily: FONT, fontSize: "8px", letterSpacing: "0.14em", textTransform: "uppercase", color: tokens.ink[3], minWidth: 60 }}>PAIRING</span>
                      {shares.map(ids => (
                        <span key={ids.join("+")} data-share={ids.length > 1 ? ids.join("+") : undefined} style={{ fontFamily: FONT, fontSize: "10px", padding: "3px 8px", borderRadius: 0, background: c.bg || tokens.neutral[50], border: `1px solid ${ids.length > 1 ? tokens.charcoal.default : (c.border || tokens.ink[4])}`, color: c.color || tokens.ink[2], fontWeight: ids.length > 1 ? 700 : 400 }}>
                          {ids.map(id => `P${id}`).join(" + ")} {pairingName(pType)}{ids.length > 1 ? " SHARE" : ""}
                        </span>
                      ))}
                    </div>
                  );
                });
              })()}
              {pourSeats.length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                  <span style={{ fontFamily: FONT, fontSize: "8px", letterSpacing: "0.14em", textTransform: "uppercase", color: tokens.ink[3], minWidth: 60 }}>POUR</span>
                  {pourSeats.map(s => (
                    <span key={s.id} title={POUR_MODE_TITLE[normalizePourMode(s.pourMode)]} style={{
                      fontFamily: FONT, fontSize: "10px", padding: "3px 8px", borderRadius: 0,
                      background: tokens.tint.parchment, border: `1px solid ${tokens.neutral[500]}`,
                      color: tokens.neutral[700], fontWeight: 700,
                    }}>P{s.id} {POUR_MODE_LABEL[normalizePourMode(s.pourMode)]}</span>
                  ))}
                </div>
              )}
              {extrasGroups.map(group => (
                <div key={group.name} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                  <span style={{ fontFamily: FONT, fontSize: "8px", letterSpacing: "0.14em", textTransform: "uppercase", color: tokens.ink[3], minWidth: 60 }}>
                    {group.name.toUpperCase()}
                  </span>
                  {group.unassignedRestrictions?.size > 0 && (
                    <div role="alert" style={{ width: "100%", color: tokens.red.text, fontWeight: 700, fontSize: 11 }}>
                      Seat assignment needed — {[...group.unassignedRestrictions].join(" · ")}
                    </div>
                  )}
                  {/* One chip per PLATE: chairs splitting a dish share a
                      chip that names them all — "P1 + P2 SHARE"
                      — so the pass reads who is splitting with whom, not
                      just that somebody is. */}
                  {shareGroups(group.seats.map(s => ({ id: s.id, mates: s.sharedWith }))).map(ids => {
                    const members = ids.map(id => group.seats.find(s => s.id === id) || { id, pairing: null, restriction: null });
                    const restricted = members.some(s => s.restriction);
                    const describe = (s) => {
                      const p = extraPairingLabel(s.pairing);
                      return `P${s.id}${p ? ` · ${p}` : ""}${s.restriction ? ` · ${s.restriction}` : ""}`;
                    };
                    // A restricted seat's call turns the chip red and spells
                    // the modification out — the popup is where the pass
                    // starts the plate, so "P1 · NO HAZELNUT OIL" has to be
                    // read here, not discovered later on the ticket.
                    return (
                      <span key={ids.join("+")} data-share={ids.length > 1 ? ids.join("+") : undefined} style={{
                        fontFamily: FONT, fontSize: "10px", padding: "3px 8px", borderRadius: 0,
                        background: restricted ? tokens.red.bg : tokens.green.bg,
                        border: `1px solid ${restricted ? tokens.red.border : ids.length > 1 ? tokens.charcoal.default : tokens.green.border}`,
                        color: restricted ? tokens.red.text : tokens.green.text,
                        fontWeight: restricted || ids.length > 1 ? 700 : 400,
                      }}>
                        {members.map(describe).join(" + ")}
                        {ids.length > 1 ? " SHARE" : ""}
                      </span>
                    );
                  })}
                </div>
              ))}
              {pairSeats.length === 0 && extrasGroups.length === 0 && pourSeats.length === 0
                && !alert.course && (
                <span style={{ fontFamily: FONT, fontSize: "10px", color: tokens.ink[4] }}>No extras noted</span>
              )}
            </div>
            {/* Confirm */}
            <div style={{ padding: "12px 20px", borderTop: `1px solid ${tokens.ink[4]}`, display: "flex", justifyContent: "flex-end" }}>
              <button onClick={() => onConfirm(tableId)} style={{
                fontFamily: FONT, fontSize: "9px", letterSpacing: "0.14em", padding: "10px 28px",
                border: `1px solid ${tokens.charcoal.default}`, borderRadius: 0, cursor: "pointer",
                background: tokens.charcoal.default, color: tokens.neutral[0], fontWeight: 700, textTransform: "uppercase",
              }}>CONFIRM</button>
            </div>
          </div>
        );
      })}
      </div>
    </div>
  );
}

// Upcoming reservation banner — the ticket's header-level facts only (time,
// table, pax, restrictions…), no courses. It sits in the grid slot the full
// ticket will occupy once the table is seated, so it stays small (dashed
// border = "not in yet") and simply expands in place on the seat.
export function UpcomingBanner({ table: t, compact = false, profiles = [], assignments = {} }) {
  const label = t.displayGroupLabel || t.displayLabel || (t.tableGroup?.length > 1 ? `T${t.tableGroup.join("-")}` : `T${t.id}`);
  const pax = t.guests || (t.seats || []).length || 0;
  const isShort = String(t.menuType || "").trim().toLowerCase() === "short";
  const restrNotes = [...new Set((t.restrictions || []).map(r => r?.note).filter(Boolean).map(restrLabel))];
  const rooms = Array.isArray(t.rooms) && t.rooms.length ? t.rooms.filter(Boolean) : (t.room ? [t.room] : []);
  return (
    <div style={{
      border: `1px dashed ${CARD_BORDER}`, borderRadius: 0, background: tokens.neutral[0],
      padding: compact ? "5px 9px" : "7px 11px", display: "flex", flexDirection: "column",
      gap: 3, minWidth: 0,
    }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 7, minWidth: 0 }}>
        {t.resTime && <span style={{ fontFamily: FONT, fontSize: compact ? 13 : 14, fontWeight: 800, color: tokens.ink[0], letterSpacing: "-0.01em", flexShrink: 0 }}>{t.resTime}</span>}
        <span style={{ fontFamily: FONT, fontSize: compact ? 11 : 12, fontWeight: 700, color: tokens.ink[1], flexShrink: 0 }}>{label}</span>
        <span style={{ flex: 1 }} />
        <span style={{ fontFamily: FONT, fontSize: 10, fontWeight: 700, color: tokens.ink[0], flexShrink: 0 }}>{pax} <span style={{ fontWeight: 400, fontSize: 9, letterSpacing: "0.06em" }}>PAX</span></span>
      </div>
      <div style={{ display: "flex", alignItems: "baseline", gap: 6, minWidth: 0, flexWrap: "wrap" }}>
        <LayoutBadge table={t} profiles={profiles} assignments={assignments} pad="0 3px" fontSize={8} />
        {t.menuType && <span style={{ fontFamily: FONT, fontSize: 8, fontWeight: 600, letterSpacing: "0.08em", padding: "0 3px", background: tokens.ink[5], color: tokens.ink[3], flexShrink: 0 }}>{isShort ? "SHORT" : "LONG"}</span>}
        {t.guestType === "hotel" && <span style={{ fontFamily: FONT, fontSize: 8, color: tokens.ink[3], letterSpacing: "0.06em", flexShrink: 0 }}>{rooms.length ? `#${rooms.join(", ")}` : "Hotel"}</span>}
        {t.birthday && <span style={{ fontSize: 10, flexShrink: 0 }}>🎂</span>}
      </div>
      {restrNotes.length > 0 && (
        <div style={{ fontFamily: FONT, fontSize: 9, fontWeight: 600, color: tokens.red.text, letterSpacing: "0.04em" }}>{restrNotes.join(" · ")}</div>
      )}
    </div>
  );
}

// One ticket cell's width on the 1080p panel: the board's 16px side padding,
// 8px grid gaps, less a little air so the docked map never touches a card.
function minimapCellWidth(cols) {
  const w = typeof window !== "undefined" ? window.innerWidth : 1920;
  return Math.max(200, Math.min(360, Math.floor((w - 32 - 8 * (cols - 1)) / cols) - 8));
}

export default function KitchenBoard({ tables, menuCourses, upd, updMany, profiles = [], assignments = {}, historyGapsByMenu = null, columns = 5, persistedOrder = null, onOrderChange = null, onSeat = null, floorMaps = null, floorStatus = null, reservations = [], onAssignTerrace = null, onSwapSeats = null, onCycleFloorStatus = null, onSendSetToKitchen = null }) {
  // A party still out on the terrace (t._visit, decorated by App) gets its
  // ticket BEFORE the dining table is seated — the kitchen fires the opening
  // courses from here while the guests are outside.
  const activeTables = tables
    .filter(t => (t.active || t._visit?.visit === "terrace") && !t.kitchenArchived)
    .filter(t => !t.tableGroup?.length || t.id === Math.min(...t.tableGroup));

  // Reservations that haven't been seated yet — slim banner cards that OCCUPY
  // the grid slot their ticket will use, in reservation-time order, so the
  // chef sees what's coming (time, table, pax, restrictions) and the card
  // simply expands into the full ticket when the table is seated (t.active)
  // or the party heads out to the terrace.
  const upcomingTables = tables
    .filter(t => !t.active && t._visit?.visit !== "terrace" && (t.resTime || t.resName))
    .filter(t => !t.tableGroup?.length || t.id === Math.min(...t.tableGroup));
  const upcomingIds = new Set(upcomingTables.map(t => t.id));
  const displayTables = [...activeTables, ...upcomingTables];
  const displayIds = displayTables.map(t => t.id).join(",");
  // New (unordered) cards slot in by reservation time so a banner sits where
  // its ticket belongs in the night's timeline.
  const timeOrdered = (list) => [...list].sort((a, b) =>
    ((parseHHMM(a.resTime) ?? 24 * 60) - (parseHHMM(b.resTime) ?? 24 * 60)) || (a.id - b.id));

  // Tickets archived while their table/party is still LIVE. Archive was a
  // one-way door from the kitchen's side — a mis-tap hid a live ticket and
  // the only restore lived inside the END SERVICE modal (next to CLEAR ALL,
  // not a surface for mid-service kitchen staff). The strip below is the
  // kitchen's own way back.
  const archivedTables = tables
    .filter(t => (t.active || t._visit?.visit === "terrace") && t.kitchenArchived)
    .filter(t => !t.tableGroup?.length || t.id === Math.min(...t.tableGroup));
  const [showArchived, setShowArchived] = useState(false);

  // Seat-only sheet for a tapped upcoming banner. Deliberately ONE action —
  // the kitchen seats the arrived party (its local-first write works with
  // the wifi down, when no other device's seat can reach this display) and
  // the banner expands into the full ticket. Everything else stays FOH's.
  const [seatSheetId, setSeatSheetId] = useState(null);
  const seatTarget = seatSheetId != null ? upcomingTables.find(t => t.id === seatSheetId) : null;
  useEffect(() => {
    // Auto-close if the table got seated (here or on another device) or the
    // reservation left the board while the sheet was open.
    if (seatSheetId != null && !seatTarget) setSeatSheetId(null);
  }, [seatSheetId, seatTarget]);

  // Seed from the persisted expediter order (it used to be local state only,
  // so a refresh scrambled the board back to table-id order). The order now
  // spans BOTH tickets and upcoming banners — a banner holds the grid slot
  // its ticket will expand into, so seating a table never reshuffles the wall.
  const [order, setOrder] = useState(() => {
    const ids = timeOrdered(displayTables).map(t => t.id);
    if (!Array.isArray(persistedOrder) || persistedOrder.length === 0) return ids;
    const idSet = new Set(ids);
    const kept = persistedOrder.filter(id => idSet.has(id));
    return [...kept, ...ids.filter(id => !kept.includes(id))];
  });

  // Tonight's pooled fire rhythm — feeds each ticket's NEXT ~X MIN countdown.
  const roomGaps = useMemo(() => {
    const gaps = [];
    activeTables.forEach(t => {
      gaps.push(...fireGapsForTable(t, getVisibleCoursesForTable(t, menuCourses, { profiles, assignments })));
    });
    return gaps;
  }, [tables, menuCourses, profiles, assignments]); // eslint-disable-line react-hooks/exhaustive-deps

  // Re-render every minute so idle countdowns keep ticking.
  const [, setCadenceTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setCadenceTick(t => t + 1), 60 * 1000);
    return () => clearInterval(id);
  }, []);
  const [activeId, setActiveId] = useState(null);
  // Width of the dragged ticket, captured at drag start so the floating overlay
  // matches the grid cell it came from (cells are now fluid, not a fixed 248px).
  const [activeWidth, setActiveWidth] = useState(null);
  // Large display (e.g. 32" 1280×720 panel): always the compact 5-column
  // layout, regardless of how few tickets are up. Scaling tickets up to fill
  // the screen at low counts made them sprawl past the fold with real menus
  // (19 courses + extras), so consistency beats fill: a ticket is always the
  // same size and a full board is two rows of five.
  const largeBoard = !useIsMobile(LARGE_BOARD_BP);
  const compact = largeBoard;
  // The panel at its real 1920×1080: compact layout, wall-sized type.
  const wall = useIsWallPanel() && compact;
  // Columns on the large board. The 1080p panel lets each device pick 5, 6 or
  // 7 (lib/kitchenColumns.js) — narrower tickets, never shorter, so a full menu
  // still fits; everywhere else it stays the fixed 5 the 720 panel was built on.
  const cols = wall ? normalizeKitchenColumns(columns) : 5;
  const narrowTickets = wall && cols >= 7;

  // Pin two rows to the screen (see useTicketRowHeight). Keyed off width only —
  // the height floor is applied on the measurement itself, so a panel mounted
  // portrait (tall and narrow, below the 5-up largeBoard width) gets the fit
  // too. It is the wall panels that must not scroll, not the phone.
  const gridRef = useRef(null);
  const gridGap = compact ? 8 : 12;
  const fitRows = !useIsMobile(FIT_ROWS_MIN_W);
  const rowHeight = useTicketRowHeight(gridRef, fitRows, gridGap);

  // The minimap lives in the empty bottom-right of the board and must NEVER
  // push a ticket. Only the large kitchen panel runs the fixed-column grid
  // where "spare space" is well defined; there, a full wall is exactly two
  // rows (2 × cols cards), so the map shows while the last cell is free and
  // the card that fills it takes the space back. It is docked over that
  // bottom-right cell, so it can't overlap a card.
  const showMinimap = largeBoard && !!floorMaps && displayTables.length <= cols * 2 - 1;

  // Keep order in sync when tables/banners are added/removed. A seated table
  // keeps the slot its banner held; brand-new cards slot in by time.
  useEffect(() => {
    setOrder(prev => {
      const idSet = new Set(displayTables.map(t => t.id));
      const kept = prev.filter(id => idSet.has(id));
      const added = timeOrdered(displayTables.filter(t => !kept.includes(t.id))).map(t => t.id);
      return [...kept, ...added];
    });
  }, [displayIds]); // eslint-disable-line react-hooks/exhaustive-deps

  // Adopt another device's reordering (realtime push) — but never mid-drag.
  const persistedOrderJson = JSON.stringify(persistedOrder || []);
  useEffect(() => {
    if (activeId) return; // a drag is in progress — local hand wins
    if (!Array.isArray(persistedOrder) || persistedOrder.length === 0) return;
    setOrder(prev => {
      const idSet = new Set(displayTables.map(t => t.id));
      const kept = persistedOrder.filter(id => idSet.has(id));
      const added = prev.filter(id => idSet.has(id) && !kept.includes(id));
      const next = [...kept, ...added];
      return JSON.stringify(next) === JSON.stringify(prev) ? prev : next;
    });
  }, [persistedOrderJson, displayIds]); // eslint-disable-line react-hooks/exhaustive-deps

  // MOUSE + TOUCH, not PointerSensor. PointerSensor handles both, and on a
  // touchscreen it won the race every time (its 200ms delay beat the touch
  // sensor's 250ms) — but it cannot stop the browser from scrolling, it can
  // only ask for it with `touch-action: none`. The cards allow `pan-y` so the
  // board can be scrolled, so the moment a drag moved ACROSS rows the browser
  // claimed the gesture as a scroll and sent pointercancel: the drag died
  // mid-air. Sideways drags worked, vertical ones did not, which is why this
  // read as "sometimes". TouchSensor preventDefaults touchmove once the drag
  // is live, so the drag keeps the gesture and the board still scrolls from
  // an ordinary swipe.
  //
  // The tolerance is what a FINGER can hold, not a mouse: 8px on a 32" panel
  // is under 2mm, so a hand resting against the screen cancelled the press
  // before the hold elapsed. A real scroll swipe travels far more than 20px
  // inside 250ms, so it still wins the gesture it should win.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 20 } }),
  );

  const pendingAlerts = tables
    .filter(t => t.kitchenAlert && !t.kitchenAlert.confirmed)
    .map(t => ({ tableId: t.id, alert: t.kitchenAlert }));

  const confirmAlert = (tableId) => {
    // Advance the acknowledged baseline to the snapshot this alert carried, so
    // the next service Send only pings about what's new after it. Older alerts
    // (pre-snapshot) just clear without touching the baseline.
    const snap = pendingAlerts.find(a => a.tableId === tableId)?.alert?.snapshot;
    updMany(tableId, snap ? { kitchenAlert: null, kitchenSent: snap } : { kitchenAlert: null });
  };

  // Rendered in BOTH branches below — with every live ticket archived the
  // grid is empty, and that is exactly when the way back matters most.
  const archivedStrip = archivedTables.length > 0 && (
    <div style={{ marginTop: 14, borderTop: `1px solid ${tokens.ink[5]}`, paddingTop: 8 }}>
      <button
        onClick={() => setShowArchived(v => !v)}
        style={{
          fontFamily: FONT, fontSize: 9, letterSpacing: "0.14em", textTransform: "uppercase",
          padding: "7px 12px", border: `1px solid ${tokens.ink[4]}`, borderRadius: 0,
          background: tokens.neutral[0], color: tokens.ink[3], cursor: "pointer", touchAction: "manipulation",
        }}
      >ARCHIVED ({archivedTables.length}) {showArchived ? "▾" : "▸"}</button>
      {showArchived && archivedTables.map(t => (
        <div key={t.id} style={{
          display: "flex", alignItems: "center", gap: 10, padding: "7px 12px", marginTop: 6,
          border: `1px solid ${tokens.ink[5]}`, background: tokens.neutral[50],
        }}>
          <span style={{ fontFamily: FONT, fontSize: 12, fontWeight: 700, color: tokens.ink[1] }}>
            T{String(t.id).padStart(2, "0")}
          </span>
          <span style={{ flex: 1 }} />
          {upd && (
            <button
              onClick={() => upd(t.id, "kitchenArchived", false)}
              style={{
                fontFamily: FONT, fontSize: 9, letterSpacing: "0.12em", textTransform: "uppercase",
                padding: "6px 14px", border: `1px solid ${tokens.green.border}`, borderRadius: 0,
                background: tokens.green.bg, color: tokens.green.text, fontWeight: 700,
                cursor: "pointer", touchAction: "manipulation",
              }}
            >RESTORE</button>
          )}
        </div>
      ))}
    </div>
  );

  if (displayTables.length === 0) return (
    <>
      <div style={{ fontFamily: FONT, fontSize: "9px", letterSpacing: "0.14em", textTransform: "uppercase", color: tokens.ink[4], textAlign: "center", paddingTop: 80 }}>
        No active tables
      </div>
      {archivedStrip}
      <KitchenAlertOverlay alerts={pendingAlerts} onConfirm={confirmAlert} />
    </>
  );

  const orderedTables = order.map(id => displayTables.find(t => t.id === id)).filter(Boolean);
  // Banners drag too, so the overlay's source is the full display list.
  const activeTable  = activeId ? displayTables.find(t => t.id === activeId) : null;

  return (
    <>
    <KitchenAlertOverlay alerts={pendingAlerts} onConfirm={confirmAlert} />
    <DndContext
      sensors={sensors}
      collisionDetection={ticketCollisions}
      measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
      onDragStart={({ active }) => {
        setActiveId(active.id);
        setActiveWidth(active.rect?.current?.initial?.width ?? null);
      }}
      onDragEnd={({ active, over }) => {
        setActiveId(null);
        if (!over || active.id === over.id) return;
        // Persist outside the state updater: updaters must stay pure
        // (StrictMode runs them twice, which would double-save).
        const from = order.indexOf(active.id);
        const to   = order.indexOf(over.id);
        if (from < 0 || to < 0) return;
        const next = arrayMove(order, from, to);
        setOrder(next);
        // The expediter's ordering survives refreshes and reaches the other
        // kitchen screens via service_settings.
        onOrderChange?.(next);
      }}
      onDragCancel={() => setActiveId(null)}
    >
      <SortableContext items={order} strategy={rectSortingStrategy}>
        <div style={{ paddingBottom: 8 }}>
          {/* Responsive grid. Large boards (≥1100px, e.g. a 32" 1280×720 panel)
              always run fixed columns (5; 5/6/7 at 1080p) so a full wall is
              two full rows and a sparse board keeps the same ticket size. Narrower screens
              auto-fill. Upcoming banners share the grid: each one holds the
              cell its ticket expands into on seating. */}
          <div ref={gridRef} style={{
            display: "grid",
            gridTemplateColumns: largeBoard
              ? `repeat(${cols}, minmax(0, 1fr))`
              : "repeat(auto-fill, minmax(210px, 1fr))",
            alignItems: "start",
            gap: gridGap,
          }}>
            {orderedTables.map(t => upcomingIds.has(t.id) ? (
              <SortableBanner
                key={t.id}
                table={t}
                isDragging={activeId === t.id}
                anyDragging={activeId !== null}
                compact={compact}
                onTap={onSeat && upd ? setSeatSheetId : null}
                profiles={profiles}
                assignments={assignments}
              />
            ) : (
              <SortableTicket
                key={t.id}
                table={t}
                menuCourses={menuCourses}
                upd={upd}
                isDragging={activeId === t.id}
                anyDragging={activeId !== null}
                profiles={profiles}
                assignments={assignments}
                compact={compact}
                wall={wall}
                narrow={narrowTickets}
                quickAccess={!!upd}
                heightCap={rowHeight}
                roomGaps={roomGaps}
                historyGaps={gapsForMenuType(historyGapsByMenu, t.menuType)}
              />
            ))}
          </div>
          {archivedStrip}
        </div>
      </SortableContext>
      <DragOverlay dropAnimation={{ duration: 180, easing: "cubic-bezier(0.2, 0, 0, 1)" }}>
        {activeTable && (
          <div style={{
            width: activeWidth || 234, borderRadius: 0,
            boxShadow: "0 4px 16px rgba(0,0,0,0.10)",
            opacity: 0.97,
          }}>
            {upcomingIds.has(activeTable.id) ? (
              <UpcomingBanner table={activeTable} compact={compact} profiles={profiles} assignments={assignments} />
            ) : (
              <KitchenTicket
                table={activeTable}
                menuCourses={menuCourses}
                upd={upd}
                profiles={profiles}
                assignments={assignments}
                compact={compact}
                wall={wall}
                narrow={narrowTickets}
                // Same cap as the grid, so a lifted ticket is the size of the
                // hole it left rather than growing under the chef's finger.
                heightCap={rowHeight}
              />
            )}
          </div>
        )}
      </DragOverlay>
    </DndContext>
    {/* Minimap — docked to the board's spare bottom-right. Only shown on the
        large kitchen panel and only when the wall isn't full (the last cell
        is free), so it sits in empty space below/beside the cards rather than
        over them; the ticket that fills the wall takes the space back and it
        hides. On the 1080p panel it is as wide as one ticket cell, so six or
        seven columns never push it over a neighbour. */}
    {showMinimap && (
      <div style={{ position: "fixed", right: 16, bottom: 16, zIndex: 20 }}>
        <Suspense fallback={null}>
          <KitchenMinimap
            large={wall}
            width={wall ? minimapCellWidth(cols) : null}
            floorMaps={floorMaps}
            tables={displayTables}
            floorStatus={floorStatus}
            reservations={reservations}
            onAssign={onAssignTerrace}
            onSwapSeats={onSwapSeats}
            onCycleStatus={onCycleFloorStatus}
            onSendSetToKitchen={onSendSetToKitchen}
          />
        </Suspense>
      </div>
    )}
    {seatTarget && onSeat && (
      <>
        <div onClick={() => setSeatSheetId(null)}
          style={{ position: "fixed", inset: 0, background: tokens.surface.overlay, zIndex: 60 }} />
        <div role="dialog" aria-label="Seat table" style={{
          position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 61,
          maxWidth: 520, margin: "0 auto", background: tokens.neutral[0],
          borderTop: `2px solid ${tokens.ink[0]}`,
          padding: "14px 18px calc(24px + env(safe-area-inset-bottom))",
        }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 10, marginBottom: 12 }}>
            <span style={{ fontFamily: FONT, fontSize: 20, fontWeight: 700, color: tokens.ink[0], letterSpacing: "-0.02em" }}>
              {seatTarget.displayGroupLabel || seatTarget.displayLabel || (seatTarget.tableGroup?.length > 1 ? `T${seatTarget.tableGroup.join("-")}` : `T${seatTarget.id}`)}
            </span>
            {seatTarget.resTime && (
              <span style={{ fontFamily: FONT, fontSize: 12, fontWeight: 700, color: tokens.ink[1] }}>{seatTarget.resTime}</span>
            )}
            <span style={{ flex: 1 }} />
            <span style={{ fontFamily: FONT, fontSize: 11, fontWeight: 700, color: tokens.ink[0] }}>
              {seatTarget.guests || (seatTarget.seats || []).length || 0} <span style={{ fontWeight: 400, fontSize: 9, letterSpacing: "0.06em" }}>PAX</span>
            </span>
            <button onClick={() => setSeatSheetId(null)}
              style={{ fontFamily: FONT, fontSize: 12, fontWeight: 700, border: `1px solid ${tokens.ink[4]}`, background: tokens.neutral[0], color: tokens.ink[2], width: 32, height: 32, cursor: "pointer", borderRadius: 0 }}>
              ✕
            </button>
          </div>
          {/* ONE action, deliberately: the kitchen seats the arrived party
              (works offline — local-first write) and the banner expands into
              its ticket. Guest details stay a FOH surface. */}
          <button
            onClick={() => { onSeat(seatTarget.id); setSeatSheetId(null); }}
            style={{
              width: "100%", fontFamily: FONT, fontSize: 13, letterSpacing: "0.14em",
              textTransform: "uppercase", fontWeight: 700, padding: "16px 0",
              border: `1px solid ${tokens.green.border}`, background: tokens.green.bg,
              color: tokens.green.text, borderRadius: 0, cursor: "pointer",
              touchAction: "manipulation",
            }}
          >
            SEAT TABLE
          </button>
        </div>
      </>
    )}
    </>
  );
}
