import { useState } from "react";
import { tokens } from "../../styles/tokens.js";
import { useIsMobile, BP } from "../../hooks/useIsMobile.js";
import { FONT } from "./adminStyles.js";
import MenuLayoutPanel from "./MenuLayoutPanel.jsx";
import CourseEditorPanel from "./CourseEditorPanel.jsx";
import RestrictionsPanel from "./RestrictionsPanel.jsx";
import QuickNotesPanel from "./QuickNotesPanel.jsx";
import DrinksPanel from "./DrinksPanel.jsx";
import InventoryPanel from "./InventoryPanel.jsx";
import SystemPanel from "./SystemPanel.jsx";
import ArchivePanel from "./ArchivePanel.jsx";
import QuickAccessPanel from "./QuickAccessPanel.jsx";
import FloorPanel from "./FloorPanel.jsx";
import RestaurantConfigPanel from "./RestaurantConfigPanel.jsx";
import MembersPanel from "./MembersPanel.jsx";
import AuditLogPanel from "./AuditLogPanel.jsx";
import DataPrivacyPanel from "./DataPrivacyPanel.jsx";
import SetupChecklistPanel from "./SetupChecklistPanel.jsx";
import { useModalEscape } from "../../hooks/useModalEscape.js";
import { PRODUCT_NAME as APP_NAME } from "../../config/product.js";

const SECTIONS = [
  { id: "setup",       label: "Setup Checklist",         icon: "✓" },
  { id: "restaurant",  label: "Restaurant Setup",       icon: "R" },
  { id: "staff",       label: "Staff & Roles",          icon: "S" },
  { id: "audit",       label: "Audit Trail",             icon: "A" },
  { id: "privacy",     label: "Data & Privacy",          icon: "P" },
  { id: "menu",        label: "Menu Layout",           icon: "▨" },
  { id: "dishes",      label: "Dishes & Restrictions",  icon: "◈" },
  { id: "drinks",      label: "Drinks & Pairings",      icon: "◎" },
  { id: "quickaccess", label: "Quick Access",            icon: "◇" },
  { id: "floor",       label: "Floor & Terrace",         icon: "▦" },
  { id: "inventory",   label: "Inventory / Sync",        icon: "↻" },
  { id: "system",      label: "System",                  icon: "◆" },
  { id: "archive",     label: "Archive",                 icon: "◫" },
];

// ── AdminLayout — modular admin control panel ──
// Pure control panel. No service UI, no reservations, no seating.
export default function AdminLayout({
  appName = APP_NAME,
  // Menu data
  menuCourses,
  onUpdateMenuCourses,
  onSaveMenuCourses,
  // Template v2
  menuTemplate,
  onUpdateTemplate,
  onSaveTemplate,
  templateSaving,
  templateSaved,
  ticketTemplate,
  onUpdateTicketTemplate,
  shortTicketTemplate = null,
  onUpdateShortTicketTemplate = null,
  menuRules,
  onUpdateMenuRules,
  onSaveMenuRules,
  menuRulesSaving,
  menuRulesSaved,
  // Dish data
  dishes,
  // Drinks data
  wines,
  cocktails,
  spirits,
  beers,
  teas = [],
  coffees = [],
  onUpdateWines,
  onSaveBeverages,
  // Sync
  onSyncWines,
  // System
  syncStatus,
  powerSync = null,
  sqlitePrimary = false,
  lastSyncError = null,
  supabaseUrl,
  hasSupabase,
  logoDataUri,
  onSaveLogo,
  layoutStyles = {},
  onUpdateLayoutStyles,
  onSaveLayoutStyles,
  layoutProfiles,
  activeLayoutProfileId,
  onSelectLayoutProfile,
  onCreateLayoutProfile,
  onDeleteLayoutProfile,
  onRenameLayoutProfile,
  onSetLayoutProfileBadge,
  layoutBookings = {},
  onDuplicateLayoutProfile,
  onDuplicateAndAssignProfile,
  layoutAssignments = {},
  onSetProfileAssignment,
  shortMenuTemplate = null,
  onUpdateShortMenuTemplate = null,
  wineSyncConfig,
  onUpdateWineSyncConfig,
  onSaveWineSyncConfig,
  // Quick Access
  quickAccessItems,
  onUpdateQuickAccess,
  digestivoItems = [],
  onUpdateDigestivoAccess,
  aperitifOptions = [],
  // Floor maps + terrace flow
  floorMaps = null,
  floorReservations = [],
  layoutServiceDay = null,
  layoutServiceSession = null,
  boardTables = [],
  onUpdateFloorMaps = null,
  onApplyLayoutSwitch = null,
  // Restrictions + Quick Notes (per-dish presets)
  restrictionsList = [],
  onSaveRestrictions,
  courseQuickNotes = {},
  onSaveCourseQuickNotes,
  onStartTestService,
  onRestoreBoard,
  onReadEventLog,
  onCheckLogParity,
  onRestoreToMoment,
  restaurantConfig = null,
  onSaveRestaurantConfig = null,
  // Device-health context: whether a service is running on this device, and
  // who/where this device is — the identifying line support reads back.
  serviceActive = true,
  role = "",
  workspaceSlug = "",
  accessToken = null,
  workspaceId = null,
  currentUserId = null,
  onPrivacyErasureComplete = null,
  // Navigation
  onExit,
}) {
  // Admin opens on the checklist, not on a form. For a restaurant still being
  // set up it is the map; for one already trading it is a one-line health
  // statement ("Ready to run a service.") and a click to anywhere else.
  const [activeSection, setActiveSection] = useState("setup");
  const [dishesCoursesOpen, setDishesCoursesOpen] = useState(true);
  const [dishesRestrictionsOpen, setDishesRestrictionsOpen] = useState(false);
  const [dishesQuickNotesOpen, setDishesQuickNotesOpen] = useState(false);
  // Pin sidebar open by default on coarse-pointer devices (touchscreens) so
  // staff don't have to rely on a hover that touch input can't deliver.
  const [navPinned, setNavPinned] = useState(() => {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia("(hover: none), (pointer: coarse)").matches;
  });
  const [navHover, setNavHover] = useState(false);
  const isMobile = useIsMobile(BP.lg);

  useModalEscape(onExit);

  const navOpen = navPinned || navHover;
  const NAV_W_OPEN = 220;
  const NAV_W_CLOSED = 56;

  return (
    <div style={{
      minHeight: "100vh", background: tokens.ink.bg, fontFamily: FONT,
      display: "flex", flexDirection: "column",
    }}>
      {/* Top header bar */}
      <div style={{
        borderBottom: `1px solid ${tokens.ink[4]}`,
        padding: isMobile ? "10px 12px" : "12px 20px",
        paddingTop: `max(${isMobile ? 10 : 12}px, env(safe-area-inset-top))`,
        display: "flex", alignItems: "center", justifyContent: "space-between",
        background: tokens.neutral[0], position: "sticky", top: 0, zIndex: 50,
        gap: 8,
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: isMobile ? 10 : 16, minWidth: 0 }}>
          <span style={{ fontSize: isMobile ? 12 : 13, fontWeight: 600, letterSpacing: isMobile ? 3 : 4, color: tokens.ink[0] }}>{appName}</span>
          <span style={{ width: 1, height: 14, background: tokens.ink[4] }} />
          <span style={{ fontSize: 10, letterSpacing: isMobile ? 2 : 3, color: tokens.ink[2], textTransform: "uppercase", fontWeight: 700 }}>ADMIN</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: isMobile ? 6 : 8, flexShrink: 0 }}>
          <span style={{
            fontFamily: FONT, fontSize: isMobile ? 10 : 9, letterSpacing: isMobile ? 1.5 : 2,
            padding: isMobile ? "12px 12px" : "6px 10px",
            border: `1px solid ${syncStatus === "live" ? tokens.green.border : tokens.ink[4]}`,
            borderRadius: 0,
            background: syncStatus === "live" ? tokens.green.bg : tokens.neutral[0],
            color: syncStatus === "live" ? tokens.green.text : tokens.ink[3],
            fontWeight: 600, whiteSpace: "nowrap",
            minHeight: isMobile ? 44 : undefined,
            display: "inline-flex", alignItems: "center",
          }}>{syncStatus === "live" ? "SYNC" : syncStatus === "local-only" ? "LOCAL" : syncStatus === "connecting" ? "LINK" : "ERROR"}</span>
          <button onClick={onExit} style={{
            fontFamily: FONT, fontSize: isMobile ? 10 : 9, letterSpacing: isMobile ? 1.5 : 2,
            padding: isMobile ? "12px 14px" : "6px 10px",
            border: `1px solid ${tokens.ink[4]}`, borderRadius: 0, cursor: "pointer",
            background: tokens.neutral[0], color: tokens.ink[0], flexShrink: 0,
            minHeight: isMobile ? 44 : undefined,
            touchAction: "manipulation",
          }}>EXIT</button>
        </div>
      </div>

      {/* Mobile: horizontal section tabs (replaces sidebar) */}
      {isMobile && (
        <div style={{
          display: "flex", overflowX: "auto", WebkitOverflowScrolling: "touch",
          borderBottom: `1px solid ${tokens.ink[4]}`,
          background: tokens.neutral[0],
          position: "sticky", top: "calc(env(safe-area-inset-top) + 52px)", zIndex: 49,
        }}>
          {SECTIONS.map(s => {
            const active = activeSection === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setActiveSection(s.id)}
                aria-pressed={active}
                style={{
                  display: "flex", alignItems: "center", gap: 8,
                  flexShrink: 0, padding: "14px 16px",
                  border: "none",
                  borderBottom: `2px solid ${active ? tokens.charcoal.default : "transparent"}`,
                  background: active ? tokens.neutral[0] : "transparent",
                  cursor: "pointer",
                  fontFamily: FONT, fontSize: 10, letterSpacing: 1.2,
                  color: active ? tokens.ink[0] : tokens.ink[3],
                  fontWeight: active ? 600 : 400,
                  textTransform: "uppercase", whiteSpace: "nowrap",
                  minHeight: 44,
                  touchAction: "manipulation",
                }}
              >
                <span style={{ fontSize: 13, color: active ? tokens.charcoal.default : tokens.ink[3] }}>{s.icon}</span>
                {s.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Main content: sidebar + panel (sidebar hidden on mobile) */}
      <div style={{ display: "flex", flex: 1 }}>
        {/* Sidebar — desktop only */}
        {!isMobile && <nav
          onMouseEnter={() => setNavHover(true)}
          onMouseLeave={() => setNavHover(false)}
          onFocus={() => setNavHover(true)}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setNavHover(false);
          }}
          style={{
          width: navOpen ? NAV_W_OPEN : NAV_W_CLOSED, flexShrink: 0, borderRight: `1px solid ${tokens.ink[4]}`,
          padding: "20px 0", background: tokens.neutral[0],
          position: "sticky", top: 52, height: "calc(100vh - 52px)",
          overflowY: "auto",
          transition: "width 0.16s ease",
          overflowX: "hidden",
        }}
        >
          <div style={{ padding: navOpen ? "0 12px 10px" : "0 8px 10px" }}>
            <button
              onClick={() => setNavPinned(v => !v)}
              title={navPinned ? "Unpin sidebar" : "Pin sidebar open"}
              aria-label={navPinned ? "Unpin sidebar" : "Pin sidebar open"}
              aria-pressed={navPinned}
              style={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: navOpen ? "space-between" : "center",
                gap: 8,
                padding: navOpen ? "8px 10px" : "8px 0",
                border: `1px solid ${tokens.ink[4]}`,
                borderRadius: 0,
                background: tokens.neutral[0],
                cursor: "pointer",
                color: navPinned ? tokens.ink[2] : tokens.ink[3],
                fontFamily: FONT,
                fontSize: 9,
                letterSpacing: 1.5,
                textTransform: "uppercase",
              }}
            >
              <span aria-hidden="true" style={{ fontSize: 14, width: 20, textAlign: "center" }}>{navPinned ? "📌" : "☰"}</span>
              {navOpen && <span style={{ flex: 1, textAlign: "left" }}>{navPinned ? "Pinned" : "Tap to pin"}</span>}
              {navOpen && <span style={{ color: tokens.ink[4] }}>{navPinned ? "ON" : "OFF"}</span>}
            </button>
          </div>
          {SECTIONS.map(s => (
            <button
              key={s.id}
              type="button"
              title={s.label}
              aria-label={s.label}
              aria-pressed={activeSection === s.id}
              onClick={() => setActiveSection(s.id)}
              style={{
                display: "flex", alignItems: "center", gap: 10,
                width: "100%", padding: navOpen ? "14px 20px" : "14px 0", border: "none",
                background: activeSection === s.id ? tokens.neutral[0] : "transparent",
                borderLeft: activeSection === s.id ? `3px solid ${tokens.charcoal.default}` : "3px solid transparent",
                cursor: "pointer", transition: "all 0.1s",
                fontFamily: FONT, fontSize: 10, letterSpacing: 1,
                color: activeSection === s.id ? tokens.ink[0] : tokens.ink[3],
                fontWeight: activeSection === s.id ? 600 : 400,
                textAlign: "left",
                justifyContent: navOpen ? "flex-start" : "center",
                minHeight: 44,
                touchAction: "manipulation",
              }}
            >
              <span style={{ fontSize: 14, color: activeSection === s.id ? tokens.charcoal.default : tokens.ink[4], width: 20, textAlign: "center" }}>{s.icon}</span>
              {navOpen && s.label}
            </button>
          ))}
        </nav>}

        {/* Panel content */}
        <main style={{
          flex: 1,
          padding: isMobile ? "16px 12px" : "24px 24px",
          paddingBottom: isMobile ? "calc(40px + env(safe-area-inset-bottom))" : 24,
          maxWidth: activeSection === "menu" ? "none" : 900,
          overflowY: "auto",
          overflowX: "hidden",
        }}>
          {activeSection === "setup" && (
            <SetupChecklistPanel
              restaurantConfig={restaurantConfig}
              floorMaps={floorMaps}
              menuCourses={menuCourses}
              restrictionsList={restrictionsList}
              accessToken={accessToken}
              workspaceId={workspaceId}
              onNavigate={setActiveSection}
            />
          )}

          {activeSection === "restaurant" && restaurantConfig && (
            <RestaurantConfigPanel
              config={restaurantConfig}
              onSave={onSaveRestaurantConfig}
            />
          )}

          {activeSection === "staff" && (
            <MembersPanel
              accessToken={accessToken}
              workspaceId={workspaceId}
              currentUserId={currentUserId}
            />
          )}

          {activeSection === "audit" && <AuditLogPanel />}

          {activeSection === "privacy" && (
            <DataPrivacyPanel
              accessToken={accessToken}
              workspaceId={workspaceId}
              appName={appName}
              onErasureComplete={onPrivacyErasureComplete}
            />
          )}

          {activeSection === "menu" && (
            <div>
              <div style={{ fontFamily: FONT, fontSize: 8, letterSpacing: 2, color: tokens.ink[3], textTransform: "uppercase", marginBottom: 20 }}>
                [MENU LAYOUT]
              </div>
              <MenuLayoutPanel
                menuCourses={menuCourses}
                menuTemplate={menuTemplate}
                onUpdateLayoutStyles={onUpdateLayoutStyles}
                onSaveLayoutStyles={onSaveLayoutStyles}
                onUpdateTemplate={onUpdateTemplate}
                onSaveTemplate={onSaveTemplate}
                ticketTemplate={ticketTemplate}
                onUpdateTicketTemplate={onUpdateTicketTemplate}
                shortTicketTemplate={shortTicketTemplate}
                onUpdateShortTicketTemplate={onUpdateShortTicketTemplate}
                templateSaving={templateSaving}
                templateSaved={templateSaved}
                menuRules={menuRules}
                onUpdateMenuRules={onUpdateMenuRules}
                onSaveMenuRules={onSaveMenuRules}
                menuRulesSaving={menuRulesSaving}
                menuRulesSaved={menuRulesSaved}
                logoDataUri={logoDataUri}
                layoutStyles={layoutStyles}
                wines={wines}
                cocktails={cocktails}
                spirits={spirits}
                beers={beers}
                aperitifOptions={aperitifOptions}
                layoutProfiles={layoutProfiles}
                activeLayoutProfileId={activeLayoutProfileId}
                onSelectLayoutProfile={onSelectLayoutProfile}
                onCreateLayoutProfile={onCreateLayoutProfile}
                onRenameLayoutProfile={onRenameLayoutProfile}
                onSetLayoutProfileBadge={onSetLayoutProfileBadge}
                layoutBookings={layoutBookings}
                onDuplicateLayoutProfile={onDuplicateLayoutProfile}
                onDuplicateAndAssignProfile={onDuplicateAndAssignProfile}
                onDeleteLayoutProfile={onDeleteLayoutProfile}
                layoutAssignments={layoutAssignments}
                onSetProfileAssignment={onSetProfileAssignment}
                shortMenuTemplate={shortMenuTemplate}
                onUpdateShortMenuTemplate={onUpdateShortMenuTemplate}
              />
            </div>
          )}

          {activeSection === "dishes" && (
            <div>
              {/* Combined view: Courses + Dishes/Restrictions */}
              <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
                <div style={{ border: `1px solid ${tokens.ink[4]}`, borderRadius: 0, overflow: "hidden", background: tokens.neutral[0] }}>
                  <button
                    onClick={() => setDishesCoursesOpen(v => !v)}
                    style={{
                      width: "100%",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "10px 14px",
                      border: "none",
                      background: tokens.ink.bg,
                      cursor: "pointer",
                      fontFamily: FONT,
                    }}
                    title={dishesCoursesOpen ? "Collapse" : "Expand"}
                  >
                    <span style={{ fontSize: 9, letterSpacing: 2, color: tokens.charcoal.default, textTransform: "uppercase", fontWeight: 700 }}>
                      ◈ Courses
                    </span>
                    <span style={{ fontSize: 12, color: tokens.ink[3] }}>{dishesCoursesOpen ? "▾" : "▸"}</span>
                  </button>
                  {dishesCoursesOpen && (
                    <div style={{ padding: "14px 14px 16px" }}>
                      <CourseEditorPanel
                        menuCourses={menuCourses}
                        onUpdateCourses={onUpdateMenuCourses}
                        onSaveCourses={onSaveMenuCourses}
                      />
                    </div>
                  )}
                </div>

                <div style={{ border: `1px solid ${tokens.ink[4]}`, borderRadius: 0, overflow: "hidden", background: tokens.neutral[0] }}>
                  <button
                    onClick={() => setDishesRestrictionsOpen(v => !v)}
                    style={{
                      width: "100%",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "10px 14px",
                      border: "none",
                      background: tokens.ink.bg,
                      cursor: "pointer",
                      fontFamily: FONT,
                    }}
                    title={dishesRestrictionsOpen ? "Collapse" : "Expand"}
                  >
                    <span style={{ fontSize: 9, letterSpacing: 2, color: tokens.charcoal.default, textTransform: "uppercase", fontWeight: 700 }}>
                      ◈ Restrictions
                    </span>
                    <span style={{ fontSize: 12, color: tokens.ink[3] }}>{dishesRestrictionsOpen ? "▾" : "▸"}</span>
                  </button>
                  {dishesRestrictionsOpen && (
                    <div style={{ padding: "14px 14px 16px" }}>
                      <RestrictionsPanel
                        restrictions={restrictionsList}
                        onSave={onSaveRestrictions}
                      />
                    </div>
                  )}
                </div>

                <div style={{ border: `1px solid ${tokens.ink[4]}`, borderRadius: 0, overflow: "hidden", background: tokens.neutral[0] }}>
                  <button
                    onClick={() => setDishesQuickNotesOpen(v => !v)}
                    style={{
                      width: "100%",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "10px 14px",
                      border: "none",
                      background: tokens.ink.bg,
                      cursor: "pointer",
                      fontFamily: FONT,
                    }}
                    title={dishesQuickNotesOpen ? "Collapse" : "Expand"}
                  >
                    <span style={{ fontSize: 9, letterSpacing: 2, color: tokens.charcoal.default, textTransform: "uppercase", fontWeight: 700 }}>
                      ◈ Quick Notes
                    </span>
                    <span style={{ fontSize: 12, color: tokens.ink[3] }}>{dishesQuickNotesOpen ? "▾" : "▸"}</span>
                  </button>
                  {dishesQuickNotesOpen && (
                    <div style={{ padding: "14px 14px 16px" }}>
                      <QuickNotesPanel
                        menuCourses={menuCourses}
                        quickNotes={courseQuickNotes}
                        onSave={onSaveCourseQuickNotes}
                      />
                    </div>
                  )}
                </div>

                <div style={{
                  fontFamily: FONT, fontSize: 10, color: tokens.ink[3],
                  border: `1px solid ${tokens.ink[4]}`, borderRadius: 0,
                  background: tokens.neutral[0], padding: "12px 14px", lineHeight: 1.5,
                }}>
                  Optional extras are now driven directly from each course's `optional_flag` in Courses.
                  There is no separate Extra Dishes editor anymore.
                </div>
              </div>
            </div>
          )}

          {activeSection === "drinks" && (
            <DrinksPanel
              dishes={dishes}
              wines={wines}
              cocktails={cocktails}
              spirits={spirits}
              beers={beers}
              teas={teas}
              coffees={coffees}
              onUpdateWines={onUpdateWines}
              onSaveBeverages={onSaveBeverages}
            />
          )}

          {activeSection === "quickaccess" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 34 }}>
              <QuickAccessPanel
                quickAccessItems={quickAccessItems}
                onUpdateQuickAccess={onUpdateQuickAccess}
                wines={wines}
                cocktails={cocktails}
                spirits={spirits}
                beers={beers}
                teas={teas}
                coffees={coffees}
              />
              {/* The second list on the same tab, because it is the same
                  gesture at a later moment: these buttons appear on the seat
                  under [DIGESTIVO], and a pick lands on the kitchen ticket
                  above the course flagged "Digestivo served before this
                  course" in Menu Layout. No Send and no popup — it is a
                  service line the pass reads where it is poured. */}
              <div style={{ borderTop: `1px solid ${tokens.ink[4]}`, paddingTop: 26 }}>
                <QuickAccessPanel
                  quickAccessItems={digestivoItems}
                  onUpdateQuickAccess={onUpdateDigestivoAccess}
                  wines={wines}
                  cocktails={cocktails}
                  spirits={spirits}
                  beers={beers}
                  teas={teas}
                  coffees={coffees}
                  heading="DIGESTIVO — buttons shown on the seat, printed on the kitchen ticket above the flagged course"
                  addPlaceholder="e.g. Espresso"
                  emptyLabel="No digestivo items configured"
                  showMenuOnly={false}
                  showVariants
                />
                <div style={{
                  fontFamily: FONT, fontSize: 10, color: tokens.ink[3], lineHeight: 1.5,
                  border: `1px solid ${tokens.ink[4]}`, background: tokens.neutral[0],
                  padding: "12px 14px", marginTop: 16,
                }}>
                  Set WHERE the digestivo lands on the ticket in <strong style={{ color: tokens.ink[2] }}>Menu Layout → Courses</strong>:
                  open the course it is served before and tick “Digestivo served before this course”.
                  Without an anchored course the buttons still record the order, but the ticket has nowhere to print it.
                  <br />
                  Give a button subcategories and it scrolls through them on the seat, the way the pairing
                  button scrolls its types — “Coffee” → espresso → cappuccino → off. The kitchen ticket
                  prints the chosen one.
                </div>
              </div>
            </div>
          )}

          {activeSection === "floor" && floorMaps && (
            <FloorPanel
              floorMaps={floorMaps}
              tableIds={(restaurantConfig?.tables || []).map((table) => Number(table.id))}
              reservations={floorReservations}
              serviceDay={layoutServiceDay}
              serviceSession={layoutServiceSession}
              boardTables={boardTables}
              onUpdateFloorMaps={onUpdateFloorMaps}
              onApplyLayoutSwitch={onApplyLayoutSwitch}
              isMobile={isMobile}
            />
          )}

          {activeSection === "inventory" && (
            <InventoryPanel
              onSyncWines={onSyncWines}
              wines={wines}
            />
          )}

          {activeSection === "system" && (
            <SystemPanel
              syncStatus={syncStatus}
              powerSync={powerSync}
              sqlitePrimary={sqlitePrimary}
              lastSyncError={lastSyncError}
              supabaseUrl={supabaseUrl}
              hasSupabase={hasSupabase}
              onSyncWines={onSyncWines}
              logoDataUri={logoDataUri}
              onSaveLogo={onSaveLogo}
              layoutStyles={layoutStyles}
              onUpdateLayoutStyles={onUpdateLayoutStyles}
              onSaveLayoutStyles={onSaveLayoutStyles}
              layoutProfiles={layoutProfiles}
              activeLayoutProfileId={activeLayoutProfileId}
              onSelectLayoutProfile={onSelectLayoutProfile}
              onCreateLayoutProfile={onCreateLayoutProfile}
              onDeleteLayoutProfile={onDeleteLayoutProfile}
              wineSyncConfig={wineSyncConfig}
              onUpdateWineSyncConfig={onUpdateWineSyncConfig}
              onSaveWineSyncConfig={onSaveWineSyncConfig}
              onStartTestService={onStartTestService}
              onRestoreBoard={onRestoreBoard}
              onReadEventLog={onReadEventLog}
              onCheckLogParity={onCheckLogParity}
              onRestoreToMoment={onRestoreToMoment}
              serviceActive={serviceActive}
              role={role}
              workspaceSlug={workspaceSlug}
            />
          )}

          {activeSection === "archive" && (
            <ArchivePanel optionalExtras={dishes} />
          )}
        </main>
      </div>
    </div>
  );
}
