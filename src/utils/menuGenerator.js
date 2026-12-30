/**
 * generateMenuHTML — pure HTML string generator for the A5 seat menu.
 *
 * Single rendering pipeline: template-driven v2 only.
 * Auto-migrates to v2 when no template is stored yet by calling
 * buildDefaultTemplate(menuCourses).
 *
 * Legacy row-builder path has been removed. Everything is driven by
 * the menu_layout_v2 template structure.
 */

import { applyCourseRestriction, resolveSeatRestrictionKeys, optionalPairingEnabled } from "./menuUtils.js";
import { pairingName } from "../constants/pairings.js";
import { buildDefaultTemplate, parseWidthPreset } from "./menuTemplateSchema.js";
import { digestivoMenuParts } from "./digestivo.js";

export const DEFAULT_MENU_RULES = {
  overwriteTitleAndThankYouOnLanguageSwitch: true,
};

const normalizeCourseToken = (value) => String(value || "")
  .trim()
  .toLowerCase()
  .replace(/&/g, "and")
  .replace(/[^a-z0-9]+/g, "_")
  .replace(/^_+|_+$/g, "");

const normalizeCourseCategory = (value, optionalFlag = "") => {
  const raw = normalizeCourseToken(value);
  if (raw === "main" || raw === "optional" || raw === "celebration") return raw;
  return normalizeCourseToken(optionalFlag) ? "optional" : "main";
};

const normalizeRuleKeyList = (value, fallback = []) => {
  const rawList = (() => {
    if (Array.isArray(value)) return value;
    if (typeof value === "string") return value.split(/[\n,]+/g);
    if (value && typeof value === "object") return Object.keys(value).filter(k => value[k]);
    return fallback;
  })();
  const out = [];
  const seen = new Set();
  (rawList || []).forEach(item => {
    const token = normalizeCourseToken(item);
    if (!token || seen.has(token)) return;
    seen.add(token);
    out.push(token);
  });
  return out;
};

const pairingModeFromSeatSelection = (pairingLabel) => {
  const raw = String(pairingLabel || "").trim().toLowerCase();
  if (!raw || raw === "—" || raw === "-") return null;
  if (raw.includes("non") || raw.includes("na") || raw.includes("n/a")) return "nonalc";
  // Wine, Premium and Our Story are all alcoholic pairing families.
  return "alco";
};

export function normalizeMenuRules(input = {}) {
  const merged = { ...DEFAULT_MENU_RULES, ...(input || {}) };
  const firstDefined = (...vals) => vals.find(v => v !== undefined);
  const boolWithDefault = (value, fallback = true) => {
    if (value === undefined || value === null) return fallback;
    if (typeof value === "string") return value.trim().toLowerCase() !== "false";
    return value !== false;
  };
  const overwriteTitleAndThankYouFlag = firstDefined(
    merged.overwriteTitleAndThankYouOnLanguageSwitch,
    merged.overwriteTitleAndThankYouOnLangSwitch
  );
  return {
    overwriteTitleAndThankYouOnLanguageSwitch: boolWithDefault(overwriteTitleAndThankYouFlag, true),
  };
}


export const COUNTRY_NAMES = {
  FR: "France", IT: "Italy", ES: "Spain", DE: "Germany", AT: "Austria",
  SI: "Slovenia", PT: "Portugal", GR: "Greece", HU: "Hungary", HR: "Croatia",
  CH: "Switzerland", GE: "Georgia", RO: "Romania", BG: "Bulgaria", RS: "Serbia",
  CZ: "Czech Republic", SK: "Slovakia", MD: "Moldova", AM: "Armenia",
  US: "USA", AR: "Argentina", CL: "Chile", AU: "Australia", NZ: "New Zealand",
  ZA: "South Africa", UY: "Uruguay",
};

const esc = (v) => String(v ?? "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;");

export function generateMenuHTML({
  seat,
  table,
  menuTitle = "WINTER MENU",
  teamNames = "",
  menuCourses = [],
  beverages = null,
  catalog = null,
  beerChoice = null,
  lang = "en",
  seatOutputOverrides = {},
  thankYouNote = "Hvala za vaš obisk.",
  layoutStyles = {},
  // Template v2 — when provided, drives the row order / block resolution.
  // When null/absent, auto-migrated from menuCourses via buildDefaultTemplate().
  // The caller (the menu workspace) is expected to resolve the assigned profile
  // and pass profile.menuTemplate + profile.layoutStyles in.
  menuTemplate = null,
  menuRules = DEFAULT_MENU_RULES,
  // Font/logo assets
  _fontBold = "",
  _fontReg = "",
  _logo = "",
  _rowsOnly = false,
}) {
  const s = (key, def) => key in layoutStyles ? layoutStyles[key] : def;
  const rules = normalizeMenuRules(menuRules);

  const bev = beverages || catalog || {};
  const allBeverageItems = (() => {
    const out = [];
    const add = (type, arr) => {
      (Array.isArray(arr) ? arr : []).forEach(item => {
        if (!item) return;
        const id = item.id ?? item.key ?? item.name;
        out.push({ type, id: String(id), item });
      });
    };
    add("wine", bev.wines);
    add("cocktail", bev.cocktails);
    add("spirit", bev.spirits);
    add("beer", bev.beers);
    return out;
  })();
  const findBeverage = (type, id) => allBeverageItems.find(x => x.type === type && x.id === String(id))?.item || null;

  const PAIRING_MAP = { "Wine": "wp", "Non-Alc": "na", "Our Story": "os", "Premium": "premium" };
  // The heading is the pairing's own name, the same in both languages.
  const PAIRING_LABELS = Object.fromEntries(
    Object.entries(PAIRING_MAP).map(([value, key]) => [key, pairingName(value).toUpperCase()]),
  );

  // For SI menus, swap menu_si into the menu field so applyCourseRestriction uses the right base
  const resolveCourse = (course) =>
    (lang === "si" && course.menu_si?.name) ? { ...course, menu: course.menu_si } : course;

  const seatId = seat.id;
  const pairingLabel = seat.pairing === "—" ? "" : (seat.pairing || "");
  const pkey = PAIRING_MAP[pairingLabel] || null;

  // Restrictions assigned to this seat plus any unassigned (pos: null) entries,
  // which act as table-wide until a position is picked. See resolveSeatRestrictionKeys.
  const restrictions = resolveSeatRestrictionKeys(table.restrictions, seatId);

  const extras = seat.extras || {};
  const getExtra = (key) => extras[key] || null;

  // Aperitifs: dedicated row above first course
  const aperitifs = Array.isArray(seat.aperitifs)
    ? seat.aperitifs.filter(x => x && (x.name || x.producer || x.notes))
    : [];
  // Digestivos: the same shape at the other end of the menu. Whether they are
  // PRINTED is the template's business — a drinks block with source
  // "digestivo", placed wherever the menu serves them.
  const digestivos = Array.isArray(seat.digestivos)
    ? seat.digestivos.filter(x => x && (x.name || x.producer || x.notes))
    : [];
  // By-the-glass wines: from Danube Salmon row onwards
  const glasses = Array.isArray(seat.glasses)
    ? seat.glasses.filter(w => w && (w.name || w.producer || w.vintage || w.notes))
    : [];
  const cocktails = Array.isArray(seat.cocktails)
    ? seat.cocktails.filter(c => c && (c.name || c.notes))
    : [];
  const beers = Array.isArray(seat.beers)
    ? seat.beers.filter(b => b && (b.name || b.notes))
    : [];
  const tableBottles = Array.isArray(table.bottleWines)
    ? table.bottleWines.filter(w => w && (w.name || w.producer || w.vintage || w.notes))
    : [];

  const DANUBE_SALMON_KEY = "danube_salmon";

  const fmtWineParts = w => {
    const rawVintage = String(w?.vintage || "").trim();
    const vintage = rawVintage.match(/^\d{4}$/) ? `'${rawVintage.slice(2)}` : rawVintage;
    const title = [w?.producer, w?.name, vintage].filter(Boolean).join(" ");
    // Fall back to the tail of the region when the row has no country column —
    // manual wine entries don't persist a country code, so "Montagne de Reims,
    // FR" would otherwise keep the short code.
    let rawCountry = w?.country || "";
    if (!rawCountry) {
      const tail = String(w?.region || "").split(",").pop().trim();
      const upper = tail.toUpperCase();
      if (COUNTRY_NAMES[upper]) rawCountry = upper;
      else {
        const entry = Object.entries(COUNTRY_NAMES).find(([, n]) => n.toLowerCase() === tail.toLowerCase());
        if (entry) rawCountry = entry[0];
      }
    }
    const country = COUNTRY_NAMES[rawCountry] || rawCountry;
    const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const tags = [rawCountry, country].filter(Boolean).map(escRe);
    const region = tags.length
      ? (w?.region || "").replace(new RegExp(`,?\\s*(?:${tags.join("|")})$`, "i"), "").trim()
      : (w?.region || "").trim();
    const subParts = [region, country].filter(Boolean);
    return {
      title: title || "",
      sub: subParts.join(", ") || w?.notes || "",
    };
  };

  const fmtDrinkParts = item => {
    if (!item) return { title: "", sub: "" };
    const type = item.__type || item.type || item.category || "";
    if (type === "cocktail" || type === "beer") {
      const nameLines  = (item.name  || "").split("\n").map(s => s.trim());
      const notesLines = (item.notes || "").split("\n").map(s => s.trim());
      const title = lang === "si" ? (nameLines[1]  || nameLines[0]  || "") : (nameLines[0]  || "");
      const sub   = lang === "si" ? (notesLines[1] || notesLines[0] || "") : (notesLines[0] || "");
      return { title, sub };
    }
    return fmtWineParts(item);
  };

  // A digestivo prints what the guest chose, described by the button it came
  // from: "Decaf" over "Coffee". The catalogue name is the kitchen's business —
  // the pass pours "Nestor Lasso Ají Decaf"; the guest ordered a decaf.
  const fmtDigestivoParts = item => {
    const parts = digestivoMenuParts(item);
    if (parts.sub) return parts;
    // No category to describe it with — a drink reached through the search
    // belongs to no button — so it keeps the ordinary drink description, in
    // the menu's language.
    return { title: parts.title, sub: fmtDrinkParts(item).sub };
  };

  const selectedBeer = (() => {
    if (beers.length === 0) return null;
    const chosen = beers.find(b => {
      const hay = `${b?.name || ""} ${b?.notes || ""}`.toLowerCase();
      const isNA = hay.includes("0.0") || hay.includes("non") || hay.includes("zero") || hay.includes("free") || hay.includes("n/a") || hay.startsWith("na");
      return beerChoice === "nonalc" ? isNA : !isNA;
    }) || beers[0];
    return fmtDrinkParts({ ...chosen, __type: "beer" });
  })();

  const resolveForcedPairingDrink = (override = null) => {
    // Explicit override from template block.
    // Product-driven forced pairing is the single source of truth.
    if (override && typeof override === "object") {
      const oT = String(override.title || "").trim();
      const oS = String(override.sub || "").trim();
      const oTSi = String(override.title_si || "").trim();
      const oSSi = String(override.sub_si || "").trim();
      if (lang === "si") {
        if (oTSi || oSSi) return { name: oTSi, sub: oSSi };
        if (oT || oS) return { name: oT, sub: oS };
      } else {
        if (oT || oS) return { name: oT, sub: oS };
      }
    }
    return null;
  };

  // ── Build visibleCourses ─────────────────────────────────────────────────
  // Course visibility/order is driven by the assigned profile's menuTemplate.
  // The template's course blocks reference specific courseKeys — only courses
  // that appear as blocks in the template will render. Optional courses are
  // still filtered by whether they were ordered for this seat.
  const visibleCourses = [];
  menuCourses.forEach((course, i) => {
    const courseKey = normalizeCourseToken(course?.course_key || course?.key || course?.menu?.name);
    const courseName = String(course?.menu?.name || "").trim().toUpperCase();
    const optionalFlag = normalizeCourseToken(course?.optional_flag || "");
    const category = normalizeCourseCategory(course?.course_category, optionalFlag);
    if ((category === "optional" || category === "celebration") && optionalFlag) {
      const extra = getExtra(optionalFlag);
      if (!extra?.ordered) return;
    }
    visibleCourses.push({
      course,
      i,
      courseName,
      courseKey,
      optionalFlag,
      orderValue: Number(course.position) || i + 1,
    });
  });
  visibleCourses.sort((a, b) => a.orderValue - b.orderValue);

  const DANUBE_SALMON_IDX = visibleCourses.find(vc => vc.courseKey === DANUBE_SALMON_KEY)?.i ?? Infinity;

  const dedup = arr => {
    const seen = new Set();
    return arr.filter(item => {
      const key = (item.name || item.title || "").trim().toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };

  const hasPairing = !!pkey;
  const bottleQueue = hasPairing ? [] : dedup([...tableBottles]);

  const aperitifQueue = dedup(aperitifs.map(x => ({
    ...x,
    __type: x.__type || x.type || ((x.producer || x.vintage) ? "wine" : "cocktail"),
  })));

  const digestivoQueue = dedup(digestivos.map(x => ({
    ...x,
    __type: x.__type || x.type || ((x.producer || x.vintage) ? "wine" : "cocktail"),
  })));

  const glassByGlassQueue = dedup([
    ...glasses.map(w => ({ ...w, __type: "wine" })),
    ...cocktails.map(c => ({ ...c, __type: "cocktail" })),
  ]);

  // ── Auto-migrate to v2 template ───────────────────────────────────────────
  // If the caller didn't provide a v2 template (e.g. first run, or tests
  // without a template), build one from the course list.  The result is
  // used for this render only — persistence is handled by the editor/App.
  // A template with an empty rows array is treated the same as no template:
  // rendering it would produce a fully blank page (no header, no courses),
  // which is never what the operator wants at print/preview time.
  const template = (menuTemplate?.version === 2 && Array.isArray(menuTemplate.rows) && menuTemplate.rows.length > 0)
    ? menuTemplate
    : buildDefaultTemplate(menuCourses);

  // ── Effective template rows ───────────────────────────────────────────────
  // The caller (the menu workspace) resolves the active profile and passes in the
  // matching template directly — `menuTemplate` (long) or `shortMenuTemplate`
  // (short), chosen by the table's menuType. Rendered exactly as authored; no
  // short-menu reordering happens here.
  const effectiveTemplateRows = template.rows;

  // ── Walk template rows → internal row list ────────────────────────────────
  // Independent queue copies so template walking doesn't mutate the originals.
  const aQ = [...aperitifQueue];
  const dQ = [...digestivoQueue];
  const gQ = [...glassByGlassQueue];
  const bQ = [...bottleQueue];

  let rows = [];
  let pendingGap = 0;      // deferred spacer gap — applied to the next row that actually renders

  const PAIRING_RIGHT_TYPES = new Set(["drinks", "pairing", "optional_pairing", "pairing_label", "aperitif"]);
  const normDrinkSource = (b) => {
    if (!b) return null;
    if (b.type === "drinks") return b.drinkSource || "pairing";
    if (b.type === "pairing") return "pairing";
    if (b.type === "optional_pairing") return "optional_pairing";
    if (b.type === "by_the_glass") return "by_the_glass";
    if (b.type === "bottle") return "bottle";
    return null;
  };
  // A standalone aperitif block, or a drinks block whose source is "aperitif",
  // both consume from the aperitif queue.
  const isAperitif = (b) => b?.type === "aperitif" || normDrinkSource(b) === "aperitif";
  const isDigestivo = (b) => normDrinkSource(b) === "digestivo";
  const _courseLeft = Math.min(99, Math.max(1, Math.round(Number(s("courseColSplit", 55)) || 55)));

  for (const tRow of effectiveTemplateRows) {
    let lb = tRow.left;
    let rb = tRow.right;
    // For pairing/wine rows, courseColSplit overrides the stored widthPreset so the user
    // can shift the right column left without editing every row individually.
    const wp = PAIRING_RIGHT_TYPES.has(rb?.type)
      ? `${_courseLeft}/${100 - _courseLeft}`
      : (tRow.widthPreset || "55/45");

    // ── Spacer normalization ──
    // Each cell is independent: a spacer in one cell becomes extra top-gap on the row,
    // while content in the other cell still renders normally.
    let spacerGap = 0;
    if (lb?.type === "spacer") { spacerGap = Math.max(spacerGap, lb.height || 8); lb = null; }
    if (rb?.type === "spacer") { spacerGap = Math.max(spacerGap, rb.height || 8); rb = null; }
    const gap = (tRow.gap || 0) + spacerGap;
    // If both cells are empty (both were spacers, or both null), defer the gap
    // instead of emitting a standalone spacer row. The gap is then applied to
    // the next row that actually renders — including rows after hidden optional
    // courses — so spacing between visible courses is preserved regardless of
    // whether an optional course in between is ordered.
    if (!lb && !rb) {
      pendingGap += spacerGap + (tRow.gap || 0);
      continue;
    }

    // Consume any deferred spacer gap from previous spacer-only rows.
    // Course rows handle pendingGap separately (discarded when course is hidden).
    const consumeGap = () => { const g = gap + pendingGap; pendingGap = 0; return g; };

    // ── divider ──
    if (lb?.type === "divider" || rb?.type === "divider") {
      const db = lb?.type === "divider" ? lb : rb;
      rows.push({
        type: "_divider",
        thickness:    db.thickness    ?? 0.5,
        color:        db.color        ?? "#cccccc",
        marginTop:    db.marginTop    ?? 3,
        marginBottom: db.marginBottom ?? 3,
        gap: consumeGap(),
      });
      continue;
    }

    // ── pairing_label ──
    // Emits a section row with the label on whichever side (left/right) the block was placed.
    const plSide  = lb?.type === "pairing_label" ? "left" : "right";
    const plBlock = lb?.type === "pairing_label" ? lb : rb?.type === "pairing_label" ? rb : null;
    if (plBlock) {
      // Per-block control. Default is to keep the reserved row (back-compat with old behavior).
      // Set to false on the block to disable reserving space when no pairing is selected.
      // (We support both historic/internal key names to avoid breaking old saved templates.)
      const keepWhenNoPairing =
        plBlock.reserveWhenNoPairing === false ? false
        : plBlock.reserveWhenNoPairing === true ? true
        : plBlock.keepWhenNoPairing !== false;
      if (!hasPairing && !keepWhenNoPairing) {
        continue;
      }
      const autoLabel = PAIRING_LABELS[pkey] || "PAIRING";
      const allAutoLabels = new Set([
        ...Object.values(PAIRING_LABELS),
        // headings from before the rename
        "WINE PAIRING", "NON-ALCO PAIRING", "OUR STORY PAIRING", "PREMIUM PAIRING", "PREMIUM WINE PAIRING",
        "VINSKA SPREMLJAVA", "BREZALKOHOLNA SPREMLJAVA", "OUR STORY SPREMLJAVA", "PREMIUM SPREMLJAVA", "PREMIUM VINSKA SPREMLJAVA",
      ]);
      const label = (plBlock.text && !allAutoLabels.has(plBlock.text)) ? plBlock.text : autoLabel;
      rows.push({
        type: "section",
        label: hasPairing ? label : "",
        reserveHeight: true,
        reservePt: plBlock.reserveHeightPt ?? plBlock.reserveMinHeight ?? null,
        side: plSide,
        align: plBlock.align || "right",
        spacing: plBlock.spacing ?? 6,
        widthPreset: wp,
        gap: consumeGap(),
      });
      continue;
    }

    // ── title / logo → in-flow header row ──
    if (lb?.type === "title" || lb?.type === "logo" || rb?.type === "title" || rb?.type === "logo") {
      const tBlock = lb?.type === "title" ? lb : rb?.type === "title" ? rb : null;
      const lBlock = lb?.type === "logo"  ? lb : rb?.type === "logo"  ? rb : null;
      rows.push({ type: "_header", titleBlock: tBlock, logoBlock: lBlock, widthPreset: wp, gap: consumeGap() });
      continue;
    }

    // ── team → in-flow team row ──
    if (lb?.type === "team" || rb?.type === "team") {
      const tmBlock = lb?.type === "team" ? lb : rb;
      rows.push({ type: "_team", block: tmBlock, gap: consumeGap(), pinToBottom: !!tRow.pinToBottom });
      continue;
    }

    // ── goodbye → thank-you row ──
    const gbBlock = lb?.type === "goodbye" ? lb : rb?.type === "goodbye" ? rb : null;
    if (gbBlock) {
      rows.push({ type: "thankyou", _text: thankYouNote, fontSize: gbBlock.fontSize, align: gbBlock.align, gap: consumeGap(), pinToBottom: !!tRow.pinToBottom });
      continue;
    }

    // ── text ──
    if (lb?.type === "text" || rb?.type === "text") {
      const lText = lb?.type === "text" ? lb : null;
      const rText = rb?.type === "text" ? rb : null;
      const mkTextVal = (b) => b ? { title: b.bold ? (b.text || "") : "", sub: b.bold ? "" : (b.text || ""), fontSize: b.fontSize, lineHeight: b.lineHeight, align: b.align } : null;
      rows.push({ type: "course", courseKey: null, left: mkTextVal(lText), right: mkTextVal(rText), rowClass: "", widthPreset: wp, gap: consumeGap() });
      continue;
    }

    // All standalone drink rows use the courseColSplit so they align with course pairing text.
    const drinkRowWp = `${_courseLeft}/${100 - _courseLeft}`;

    // ── aperitif ──
    // Standalone aperitif row (no course in the row): consume the next aperitif
    // into the right column. When an aperitif block shares a row with a course,
    // fall through to the course handler below so the course still renders with
    // the aperitif in its right column instead of being discarded.
    // Use course-type (rowSpacing) rather than wine-only (wineRowSpacing) so the
    // dedicated aperitif row has the same margin-bottom as the overflow aperitif
    // rows that fill course right-columns, keeping all aperitifs evenly spaced.
    if ((isAperitif(lb) || isAperitif(rb)) && lb?.type !== "course" && rb?.type !== "course") {
      if (aQ.length > 0) rows.push({ type: "course", courseKey: null, left: null, right: fmtDrinkParts(aQ.shift()), rowClass: "", widthPreset: drinkRowWp, gap: consumeGap() });
      continue;
    }

    // ── digestivo ──
    // One block, one digestivo, in the order the guest ordered them — the same
    // contract the aperitif row above keeps. A table that had two and a menu
    // with one block prints the first; the second needs a second block, which
    // is the template saying how many it expects to pour.
    if ((isDigestivo(lb) || isDigestivo(rb)) && lb?.type !== "course" && rb?.type !== "course") {
      if (dQ.length > 0) rows.push({ type: "course", courseKey: null, left: null, right: fmtDigestivoParts(dQ.shift()), rowClass: "", widthPreset: drinkRowWp, gap: consumeGap() });
      continue;
    }

    // ── Standalone drinks block (by_the_glass / bottle) outside a course row ──
    const standaloneSrc = normDrinkSource(lb) || normDrinkSource(rb);
    if (standaloneSrc === "by_the_glass" || (lb?.type === "by_the_glass" || rb?.type === "by_the_glass")) {
      if (gQ.length > 0) rows.push({ type: "wine-only", right: fmtDrinkParts(gQ.shift()), widthPreset: drinkRowWp, gap: consumeGap() });
      continue;
    }
    if (standaloneSrc === "bottle" || (lb?.type === "bottle" || rb?.type === "bottle")) {
      if (bQ.length > 0) rows.push({ type: "wine-only", right: fmtDrinkParts(bQ.shift()), widthPreset: drinkRowWp, gap: consumeGap() });
      continue;
    }

    // ── course row ──
    if (lb?.type === "course") {
      const courseKey = lb.courseKey || "";
      // Normalized lookup handles raw course_keys that differ in punctuation
      const normKey = normalizeCourseToken(courseKey);
      const vc = visibleCourses.find(vc => vc.courseKey === courseKey || vc.courseKey === normKey);
      // Course hidden (e.g. beetroot not ordered) — preserve pendingGap so it
      // carries forward to the next visible course (e.g. a gap before an optional
      // cheese course still applies to whatever follows Venison when cheese is absent).
      if (!vc) { continue; }
      const { course, i } = vc;

      let dish = applyCourseRestriction(resolveCourse(course), restrictions, lang);
      let drink = null;

      const rbSource = normDrinkSource(rb);

      const optionalPairingDrink = (() => {
        // Resolve an optional-pairing drink for BOTH an explicit `optional_pairing`
        // row AND a plain `pairing` row whose course is optional-pairing-enabled.
        // Beetroot's template row is authored as `pairing`, but its drink data
        // lives only in optional_pairing_alco/na — without handling the `pairing`
        // case here it renders no drink at all. Courses without an
        // optional_pairing_flag fall through to null below, so normal pairing
        // courses are unaffected.
        if (rbSource !== "optional_pairing" && rbSource !== "pairing") return null;
        // No optional pairing on this course — it keeps its key and drink text
        // for a later re-enable, but its drink comes from the ordinary pairing
        // columns below, which print nothing for a guest without a package.
        if (!optionalPairingEnabled(course)) return null;
        const pairingFlag = normalizeCourseToken(course.optional_pairing_flag || "");
        if (!pairingFlag) return null;
        const pairingState = seat.optionalPairings?.[pairingFlag];
        // When the linked extra is shared from another seat (sharedWith != null),
        // the pairing belongs to the source seat — this seat shouldn't inherit
        // the default-on fallback. Without this, half-shared beetroot would
        // randomly add an optional pairing to the partner who never selected one.
        const linkedExtraKey = normalizeCourseToken(course.optional_flag || "");
        const linkedExtra = linkedExtraKey ? getExtra(linkedExtraKey) : null;
        const isSharedHere = (linkedExtra?.sharedWith ?? null) !== null;
        const isOrdered = pairingState?.ordered !== undefined
          ? !!pairingState.ordered
          : (isSharedHere ? false : course.optional_pairing_default_on !== false);
        if (!isOrdered) return null;
        const pairingOverride = pairingState?.mode;
        const isNonAlc = pairingOverride
          ? pairingOverride === "nonalc"
          : String(seat.pairing || "").trim() === "Non-Alc";
        if (isNonAlc) {
          const d = lang === "si"
            ? (course.optional_pairing_na_si || course.optional_pairing_na || course.na_si || course.na)
            : (course.optional_pairing_na || course.na);
          return (d?.name || d?.sub) ? d : null;
        }
        const d = lang === "si"
          ? (course.optional_pairing_alco_si || course.optional_pairing_alco || course.os_si || course.os || course.premium_si || course.premium || course.wp_si || course.wp)
          : (course.optional_pairing_alco || course.os || course.premium || course.wp);
        return (d?.name || d?.sub) ? d : null;
      })();

      // Aperitif assigned to this course's right column: show the next queued
      // aperitif here. The pairing resolution below is guarded so it won't
      // overwrite it, and the dish on the left still renders normally.
      if (isAperitif(rb)) {
        if (aQ.length > 0) { const d = fmtDrinkParts(aQ.shift()); drink = { name: d.title || "", sub: d.sub || "" }; }
      }

      // A digestivo block SHARING a course row — which is where it naturally
      // goes, beside the course it is served with. Without this it resolved
      // nothing and fell through to the pairing columns, so the block printed
      // the guest's wine pairing or a blank instead of their coffee.
      if (isDigestivo(rb)) {
        if (dQ.length > 0) { const d = fmtDigestivoParts(dQ.shift()); drink = { name: d.title || "", sub: d.sub || "" }; }
      }

      // by_the_glass or bottle source on a course row — consume from queue
      if (rbSource === "by_the_glass") {
        if (gQ.length > 0) drink = (() => { const d = fmtDrinkParts(gQ.shift()); return { name: d.title || "", sub: d.sub || "" }; })();
      }
      if (rbSource === "bottle") {
        if (bQ.length > 0) drink = (() => { const d = fmtDrinkParts(bQ.shift()); return { name: d.title || "", sub: d.sub || "" }; })();
      }

      if (lb.showPairing === false && !optionalPairingDrink && rbSource !== "optional_pairing" && rbSource !== "by_the_glass" && rbSource !== "bottle") {
        // showPairing toggle off — don't resolve any drink for this course row
      } else if ((rbSource === "pairing" || rbSource === "optional_pairing" || optionalPairingDrink || drink)
                 && !isAperitif(rb) && !isDigestivo(rb)) {
        if (pkey) {
          drink = optionalPairingDrink || (lang === "si" ? (course[`${pkey}_si`] || course[pkey]) : course[pkey]);

          // Legacy optional-course pairing override (extras.pairing string).
          // Skip when the new optionalPairings system already resolved the drink —
          // the new mode-based system takes precedence and the legacy pairing field
          // is always "—" for cycling-button extras, which would null the drink.
          if (!optionalPairingDrink) {
            const optionalKey = normalizeCourseToken(course.optional_flag || "");
            const optionalExtra = optionalKey ? getExtra(optionalKey) : null;
            if (optionalExtra?.ordered) {
              const beetPair = String(optionalExtra.pairing || "—").trim();
              if (beetPair === "N/A" || beetPair === "Non-Alc") {
                drink = (lang === "si" ? (course.na_si || course.na) : course.na) || null;
              } else if (beetPair === "Champagne" || beetPair === "Wine") {
                drink = (lang === "si"
                  ? (course.os_si || course.os || course.premium_si || course.premium || course.wp_si || course.wp)
                  : (course.os || course.premium || course.wp)) || null;
              } else { drink = null; }
            }
          }

          // By-the-glass fallback from Danube Salmon onwards
          if (!drink && i >= DANUBE_SALMON_IDX && gQ.length > 0 && rb?.showByGlass !== false) {
            const d = fmtDrinkParts(gQ.shift());
            drink = { name: d.title || "", sub: d.sub || "" };
          }
        } else {
          if (optionalPairingDrink) {
            drink = optionalPairingDrink;
          }
          // No pairing package — by-the-glass or bottle from Danube onwards
          if (!drink && i >= DANUBE_SALMON_IDX && gQ.length > 0 && rb?.showByGlass !== false) {
            const d = fmtDrinkParts(gQ.shift());
            drink = { name: d.title || "", sub: d.sub || "" };
          } else if (!drink && i >= DANUBE_SALMON_IDX && bQ.length > 0 && rb?.showBottle !== false) {
            const d = fmtDrinkParts(bQ.shift());
            drink = { name: d.title || "", sub: d.sub || "" };
          }
        }
      }

      // Aperitif overflow: remaining aperitifs fill into pre-Danube course right columns
      // so e.g. a 2nd aperitif shows alongside Sour Soup, 3rd alongside Linzer Eye, etc.
      if (lb.showPairing !== false && !drink && aQ.length > 0 && i < DANUBE_SALMON_IDX) {
        const d = fmtDrinkParts(aQ.shift());
        drink = { name: d.title || "", sub: d.sub || "" };
      }

      // Per-seat output overrides (ephemeral, set in the service view)
      const outOv = seatOutputOverrides[courseKey] || seatOutputOverrides[normKey];
      if (outOv) {
        if (typeof outOv.name      === "string") dish  = { ...(dish  || {}), name: outOv.name      };
        if (typeof outOv.sub       === "string") dish  = { ...(dish  || {}), sub:  outOv.sub       };
        if (typeof outOv.drinkName === "string") drink = { ...(drink || {}), name: outOv.drinkName };
        if (typeof outOv.drinkSub  === "string") drink = { ...(drink || {}), sub:  outOv.drinkSub  };
      }

      rows.push({
        type: "course",
        courseKey: normKey,
        left:  { title: dish?.name || "", sub: dish?.sub || "" },
        right: drink ? { title: drink.name || "", sub: drink.sub || "" } : null,
        rowClass: "",
        widthPreset: wp,
        gap: consumeGap(),
      });
      continue;
    }
  }


  // ── Append leftover drink queues after template walk ──────────────────────
  const _drinkRowWp = `${_courseLeft}/${100 - _courseLeft}`;
  while (gQ.length > 0) rows.push({ type: "wine-only", right: fmtDrinkParts(gQ.shift()), widthPreset: _drinkRowWp });
  while (bQ.length > 0) rows.push({ type: "wine-only", right: fmtDrinkParts(bQ.shift()), widthPreset: _drinkRowWp });

  if (_rowsOnly) return rows;

  // ── Extract header/footer settings from template blocks ──────────────────
  // These override the global layoutStyles defaults when the editor has
  // configured them explicitly on the title/logo/team/goodbye blocks.
  let titleBlock = null, logoBlock = null;
  for (const tRow of template.rows) {
    if (!titleBlock && tRow.left?.type  === "title") titleBlock = tRow.left;
    if (!titleBlock && tRow.right?.type === "title") titleBlock = tRow.right;
    if (!logoBlock  && tRow.left?.type  === "logo")  logoBlock  = tRow.left;
    if (!logoBlock  && tRow.right?.type === "logo")  logoBlock  = tRow.right;
  }

  const titleFontSize = titleBlock?.fontSize  ?? 13.9;
  const titleTracking = titleBlock?.tracking  ?? 0.035;
  const titleTransform = (titleBlock?.uppercase !== false) ? "uppercase" : "none";
  const titleAlign    = titleBlock?.align     ?? "left";

  // The logo block's own size/offset win — they are what the layout builder
  // edits. layoutStyles.logo* are a leftover of the old flat layout editor
  // (nothing edits them any more); they only apply to a block without a value.
  const blockNum = (v) => (v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v))) ? Number(v) : null;
  const logoSize    = blockNum(logoBlock?.size)    ?? s("logoSize",    10.5);
  const logoOffsetX = blockNum(logoBlock?.offsetX) ?? s("logoOffsetX", 0);
  const logoOffsetY = blockNum(logoBlock?.offsetY) ?? s("logoOffsetY", 0);

  // ── Render helpers ────────────────────────────────────────────────────────

  /**
   * Render a left or right content block into a .menu-col div.
   * Accepts optional inline style override from text blocks.
   */
  const renderBlock = (block, cls = "") => {
    if (!block || (!block.title && !block.sub)) return `<div class="menu-col ${cls}"></div>`;
    const styleAttr = (() => {
      const parts = [];
      if (block.fontSize)   parts.push(`font-size:${block.fontSize}pt`);
      if (block.lineHeight) parts.push(`line-height:${block.lineHeight}`);
      if (block.align && block.align !== "left") parts.push(`text-align:${block.align}`);
      return parts.length ? ` style="${parts.join(";")}"` : "";
    })();
    return `<div class="menu-col ${cls}"${styleAttr}>${block.title ? `<div class="menu-main">${esc(block.title)}</div>` : ""}${block.sub ? `<div class="menu-sub">${esc(block.sub)}</div>` : ""}</div>`;
  };

  /**
   * Convert a widthPreset string to an inline CSS grid-template-columns value.
   */
  const gridCols = (preset) => {
    const { leftFr, rightFr } = parseWidthPreset(preset);
    return `grid-template-columns:minmax(0,${leftFr}fr) minmax(0,${rightFr}fr)`;
  };

  // ── Date and title (needed by _header row renderer) ──────────────────────
  const _today = new Date();
  const _d = _today.getDate();
  const _MONTHS_EN = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  const _MONTHS_SI = ["Januar","Februar","Marec","April","Maj","Junij","Julij","Avgust","September","Oktober","November","December"];
  const menuDate = lang === "si"
    ? `${_d}. ${_MONTHS_SI[_today.getMonth()]} ${_today.getFullYear()}`
    : (() => {
        const sfx = [11,12,13].includes(_d) ? "th" : _d%10===1 ? "st" : _d%10===2 ? "nd" : _d%10===3 ? "rd" : "th";
        return `${_d}${sfx} of ${_MONTHS_EN[_today.getMonth()]}, ${_today.getFullYear()}`;
      })();
  const safeTitle = esc(String(menuTitle || "").replace(/\s+/g, " ").trim());

  // ── Render rows to HTML ───────────────────────────────────────────────────
  const menuRowsHtml = rows.map(row => {
    const gapPt = Number(row.gap || 0) || 0;
    const gapStyle = gapPt ? `margin-top:${gapPt}pt;` : "";
    const pin = row.pinToBottom;

    if (row.type === "_divider") {
      const t  = row.thickness ?? 0.5;
      const c  = row.color     ?? "#cccccc";
      const mt = (row.marginTop    ?? 3) + (row.gap || 0);
      const mb = row.marginBottom  ?? 3;
      return `<hr style="border:none;border-top:${t}pt solid ${esc(c)};margin:${mt}pt 0 ${mb}pt;">`;
    }
    if (row.type === "section") {
      const ta = row.align && row.align !== "left" ? `text-align:${row.align};` : "";
      const mbPt = (row.spacing ?? 6);
      const reserveHeight = row.reserveHeight !== false;
      const labelHasText = String(row.label || "").trim().length > 0;
      const labelVisibility = !labelHasText && reserveHeight ? "visibility:hidden;" : "";
      const labelText = labelHasText ? esc(row.label || "") : (reserveHeight ? "&nbsp;" : "");
      const labelHtml = `<div class="menu-section-label" style="${ta}${labelVisibility}">${labelText}</div>`;
      const emptyDiv = `<div></div>`;
      const leftHtml = row.side === "left" ? labelHtml : emptyDiv;
      const rightHtml = row.side === "right" ? labelHtml : emptyDiv;
      const reservePt = Number(row.reservePt ?? 0) || 0;
      const reserveStyle = reserveHeight && reservePt > 0 ? `min-height:${reservePt}pt;` : "";
      return `<div class="menu-row" style="${gapStyle}${reserveStyle}margin-bottom:${mbPt}pt;${gridCols(row.widthPreset)}">${leftHtml}${rightHtml}</div>`;
    }
    if (row.type === "wine-only") {
      return `<div class="menu-row wine-only" style="${gapStyle}${gridCols(row.widthPreset)}">${renderBlock(null, "left")}${renderBlock(row.right, "right")}</div>`;
    }
    if (row.type === "_header") {
      const hasTitle = !!row.titleBlock;
      // Only an inline image may be stamped into the src — never an arbitrary URL.
      const second = typeof row.logoBlock?.secondLogo === "string"
        && /^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(row.logoBlock.secondLogo)
        ? row.logoBlock.secondLogo : "";
      const hasLogo  = !!row.logoBlock && (!!_logo || !!second);
      const titleHtml = hasTitle
        ? `<div id="title">${safeTitle}<div id="menu-date">${esc(menuDate)}</div></div>`
        : "";
      const secondW = Number(row.logoBlock?.secondLogoSize) > 0 ? Number(row.logoBlock.secondLogoSize) : logoSize;
      const secondGap = Number.isFinite(Number(row.logoBlock?.secondLogoGap)) ? Number(row.logoBlock.secondLogoGap) : 2.5;
      const logoHtml = !hasLogo ? "" : second
        ? `<div id="logo" style="display:flex;flex-direction:column;align-items:center;">`
          + (_logo ? `<img src="${_logo}" alt="Logo">` : "")
          + `<img class="logo-second" src="${second}" alt="" style="width:${secondW}mm;${_logo ? `margin-top:${secondGap}mm;` : ""}">`
          + `</div>`
        : `<div id="logo"><img src="${_logo}" alt="Logo"></div>`;
      return `<div class="menu-header-row" style="${gapStyle}">${titleHtml}${logoHtml}</div>`;
    }
    if (row.type === "_team") {
      const tmB = row.block || {};
      const spacing = tmB.spacing ?? 1.4;
      const names = teamNames;
      const taStyle = (tmB.align && tmB.align !== "left") ? `text-align:${tmB.align};` : "";
      return `<div id="team" class="${pin ? "pin-bottom" : ""}" style="${pin ? "" : gapStyle}${taStyle}"><div class="menu-main" style="margin-bottom:${spacing}pt">TEAM:</div><div>${esc(names)}</div></div>`;
    }
    if (row.type === "thankyou") {
      const fs = row.fontSize ? `font-size:${row.fontSize}pt;` : "";
      const ta = (row.align && row.align !== "left") ? `text-align:${row.align};` : "";
      return `<div class="menu-thankyou ${pin ? "pin-bottom" : ""}" style="${pin ? "" : gapStyle}${fs}${ta}">${esc(row._text)}</div>`;
    }
    // course / text rows
    const ckAttr = row.courseKey ? ` data-ck="${esc(row.courseKey)}"` : "";
    return `<div class="menu-row ${row.rowClass || ""}${pin ? " pin-bottom" : ""}" style="${pin ? "" : gapStyle}${gridCols(row.widthPreset)}"${ckAttr}>${renderBlock(row.left, "left")}${renderBlock(row.right, "right")}</div>`;
  }).join("");

  // ── HTML output ───────────────────────────────────────────────────────────
  // Single unified rendering path — same CSS and structure used in both the
  // live editor preview and the final print window.

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<title>${safeTitle}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Roboto+Mono:wght@400;700&display=swap" rel="stylesheet">
<style>
*{margin:0;padding:0;box-sizing:border-box;}
:root{
  --page-w:148mm;--page-h:210mm;
  --pad-t:${s("padTop",8.4)}mm;--pad-r:${s("padRight",12)}mm;
  --pad-b:${s("padBottom",8.2)}mm;--pad-l:${s("padLeft",12)}mm;
  --inner-h:calc(var(--page-h) - var(--pad-t) - var(--pad-b));
}
@page{size:A5 portrait;margin:0;}
html,body{width:var(--page-w);height:var(--page-h);overflow:hidden;background:#fff;color:#000;font-family:'Roboto Mono',monospace;font-size:${s("fontSize",6.75)}pt;line-height:1.08;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
body{position:relative;}
#sheet{width:var(--page-w);height:var(--page-h);overflow:hidden;position:relative;background:#fff;}
#frame{position:absolute;inset:0;padding:var(--pad-t) var(--pad-r) var(--pad-b) var(--pad-l);overflow:hidden;}
#scaleTarget{width:100%;min-height:var(--inner-h);display:flex;flex-direction:column;transform-origin:top left;}
.menu-header-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;column-gap:${s("headerColGap",8.6)}mm;margin-bottom:${s("headerSpacing",7)}mm;}
#title{font-size:${titleFontSize}pt;font-weight:700;letter-spacing:${titleTracking}em;text-transform:${titleTransform};text-align:${titleAlign};}
#menu-date{font-size:5.8pt;font-weight:400;letter-spacing:0.02em;margin-top:${s("menuDateMarginTop",0.8)}mm;text-transform:none;}
#logo{transform:translate(${logoOffsetX}mm,${logoOffsetY}mm);}
#logo img{width:${logoSize}mm;display:block;}
#menu{width:100%;flex:1;display:flex;flex-direction:column;}
.pin-bottom{margin-top:auto;}
/* Per-row grid-template-columns are set via inline styles on each .menu-row */
.menu-row{display:grid;column-gap:${s("colGap", 9)}mm;align-items:start;break-inside:avoid;page-break-inside:avoid;}
.menu-row{margin-bottom:${s("rowSpacing",3.15)}pt;}
.menu-row.wine-only{margin-bottom:${s("wineRowSpacing",4.5)}pt;}

.menu-col{min-width:0;}
.menu-main{font-weight:700;line-height:1.02;letter-spacing:0.012em;overflow-wrap:anywhere;text-transform:uppercase;}
.menu-sub{line-height:1.08;margin-top:${s("menuSubMarginTop",0.75)}pt;overflow-wrap:anywhere;}
.menu-section-label{font-weight:700;letter-spacing:0.042em;padding-top:${s("sectionLabelPaddingTop",0.6)}pt;text-transform:uppercase;}
.menu-thankyou{margin-top:${s("thankYouSpacing",7)}pt;font-size:6.55pt;font-style:normal;}
#team{font-size:6.5pt;line-height:1.2;overflow-wrap:anywhere;}
#team .menu-main{margin-bottom:0;}
</style>
</head>
<body>
<div id="sheet"><div id="frame"><div id="scaleTarget">
<div id="menu">${menuRowsHtml}</div>
</div></div></div>
<script>
(function(){
  const MIN_SCALE = ${s("minScale", 0.58)};
  const MAX_TRIES = 80;
  function fit(){
    const frame = document.getElementById('frame');
    const target = document.getElementById('scaleTarget');
    if (!frame || !target) return;
    target.style.transform = 'scale(1)';
    target.style.width = '100%';
    const maxH = frame.clientHeight;
    const maxW = frame.clientWidth;
    const naturalH = target.scrollHeight;
    const naturalW = target.scrollWidth;
    let scale = Math.min(1, maxH / naturalH, maxW / naturalW);
    scale = Math.max(Math.min(scale, 1), MIN_SCALE);
    let tries = 0;
    while (tries < MAX_TRIES) {
      target.style.transform = 'scale(' + scale + ')';
      target.style.width = (100 / scale) + '%';
      const rect = target.getBoundingClientRect();
      if (rect.height <= maxH - 1 && rect.width <= maxW - 1) break;
      scale -= 0.01;
      if (scale <= MIN_SCALE) {
        scale = MIN_SCALE;
        target.style.transform = 'scale(' + scale + ')';
        target.style.width = (100 / scale) + '%';
        break;
      }
      tries += 1;
    }
  }
  window.addEventListener('load', function(){ setTimeout(fit, 80); });
  window.addEventListener('resize', fit);
  window.addEventListener('beforeprint', fit);
  window.addEventListener('afterprint', fit);
})();
</script>
</body>
</html>`;
}
