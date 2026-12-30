import { describe, it, expect } from "vitest";
import { generateMenuHTML, normalizeMenuRules } from "../utils/menuGenerator.js";
import { makeRow, makeBlock } from "../utils/menuTemplateSchema.js";

// ── Fixtures ───────────────────────────────────────────────────────────────────

function makeSeat(overrides = {}) {
  return { id: 1, pairing: "—", extras: {}, glasses: [], cocktails: [], beers: [], ...overrides };
}

function makeTable(overrides = {}) {
  return { menuType: "", restrictions: [], bottleWines: [], ...overrides };
}

function makeCourse(name, sub = "", opts = {}) {
  return {
    course_key: name.toLowerCase().replace(/\s+/g, "_"),
    course_category: opts.course_category || "main",
    menu: { name, sub },
    menu_si: opts.menu_si || null,
    position: opts.position ?? 1,
    optional_flag: opts.optional_flag || "",
    optional_pairing_flag: opts.optional_pairing_flag || "",
    optional_pairing_label: opts.optional_pairing_label || "",
    // Opt-in, as in production: a course sells an optional pairing only when
    // its record says so, whatever key it happens to be carrying.
    optional_pairing_enabled: opts.optional_pairing_enabled ?? false,
    optional_pairing_default_on: opts.optional_pairing_default_on ?? true,
    optional_pairing_alco: opts.optional_pairing_alco || null,
    optional_pairing_alco_si: opts.optional_pairing_alco_si || null,
    optional_pairing_na: opts.optional_pairing_na || null,
    optional_pairing_na_si: opts.optional_pairing_na_si || null,
    show_on_short: opts.show_on_short || false,
    short_order: opts.short_order || null,
    section_gap_before: false,
    is_snack: false,
    restrictions: opts.restrictions || {},
    wp: opts.wp || null,
    na: opts.na || null,
    os: opts.os || null,
    premium: opts.premium || null,
    wp_si: opts.wp_si || null,
    force_pairing_title: opts.force_pairing_title || "",
    force_pairing_sub: opts.force_pairing_sub || "",
    force_pairing_title_si: opts.force_pairing_title_si || "",
    force_pairing_sub_si: opts.force_pairing_sub_si || "",
  };
}

function render(seatOpts = {}, tableOpts = {}, courses = [], genOpts = {}) {
  return generateMenuHTML({
    seat: makeSeat(seatOpts),
    table: makeTable(tableOpts),
    menuCourses: courses,
    ...genOpts,
  });
}

/** Minimal template that includes a pairing_label block for pairing-label tests */
function makePairingTemplate(courses = []) {
  return {
    version: 2,
    rows: [
      { id: "hdr", left: { type: "title", text: "" }, right: { type: "logo" }, widthPreset: "55/45", gap: 0 },
      { id: "pl",  left: null, right: { type: "pairing_label", text: "", align: "right" }, widthPreset: "55/45", gap: 0 },
      ...courses.map((c, i) => ({
        id: `c_${i}`,
        left:  { type: "course", courseKey: c.course_key },
        right: { type: "pairing" },
        widthPreset: "55/45",
        gap: 0,
      })),
    ],
  };
}

describe("normalizeMenuRules", () => {
  it("keeps overwrite title/thank-you flag configurable", () => {
    const rules = normalizeMenuRules({ overwriteTitleAndThankYouOnLanguageSwitch: false });
    expect(rules.overwriteTitleAndThankYouOnLanguageSwitch).toBe(false);
  });

});

// ── Basic structure ────────────────────────────────────────────────────────────

describe("generateMenuHTML — basic structure", () => {
  it("returns a valid HTML document string", () => {
    const html = render();
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("</html>");
  });

  it("includes the menu title in the output", () => {
    const html = render({}, {}, [], { menuTitle: "SPRING MENU" });
    expect(html).toContain("SPRING MENU");
  });

  it("HTML-escapes special characters in the menu title", () => {
    const html = render({}, {}, [], { menuTitle: 'A & B <Menu>' });
    expect(html).toContain("A &amp; B &lt;Menu&gt;");
    expect(html).not.toContain("<Menu>");
  });

  it("includes the thank-you note", () => {
    const html = render({}, {}, [], { thankYouNote: "See you again soon." });
    expect(html).toContain("See you again soon.");
  });

  it("includes team names", () => {
    const html = render({}, {}, [], { teamNames: "Alice, Bob" });
    expect(html).toContain("Alice, Bob");
  });

  it("returns an empty courses section when no menuCourses provided", () => {
    const html = render();
    // Should still be valid HTML
    expect(html).toContain('<div id="menu">');
    // No course rows — only the thank-you div should be inside #menu
    expect(html).not.toContain('class="menu-row');
  });

  it("falls back to the default template when the stored template has zero rows", () => {
    // Regression: a profile saved with menuTemplate {version:2, rows:[]} used
    // to be accepted as-is and rendered a completely blank page in the seat
    // preview and the PDF. An empty-rows template must behave like no template.
    const courses = [makeCourse("LAMB", "rosemary jus")];
    const html = render({}, {}, courses, {
      menuTitle: "SPRING MENU",
      menuTemplate: { version: 2, rows: [] },
    });
    expect(html).toContain("SPRING MENU");
    expect(html).toContain("LAMB");
    expect(html).toContain('class="menu-row');
  });
});

// ── Course rendering ───────────────────────────────────────────────────────────

describe("generateMenuHTML — course rendering", () => {
  it("renders course name in the left column", () => {
    const courses = [makeCourse("LAMB", "rosemary jus")];
    const html = render({}, {}, courses);
    expect(html).toContain("LAMB");
    expect(html).toContain("rosemary jus");
  });

  it("HTML-escapes dish names", () => {
    const courses = [makeCourse("DUCK & LIVER", "reduction")];
    const html = render({}, {}, courses);
    expect(html).toContain("DUCK &amp; LIVER");
    expect(html).not.toContain("DUCK & LIVER");
  });

  it("renders multiple courses in order", () => {
    const courses = [
      makeCourse("SOUP", "", { position: 1 }),
      makeCourse("MAIN", "", { position: 2 }),
      makeCourse("DESSERT", "", { position: 3 }),
    ];
    const html = render({}, {}, courses);
    const soupIdx  = html.indexOf("SOUP");
    const mainIdx  = html.indexOf("MAIN");
    const dessertIdx = html.indexOf("DESSERT");
    expect(soupIdx).toBeLessThan(mainIdx);
    expect(mainIdx).toBeLessThan(dessertIdx);
  });

  it("applies section_gap_before from course data when template lacks spacer row", () => {
    const venison = makeCourse("VENISON", "", { position: 1 });
    const sheepCheese = makeCourse("SHEEP CHEESE", "", { position: 2 });
    sheepCheese.section_gap_before = true;
    const template = {
      version: 2,
      rows: [
        { id: "c1", left: { type: "course", courseKey: venison.course_key }, right: { type: "pairing" }, widthPreset: "55/45", gap: 0 },
        { id: "c2", left: { type: "course", courseKey: sheepCheese.course_key }, right: { type: "pairing" }, widthPreset: "55/45", gap: 0 },
      ],
    };
    const rows = generateMenuHTML({
      seat: makeSeat({ pairing: "—" }),
      table: makeTable(),
      menuCourses: [venison, sheepCheese],
      menuTemplate: template,
      _rowsOnly: true,
    });
    const courseRows = rows.filter(r => r.type === "course");
    // section_gap_before legacy spacing is no longer used; gaps should be explicit in the template.
    expect(courseRows[1].gap).toBe(0);
  });
});

// ── Dietary restriction application ───────────────────────────────────────────

describe("generateMenuHTML — restriction substitutions", () => {
  it("substitutes veg alternative when seat has veg restriction", () => {
    const courses = [makeCourse("LAMB", "rosemary jus", {
      restrictions: { veg: { name: "MUSHROOM", sub: "truffle" } },
    })];
    const tableWithRestriction = makeTable({
      restrictions: [{ note: "veg", pos: 1 }],
    });
    const html = generateMenuHTML({
      seat: makeSeat({ id: 1 }),
      table: tableWithRestriction,
      menuCourses: courses,
    });
    expect(html).toContain("MUSHROOM");
    expect(html).not.toContain(">LAMB<");
  });

  it("keeps original dish when restriction has no matching course data", () => {
    const courses = [makeCourse("LAMB", "rosemary jus", { restrictions: {} })];
    const tableWithRestriction = makeTable({
      restrictions: [{ note: "gluten" }],
    });
    const html = generateMenuHTML({
      seat: makeSeat({ id: 1 }),
      table: tableWithRestriction,
      menuCourses: courses,
    });
    expect(html).toContain("LAMB");
  });

  it("only applies restriction to the matching seat, not others", () => {
    // Restriction with pos: 1 only applies to seat 1
    const courses = [makeCourse("LAMB", "", {
      restrictions: { veg: { name: "TOFU", sub: "" } },
    })];
    const tableWithRestriction = makeTable({
      restrictions: [{ note: "veg", pos: 1 }],
    });
    // Seat 2 — should see LAMB
    const htmlSeat2 = generateMenuHTML({
      seat: makeSeat({ id: 2 }),
      table: tableWithRestriction,
      menuCourses: courses,
    });
    expect(htmlSeat2).toContain("LAMB");
    expect(htmlSeat2).not.toContain("TOFU");

    // Seat 1 — should see TOFU
    const htmlSeat1 = generateMenuHTML({
      seat: makeSeat({ id: 1 }),
      table: tableWithRestriction,
      menuCourses: courses,
    });
    expect(htmlSeat1).toContain("TOFU");
  });

  it("applies unassigned restriction (pos: null) to every seat menu", () => {
    const courses = [makeCourse("CHICKEN GIZZARD", "with mushroom and chestnut", {
      restrictions: { veg: { name: "MUSHROOM DUMPLING", sub: "" } },
    })];
    const table = makeTable({ restrictions: [{ note: "veg", pos: null }] });
    const html1 = generateMenuHTML({ seat: makeSeat({ id: 1 }), table, menuCourses: courses });
    const html2 = generateMenuHTML({ seat: makeSeat({ id: 2 }), table, menuCourses: courses });
    expect(html1).toContain("MUSHROOM DUMPLING");
    expect(html1).not.toContain("CHICKEN GIZZARD");
    expect(html2).toContain("MUSHROOM DUMPLING");
    expect(html2).not.toContain("CHICKEN GIZZARD");
  });
});

// ── Extras filtering (beetroot / cheese / cake) ───────────────────────────────

describe("generateMenuHTML — extras filtering", () => {
  const beetrootCourse = makeCourse("BEETROOT", "bear fat", { course_category: "optional", optional_flag: "beetroot" });
  const cheeseCourse   = makeCourse("CHEESE", "condiments", { course_category: "optional", optional_flag: "cheese" });
  const cakeCourse     = makeCourse("PEAR", "walnut", { course_category: "celebration", optional_flag: "cake" });
  const mainCourse     = makeCourse("LAMB", "rosemary");

  it("hides beetroot course when seat has not ordered beetroot", () => {
    const html = render({}, {}, [mainCourse, beetrootCourse]);
    expect(html).toContain("LAMB");
    expect(html).not.toContain("BEETROOT");
  });

  it("shows beetroot course when seat has ordered beetroot", () => {
    const html = render({ extras: { beetroot: { ordered: true } } }, {}, [mainCourse, beetrootCourse]);
    expect(html).toContain("BEETROOT");
  });

  it("hides cheese course when not ordered", () => {
    const html = render({}, {}, [mainCourse, cheeseCourse]);
    expect(html).not.toContain("CHEESE");
  });

  it("shows cheese course when ordered", () => {
    const html = render({ extras: { cheese: { ordered: true } } }, {}, [mainCourse, cheeseCourse]);
    expect(html).toContain("CHEESE");
  });

  it("shows cake course when seat has ordered cake optional", () => {
    const html = render({ extras: { cake: { ordered: true } } }, {}, [mainCourse, cakeCourse]);
    expect(html).toContain("PEAR");
  });

  it("hides cake course when no birthday and not ordered", () => {
    const html = render({}, {}, [mainCourse, cakeCourse]);
    expect(html).not.toContain("PEAR");
  });

  it("gap before hidden optional course is applied to the next visible course", () => {
    const venison   = makeCourse("VENISON", "truffle");
    const sheep     = makeCourse("SHEEP_CHEESE", "juniper", { course_category: "optional", optional_flag: "cheese" });
    const sunchoke  = makeCourse("SUNCHOKE", "rosehip");
    const template = {
      version: 2,
      rows: [
        { id: "v",   left: { type: "course", courseKey: venison.course_key  }, right: null, widthPreset: "55/45", gap: 0 },
        { id: "gap", left: null, right: null, widthPreset: "55/45", gap: 14 },
        { id: "sc",  left: { type: "course", courseKey: sheep.course_key    }, right: null, widthPreset: "55/45", gap: 0 },
        { id: "su",  left: { type: "course", courseKey: sunchoke.course_key }, right: null, widthPreset: "55/45", gap: 0 },
      ],
    };

    // When cheese is ordered the gap appears before SHEEP_CHEESE
    const htmlWith = render(
      { extras: { cheese: { ordered: true } } }, {}, [venison, sheep, sunchoke],
      { menuTemplate: template }
    );
    const cheeseSectionIdx = htmlWith.indexOf("SHEEP_CHEESE");
    expect(htmlWith.slice(0, cheeseSectionIdx)).toContain("margin-top:14pt");

    // When cheese is NOT ordered the gap must carry forward to SUNCHOKE
    const htmlWithout = render({}, {}, [venison, sheep, sunchoke], { menuTemplate: template });
    expect(htmlWithout).not.toContain("SHEEP_CHEESE");
    const sunchokeSectionIdx = htmlWithout.indexOf("SUNCHOKE");
    expect(htmlWithout.slice(0, sunchokeSectionIdx)).toContain("margin-top:14pt");
  });
});

// ── menuType no longer filters courses (show_on_short filtering removed; ───────
//    short vs. long is now driven entirely by the supplied layout template) ─────

describe("generateMenuHTML — menuType does not filter courses", () => {
  const courses = [
    makeCourse("SOUP",     "", { position: 1 }),
    makeCourse("SALAD",    "", { position: 2 }),
    makeCourse("MAIN",     "", { position: 3 }),
    makeCourse("DESSERT",  "", { position: 4 }),
  ];

  it("renders all courses when menuType is not 'short'", () => {
    const html = render({}, { menuType: "" }, courses);
    expect(html).toContain("SOUP");
    expect(html).toContain("SALAD");
    expect(html).toContain("MAIN");
    expect(html).toContain("DESSERT");
  });

  it("still renders all courses when menuType is 'short' (content is template-driven)", () => {
    const html = render({}, { menuType: "short" }, courses);
    expect(html).toContain("SOUP");
    expect(html).toContain("SALAD");
    expect(html).toContain("MAIN");
    expect(html).toContain("DESSERT");
  });

  it("renders courses in template/position order", () => {
    const html = render({}, { menuType: "short" }, courses);
    expect(html.indexOf("SOUP")).toBeLessThan(html.indexOf("MAIN"));
  });
});

// ── Pairing ───────────────────────────────────────────────────────────────────

describe("generateMenuHTML — pairing", () => {
  const wineEntry = { name: "Klinec Mora", sub: "Brda, Slovenia" };
  const courses = [
    makeCourse("TROUT", "", { position: 1, wp: wineEntry }),
    makeCourse("LAMB",  "", { position: 2, wp: wineEntry }),
  ];

  it("shows no pairing section when seat pairing is '—'", () => {
    const html = render({ pairing: "—" }, {}, courses);
    expect(html).not.toContain("THROUGH THE REGION");
  });

  it("keeps section spacing row when pairing label exists but seat has no pairing", () => {
    const html = render({ pairing: "—" }, {}, courses, { menuTemplate: makePairingTemplate(courses) });
    expect(html).toContain('class="menu-section-label"');
    expect(html).toContain("visibility:hidden");
    expect(html).not.toContain("THROUGH THE REGION");
  });

  it("shows THROUGH THE REGION section header when seat has Wine pairing", () => {
    const html = render({ pairing: "Wine" }, {}, courses, { menuTemplate: makePairingTemplate(courses) });
    expect(html).toContain("THROUGH THE REGION");
  });

  it("shows CLEAR HEAD section header for Non-Alc pairing", () => {
    const naEntry = { name: "Elderflower", sub: "sparkling" };
    const naCourses = [makeCourse("TROUT", "", { na: naEntry })];
    const html = render({ pairing: "Non-Alc" }, {}, naCourses, { menuTemplate: makePairingTemplate(naCourses) });
    expect(html).toContain("CLEAR HEAD");
  });

  it("includes wine name in right column when pairing active", () => {
    const html = render({ pairing: "Wine" }, {}, courses);
    expect(html).toContain("Klinec Mora");
  });

  it("does not force crayfish drink when forced-pairing block has no product", () => {
    const crayfish = makeCourse("CRAYFISH", "", { position: 1 });
    const html = render({ pairing: "—" }, {}, [crayfish]);
    expect(html).not.toContain("KITCHEN MARTINI");
  });

  it("does not inject fallback text from rules without forced-pairing product", () => {
    const crayfish = makeCourse("CRAYFISH", "", { position: 1 });
    const html = render({ pairing: "—" }, {}, [crayfish], {
      menuRules: { crayfishFallbackTitleEn: "CHEF MARTINI" },
    });
    expect(html).not.toContain("CHEF MARTINI");
  });

  it("renders optional pairing from course data based on seat pairing type", () => {
    const crayfish = makeCourse("CRAYFISH", "", {
      position: 1,
      optional_pairing_flag: "crayfish_pairing",
      optional_pairing_enabled: true,
      wp: { name: "Kitchen Martini", sub: "aquavit" },
      na: { name: "Garden Sour", sub: "apple" },
    });
    const template = {
      version: 2,
      rows: [
        { id: "hdr", left: { type: "title" }, right: { type: "logo" }, widthPreset: "55/45", gap: 0 },
        {
          id: "c1",
          left: { type: "course", courseKey: crayfish.course_key },
          right: { type: "drinks", drinkSource: "optional_pairing" },
          widthPreset: "55/45",
          gap: 0,
        },
      ],
    };
    const htmlAlco = render({ pairing: "Wine", optionalPairings: { crayfish_pairing: { ordered: true } } }, {}, [crayfish], { menuTemplate: template });
    const htmlNa = render({ pairing: "Non-Alc", optionalPairings: { crayfish_pairing: { ordered: true } } }, {}, [crayfish], { menuTemplate: template });
    expect(htmlAlco).toContain("Kitchen Martini");
    expect(htmlNa).toContain("Garden Sour");
  });

  it("defaults optional pairing to ALCO mode when seat pairing is unset", () => {
    const course = makeCourse("CRAYFISH", "", {
      position: 1,
      optional_pairing_flag: "crayfish_pairing",
      optional_pairing_enabled: true,
      wp: { name: "Kitchen Martini", sub: "aquavit" },
      na: { name: "Garden Sour", sub: "apple" },
    });
    const template = {
      version: 2,
      rows: [
        { id: "hdr", left: { type: "title" }, right: { type: "logo" }, widthPreset: "55/45", gap: 0 },
        {
          id: "c1",
          left: { type: "course", courseKey: course.course_key },
          right: { type: "drinks", drinkSource: "optional_pairing" },
          widthPreset: "55/45",
          gap: 0,
        },
      ],
    };
    const html = render(
      { pairing: "—", optionalPairings: { crayfish_pairing: { ordered: true } } },
      {},
      [course],
      { menuTemplate: template }
    );
    expect(html).toContain("Kitchen Martini");
    expect(html).not.toContain("Garden Sour");
  });

  it("does not auto-force custom keys from menu rules without forced-pairing products", () => {
    const venison = makeCourse("VENISON", "", { position: 1 });
    const html = render({ pairing: "—" }, {}, [venison], {
      menuRules: { forcePairingCourseKeys: ["venison"], crayfishFallbackTitleEn: "HOUSE PAIRING" },
    });
    expect(html).not.toContain("HOUSE PAIRING");
  });

  it("does not apply default-on optional pairing when the linked extra is shared from another seat", () => {
    // Reproduces the "shared beetroot accidentally adds pairing to the partner"
    // bug: seat B has beetroot only because seat A shared it (sharedWith=1),
    // and never selected its own optional pairing. The pairing must stay off.
    const beetroot = makeCourse("BEETROOT", "bear fat", {
      position: 1,
      course_category: "optional",
      optional_flag: "beetroot",
      optional_pairing_flag: "beet_pairing",
      optional_pairing_enabled: true,
      optional_pairing_default_on: true,
      wp: { name: "Champagne Brut", sub: "" },
      na: { name: "Sea Buckthorn Soda", sub: "" },
    });
    const template = {
      version: 2,
      rows: [
        { id: "hdr", left: { type: "title" }, right: { type: "logo" }, widthPreset: "55/45", gap: 0 },
        {
          id: "c1",
          left: { type: "course", courseKey: beetroot.course_key },
          right: { type: "drinks", drinkSource: "optional_pairing" },
          widthPreset: "55/45",
          gap: 0,
        },
      ],
    };
    const html = render(
      { id: 2, pairing: "Wine", extras: { beetroot: { ordered: true, sharedWith: 1 } } },
      {},
      [beetroot],
      { menuTemplate: template }
    );
    expect(html).toContain("BEETROOT");
    expect(html).not.toContain("Champagne Brut");
    expect(html).not.toContain("Sea Buckthorn Soda");
  });

  it("still applies optional pairing on the source seat when sharing", () => {
    // Sanity check: seat A (the source — sharedWith is null) still gets the
    // default-on pairing as before.
    const beetroot = makeCourse("BEETROOT", "bear fat", {
      position: 1,
      course_category: "optional",
      optional_flag: "beetroot",
      optional_pairing_flag: "beet_pairing",
      optional_pairing_enabled: true,
      optional_pairing_default_on: true,
      wp: { name: "Champagne Brut", sub: "" },
    });
    const template = {
      version: 2,
      rows: [
        { id: "hdr", left: { type: "title" }, right: { type: "logo" }, widthPreset: "55/45", gap: 0 },
        {
          id: "c1",
          left: { type: "course", courseKey: beetroot.course_key },
          right: { type: "drinks", drinkSource: "optional_pairing" },
          widthPreset: "55/45",
          gap: 0,
        },
      ],
    };
    const html = render(
      { id: 1, pairing: "Wine", extras: { beetroot: { ordered: true, sharedWith: null } } },
      {},
      [beetroot],
      { menuTemplate: template }
    );
    expect(html).toContain("Champagne Brut");
  });

  it("renders an optional pairing on a course whose template row is authored as plain 'pairing'", () => {
    // Real-world beetroot config: optional_pairing_* fields only (no wp/na/os),
    // but the template row's right block is `drinkSource: "pairing"` rather than
    // "optional_pairing". The drink must still render — otherwise beetroot shows
    // no pairing at all even when the guest selected it.
    const beetroot = makeCourse("BEETROOT", "bear fat", {
      position: 1,
      course_category: "optional",
      optional_flag: "beetroot",
      optional_pairing_flag: "beet_pairing",
      optional_pairing_enabled: true,
      optional_pairing_default_on: true,
      optional_pairing_alco: { name: "Champagne Brut", sub: "" },
      optional_pairing_na: { name: "Sea Buckthorn Soda", sub: "" },
    });
    const template = {
      version: 2,
      rows: [
        { id: "hdr", left: { type: "title" }, right: { type: "logo" }, widthPreset: "55/45", gap: 0 },
        {
          id: "c1",
          left: { type: "course", courseKey: beetroot.course_key },
          right: { type: "drinks", drinkSource: "pairing" }, // authored as plain pairing
          widthPreset: "55/45",
          gap: 0,
        },
      ],
    };
    const htmlAlco = render(
      { id: 1, pairing: "Wine", extras: { beetroot: { ordered: true } }, optionalPairings: { beet_pairing: { ordered: true, mode: "alco" } } },
      {}, [beetroot], { menuTemplate: template }
    );
    expect(htmlAlco).toContain("Champagne Brut");

    const htmlNa = render(
      { id: 1, pairing: "Wine", extras: { beetroot: { ordered: true } }, optionalPairings: { beet_pairing: { ordered: true, mode: "nonalc" } } },
      {}, [beetroot], { menuTemplate: template }
    );
    expect(htmlNa).toContain("Sea Buckthorn Soda");
  });

  it("does not add an optional pairing for a normal pairing course without a pairing flag", () => {
    // Guard: relaxing the optional-pairing resolver to also accept `pairing`
    // rows must NOT change behavior for ordinary courses (no optional_pairing_flag).
    const lamb = makeCourse("LAMB", "rosemary", { position: 1, wp: { name: "Syrah", sub: "" } });
    const template = {
      version: 2,
      rows: [
        { id: "hdr", left: { type: "title" }, right: { type: "logo" }, widthPreset: "55/45", gap: 0 },
        { id: "c1", left: { type: "course", courseKey: lamb.course_key }, right: { type: "drinks", drinkSource: "pairing" }, widthPreset: "55/45", gap: 0 },
      ],
    };
    const html = render({ id: 1, pairing: "Wine" }, {}, [lamb], { menuTemplate: template });
    // Normal pairing package still resolves the regular wp drink.
    expect(html).toContain("Syrah");
  });
});

// ── SI language ───────────────────────────────────────────────────────────────

describe("generateMenuHTML — SI language", () => {
  const courseWithSI = makeCourse("LAMB", "rosemary", {
    menu_si: { name: "JAGNJE", sub: "rožmarin" },
  });

  it("shows EN dish name by default", () => {
    const html = render({}, {}, [courseWithSI]);
    expect(html).toContain("LAMB");
    expect(html).not.toContain("JAGNJE");
  });

  it("shows SI dish name when lang=si", () => {
    const html = render({}, {}, [courseWithSI], { lang: "si" });
    expect(html).toContain("JAGNJE");
  });

  it("prints the pairing's own name as the heading when lang=si", () => {
    const wineEntry = { name: "Klinec", sub: "" };
    const siCourses = [makeCourse("LAMB", "", { wp: wineEntry })];
    const html = render({ pairing: "Wine" }, {}, siCourses, { lang: "si", menuTemplate: makePairingTemplate(siCourses) });
    expect(html).toContain("THROUGH THE REGION");
  });

  it("shows Slovenian date format when lang=si", () => {
    const html = render({}, {}, [], { lang: "si" });
    // Slovenian months
    const siMonths = ["Januar","Februar","Marec","April","Maj","Junij","Julij","Avgust","September","Oktober","November","December"];
    const anySlMonth = siMonths.some(m => html.includes(m));
    expect(anySlMonth).toBe(true);
  });
});

// ── Seat output overrides ─────────────────────────────────────────────────────

describe("generateMenuHTML — seatOutputOverrides", () => {
  it("applies per-seat course name override", () => {
    const courses = [makeCourse("LAMB", "rosemary")];
    const html = render({}, {}, courses, {
      seatOutputOverrides: { lamb: { name: "VENISON" } },
    });
    expect(html).toContain("VENISON");
    expect(html).not.toContain(">LAMB<");
  });

  it("applies per-seat sub override while keeping original name", () => {
    const courses = [makeCourse("LAMB", "rosemary")];
    const html = render({}, {}, courses, {
      seatOutputOverrides: { lamb: { sub: "truffle jus" } },
    });
    expect(html).toContain("LAMB");
    expect(html).toContain("truffle jus");
    expect(html).not.toContain("rosemary");
  });
});

// ── Wine formatting ───────────────────────────────────────────────────────────

describe("generateMenuHTML — wine country name expansion", () => {
  it("expands country code to full name in pairing right column", () => {
    const bottle = { producer: "Movia", name: "Lunar", vintage: "2019", country: "SI", region: "Brda" };
    const courses = [makeCourse("TROUT", "", { position: 1 })];
    const html = generateMenuHTML({
      seat: makeSeat({ pairing: "—", glasses: [bottle] }),
      table: makeTable(),
      menuCourses: courses,
    });
    // By-glass wines appear in right column after Danube Salmon index
    // With only 1 course the by-glass queue won't fire, but bottle will appear
    // in wine-only row from the bottle queue
    expect(html).toContain("Slovenia");
  });

  it("formats vintage as two-digit shorthand ('19 for 2019)", () => {
    const bottle = { producer: "Movia", name: "Lunar", vintage: "2019", country: "SI" };
    const html = generateMenuHTML({
      seat: makeSeat({ glasses: [bottle] }),
      table: makeTable(),
      menuCourses: [],
    });
    expect(html).toContain("'19");
  });
});

// ── layoutStyles ───────────────────────────────────────────────────────────────

describe("generateMenuHTML — layoutStyles", () => {
  it("uses default rowSpacing when layoutStyles is empty", () => {
    const html = render({}, {}, [], { layoutStyles: {} });
    expect(html).toContain("margin-bottom:3.15pt");
  });

  it("applies custom rowSpacing to .menu-row style", () => {
    const html = render({}, {}, [], { layoutStyles: { rowSpacing: 5 } });
    expect(html).toContain("margin-bottom:5pt");
    expect(html).not.toContain("margin-bottom:3.15pt");
  });

  it("applies custom padLeft as --pad-l CSS variable", () => {
    const html = render({}, {}, [], { layoutStyles: { padLeft: 20 } });
    expect(html).toContain("--pad-l:20mm");
  });

  it("uses default padLeft when not in layoutStyles", () => {
    const html = render({}, {}, [], { layoutStyles: {} });
    expect(html).toContain("--pad-l:12mm");
  });

  it("applies custom fontSize to html,body font-size rule", () => {
    const html = render({}, {}, [], { layoutStyles: { fontSize: 8 } });
    expect(html).toContain("font-size:8pt");
  });

  it("applies custom logoSize to #logo img width", () => {
    const html = render({}, {}, [], { layoutStyles: { logoSize: 25 } });
    expect(html).toContain("width:25mm");
  });

  it("applies custom wineRowSpacing to .menu-row.wine-only", () => {
    const html = render({}, {}, [], { layoutStyles: { wineRowSpacing: 7 } });
    expect(html).toContain("margin-bottom:7pt");
  });

  it("applies custom thankYouSpacing to .menu-thankyou margin-top", () => {
    const html = render({}, {}, [], { layoutStyles: { thankYouSpacing: 12 } });
    expect(html).toContain("margin-top:12pt");
  });

  it("applies custom headerSpacing to #header margin-bottom", () => {
    const html = render({}, {}, [], { layoutStyles: { headerSpacing: 15 } });
    expect(html).toContain("margin-bottom:15mm");
  });

  it("renders logo img when _logo is provided", () => {
    const html = render({}, {}, [], { _logo: "data:image/svg+xml;base64,abc123" });
    expect(html).toContain('<div id="logo">');
    expect(html).toContain('<img src="data:image/svg+xml;base64,abc123" alt="Logo">');
  });

  it("omits logo div entirely when _logo is empty", () => {
    const html = render({}, {}, [], { _logo: "" });
    expect(html).not.toContain('<div id="logo">');
  });

  it("logo img uses generic alt text, not a hardcoded restaurant name", () => {
    const html = render({}, {}, [], { _logo: "data:image/png;base64,xyz" });
    expect(html).toContain('alt="Logo"');
    expect(html).not.toContain('alt="Milka"');
  });

  it("applies custom padTop and padBottom as CSS variables", () => {
    const html = render({}, {}, [], { layoutStyles: { padTop: 10, padBottom: 6 } });
    expect(html).toContain("--pad-t:10mm");
    expect(html).toContain("--pad-b:6mm");
  });
});

describe("a drinks block sourced from the digestivo", () => {
  // The digestivo reaches the kitchen ticket by itself. Printing it on the
  // GUEST menu is a separate decision, made where every other drink placement
  // is made: a drinks block in the template, put where the menu serves it.
  const course = makeCourse("BUHTELJ", "", { position: 1, course_key: "buhtelj" });
  const template = (source) => ({
    version: 2,
    rows: [
      { id: "c1", left: { type: "course", courseKey: "buhtelj" }, right: null, widthPreset: "55/45", gap: 0 },
      { id: "d1", left: null, right: { type: "drinks", drinkSource: source }, widthPreset: "55/45", gap: 0 },
    ],
  });
  const seat = { digestivos: [{ name: "Espresso", notes: "Banibeans" }, { name: "Grappa Williams" }] };

  it("prints the guest's digestivo where the block sits", () => {
    const html = render(seat, {}, [course], { menuTemplate: template("digestivo") });
    expect(html).toContain("Espresso");
  });

  it("names the subcategory and describes it with its category", () => {
    // What the guest chose, in the words they chose it in. The catalogue name
    // is the kitchen's business — the pass pours "Nestor Lasso Ají Decaf".
    const picked = { digestivos: [{
      id: 32, name: "Nestor Lasso Ají Decaf (Decaf)", notes: "Filter, BANI BEANS",
      baseName: "Nestor Lasso Ají Decaf", linkedName: "Nestor Lasso Ají Decaf",
      variant: "Decaf", digestivoCategory: "Coffee", digestivoId: 7,
    }] };
    const html = render(picked, {}, [course], { menuTemplate: template("digestivo") });
    expect(html).toContain("Decaf");
    expect(html).toContain("Coffee");
    expect(html).not.toContain("Nestor Lasso");
    expect(html).not.toContain("BANI BEANS");
  });

  it("keeps the ordinary description for a drink reached through the search", () => {
    // It belongs to no button, so there is no category to describe it with.
    const searched = { digestivos: [{ id: 5, name: "Grappa Williams", notes: "Capovilla" }] };
    const html = render(searched, {}, [course], { menuTemplate: template("digestivo") });
    expect(html).toContain("Grappa Williams");
    expect(html).toContain("Capovilla");
  });

  it("prints nothing when the guest ordered none — no empty row", () => {
    const html = render({ digestivos: [] }, {}, [course], { menuTemplate: template("digestivo") });
    expect(html).not.toContain("Espresso");
  });

  it("takes one per block, in the order they were ordered", () => {
    // Two blocks, two digestivos: the second block prints the second drink
    // rather than repeating the first.
    const two = {
      version: 2,
      rows: [
        { id: "d1", left: null, right: { type: "drinks", drinkSource: "digestivo" }, widthPreset: "55/45", gap: 0 },
        { id: "d2", left: null, right: { type: "drinks", drinkSource: "digestivo" }, widthPreset: "55/45", gap: 0 },
      ],
    };
    const html = render(seat, {}, [course], { menuTemplate: two });
    expect(html).toContain("Espresso");
    expect(html).toContain("Grappa Williams");
  });

  it("prints beside a course when the block shares that course's row", () => {
    // Where it naturally goes: next to the course the digestivo is served
    // with. Sharing a row used to resolve nothing and fall through to the
    // pairing columns, so the block printed the guest's wine or a blank.
    const shared = {
      version: 2,
      rows: [
        {
          id: "c1",
          left: { type: "course", courseKey: "buhtelj" },
          right: { type: "drinks", drinkSource: "digestivo" },
          widthPreset: "55/45", gap: 0,
        },
      ],
    };
    const html = render(seat, {}, [course], { menuTemplate: shared });
    expect(html).toContain("BUHTELJ");
    expect(html).toContain("Espresso");
  });

  it("does not let the pairing columns overwrite it on a shared row", () => {
    // A paired guest on a course row: the pairing branch must not claim the
    // right column the digestivo block asked for.
    const shared = {
      version: 2,
      rows: [
        {
          id: "c1",
          left: { type: "course", courseKey: "buhtelj" },
          right: { type: "drinks", drinkSource: "digestivo" },
          widthPreset: "55/45", gap: 0,
        },
      ],
    };
    const paired = makeCourse("BUHTELJ", "", { position: 1, course_key: "buhtelj", wp: { name: "Riesling", sub: "Mosel" } });
    const html = render({ ...seat, pairing: "Wine" }, {}, [paired], { menuTemplate: shared });
    expect(html).toContain("Espresso");
    expect(html).not.toContain("Riesling");
  });

  it("never spends the aperitif queue on it, or the other way round", () => {
    const both = {
      version: 2,
      rows: [
        { id: "a1", left: null, right: { type: "drinks", drinkSource: "aperitif" }, widthPreset: "55/45", gap: 0 },
        { id: "d1", left: null, right: { type: "drinks", drinkSource: "digestivo" }, widthPreset: "55/45", gap: 0 },
      ],
    };
    const html = render(
      { aperitifs: [{ name: "Spritz" }], digestivos: [{ name: "Espresso" }] },
      {}, [course], { menuTemplate: both },
    );
    expect(html).toContain("Spritz");
    expect(html).toContain("Espresso");
  });
});

describe("pairing headings on the printed menu", () => {
  const template = { version: 2, rows: [makeRow(null, makeBlock("pairing_label"))] };
  const saved = { version: 2, rows: [makeRow(null, { ...makeBlock("pairing_label"), text: "PREMIUM WINE PAIRING" })] };
  const print = (pairing, lang, menuTemplate = template) =>
    generateMenuHTML({ seat: { id: 1, pairing }, table: { restrictions: [] }, lang, menuTemplate });

  it.each([
    ["Wine", "THROUGH THE REGION"],
    ["Premium", "CELLAR DIVE"],
    ["Non-Alc", "CLEAR HEAD"],
    ["Our Story", "OUR STORY"],
  ])("prints the %s seat as %s in both languages", (pairing, heading) => {
    expect(print(pairing, "en")).toContain(heading);
    expect(print(pairing, "si")).toContain(heading);
  });

  it("renames a heading a saved template still carries as text", () => {
    const html = print("Premium", "en", saved);
    expect(html).toContain("CELLAR DIVE");
    expect(html).not.toContain("PREMIUM WINE PAIRING");
  });
});
