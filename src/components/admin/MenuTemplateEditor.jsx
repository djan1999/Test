import { useLiveSetting } from "../../hooks/useLiveQuery.js";
/**
 * MenuTemplateEditor — three-panel template editor for menu layout v2.
 *
 * Layout:
 *   Left  (280px) : Row list editor — drag to reorder, add/delete/duplicate rows,
 *                   per-row width preset and gap settings
 *   Center (flex) : Live A5 preview iframe — renders the exact same HTML/CSS as
 *                   the final print output via generateMenuHTML()
 *   Right  (240px): Block inspector — type-specific field controls including a
 *                   real course selector dropdown
 *
 * Template shape (saved to service_settings id: "menu_layout_v2"):
 *   { version: 2, rows: RowDef[] }
 *   RowDef: { id, left, right, widthPreset, gap }
 */

import { useState, useCallback, useEffect, useRef } from "react";
import {
  DndContext, DragOverlay, PointerSensor, KeyboardSensor,
  useSensor, useSensors, closestCenter,
} from "@dnd-kit/core";
import {
  SortableContext, sortableKeyboardCoordinates,
  arrayMove, useSortable, verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { FONT, baseInp } from "./adminStyles.js";
import { tokens } from "../../styles/tokens.js";
import {
  BLOCK_META, BLOCK_GROUPS, makeRowId, makeBlock, makeRow,
  buildDefaultLongMenuTemplate, buildDefaultShortMenuTemplate,
} from "../../utils/menuTemplateSchema.js";
import { KT_BLOCK_META, KT_BLOCK_GROUPS, makeKtBlock, makeKtRow, buildDefaultTicketTemplate } from "../../utils/kitchenTicketSchema.js";
import { generateMenuHTML, DEFAULT_MENU_RULES, normalizeMenuRules } from "../../utils/menuGenerator.js";
import { generateKitchenTicketHTML } from "../../utils/kitchenTicketGenerator.js";
import { readMenuTitle, writeMenuTitle, readThankYouNote, writeThankYouNote, readTeamNames, writeTeamNames } from "../../utils/storage.js";
import { supabase } from "../../lib/supabaseClient.js";
import { saveStateKey } from "../../lib/stateStore.js";
import { LayoutStylesPanel } from "./MenuTemplatePanels.jsx";
import { PreviewDataPanel } from "./MenuTemplatePreviewParts.jsx";
import ConfirmDialog from "../ui/ConfirmDialog.jsx";
import { pairingName } from "../../constants/pairings.js";

// ── Constants ─────────────────────────────────────────────────────────────────

const GOLD = tokens.charcoal.default;
const SELECTED_RING = tokens.charcoal.default;
const CELL_EMPTY_BG = tokens.ink[5];
const CELL_EMPTY_BORDER = tokens.ink[4];

// ── Preview data constants ─────────────────────────────────────────────────────

/** Create a fresh blank preview seat for a given 1-based position. */
const makePreviewSeat = (id) => ({
  id,
  pairing: "Wine",
  extras: {},
  aperitifs: [],
  glasses: [],
  cocktails: [],
  beers: [],
  restrictions: [],
});
// ── Helpers ───────────────────────────────────────────────────────────────────

function chipLabel(block, menuCourses) {
  if (!block) return null;
  const meta = BLOCK_META[block.type] || KT_BLOCK_META[block.type] || {};
  if (block.type === "course") {
    const c = menuCourses.find(c => c.course_key === block.courseKey);
    const name = c?.menu?.name || block.courseKey;
    if (name) return `${meta.icon || ""} ${String(name).toUpperCase()}`;
    return `${meta.icon || ""} ${meta.label || block.type} · ?`;
  }
  let detail = "";
  if (block.type === "spacer") {
    detail = `${block.height ?? 8}pt`;
  } else if (block.type === "divider" || block.type === "kt_divider") {
    detail = `${block.thickness ?? (block.type === "kt_divider" ? 1 : 0.5)}px`;
  } else if (block.type === "kt_text" && block.text) {
    detail = block.text.slice(0, 16) + (block.text.length > 16 ? "…" : "");
  } else if (block.text) {
    detail = block.text.slice(0, 16) + (block.text.length > 16 ? "…" : "");
  }
  return `${meta.icon || ""} ${meta.label || block.type}${detail ? ` · ${detail}` : ""}`;
}

// ── Block chip (in row list) ──────────────────────────────────────────────────

function BlockChip({ block, rowId, side, isSelected, onSelect, onRemove, onAdd, onMove, menuCourses }) {
  const meta = block ? (BLOCK_META[block.type] || {}) : null;

  if (!block) {
    return (
      <div
        onClick={() => onAdd(rowId, side)}
        style={{
          flex: 1, minWidth: 0, height: 36, borderRadius: 0,
          border: `1.5px dashed ${CELL_EMPTY_BORDER}`,
          background: CELL_EMPTY_BG,
          display: "flex", alignItems: "center", justifyContent: "center",
          cursor: "pointer",
        }}
        onMouseEnter={e => { e.currentTarget.style.borderColor = GOLD; }}
        onMouseLeave={e => { e.currentTarget.style.borderColor = CELL_EMPTY_BORDER; }}
      >
        <span style={{ fontFamily: FONT, fontSize: 13, color: tokens.ink[4], fontWeight: 700 }}>+</span>
      </div>
    );
  }

  const accentCol = meta?.color || tokens.ink[3];

  return (
    <div
      onClick={() => onSelect(rowId, side)}
      style={{
        flex: 1, minWidth: 0, height: 36, borderRadius: 0, cursor: "pointer",
        border: `1.5px solid ${isSelected ? SELECTED_RING : tokens.ink[4]}`,
        background: isSelected ? tokens.ink[5] : (meta?.bg || tokens.ink.bg),
        display: "flex", alignItems: "center", gap: 0,
        overflow: "hidden", position: "relative",
        transition: "border-color 0.1s",
      }}
    >
      <div style={{ width: 3, alignSelf: "stretch", background: accentCol, flexShrink: 0 }} />
      <span style={{
        fontFamily: FONT, fontSize: 10, color: isSelected ? SELECTED_RING : tokens.ink[1],
        padding: "0 7px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
        flex: 1, letterSpacing: 0.2,
      }}>
        {chipLabel(block, menuCourses)}
      </span>
      {/* Move to other cell */}
      <button
        onClick={e => { e.stopPropagation(); onMove(rowId, side); }}
        title={side === "left" ? "Move to right cell" : "Move to left cell"}
        style={{
          flexShrink: 0, border: "none", background: "transparent",
          cursor: "pointer", color: tokens.ink[4], fontSize: 10, padding: "0 4px", height: "100%",
        }}
        onMouseEnter={e => { e.currentTarget.style.color = tokens.charcoal.default; }}
        onMouseLeave={e => { e.currentTarget.style.color = tokens.ink[4]; }}
      >{side === "left" ? "→" : "←"}</button>
      <button
        onClick={e => { e.stopPropagation(); onRemove(rowId, side); }}
        style={{
          flexShrink: 0, border: "none", background: "transparent",
          cursor: "pointer", color: tokens.ink[4], fontSize: 11, padding: "0 5px", height: "100%",
        }}
        onMouseEnter={e => { e.currentTarget.style.color = tokens.red.text; }}
        onMouseLeave={e => { e.currentTarget.style.color = tokens.ink[4]; }}
      >×</button>
    </div>
  );
}

// ── Sortable row (in left panel) ──────────────────────────────────────────────

function SortableRow({
  row, selectedCell, onSelectCell, onRemoveBlock, onAddBlock, onMoveBlock, onRemoveRow,
  onDuplicateRow, onInsertAbove, onInsertBelow, onUpdateRow,
  menuCourses,
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: row.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.3 : 1,
  };

  const leftSelected  = selectedCell?.rowId === row.id && selectedCell?.side === "left";
  const rightSelected = selectedCell?.rowId === row.id && selectedCell?.side === "right";
  // Gap rows are explicit "spacing" rows: both cells empty AND gap > 0.
  // Empty content rows (both cells empty, gap = 0) should still allow adding blocks.
  const isGapRow = !row.left && !row.right && (Number(row.gap || 0) > 0);

  return (
    <div ref={setNodeRef} style={{ ...style, marginBottom: 3 }}>

      {isGapRow ? (
        /* ── Gap row — both cells empty, show gap inline ── */
        <div style={{
          display: "flex", alignItems: "center", gap: 4,
          padding: "5px 6px",
          background: tokens.ink.bg,
          border: `1.5px dashed ${tokens.ink[4]}`,
          borderRadius: 0,
        }}>
          <div
            {...attributes} {...listeners}
            style={{ width: 10, cursor: "grab", color: tokens.ink[4], fontSize: 9, userSelect: "none", textAlign: "center", flexShrink: 0 }}
            title="Drag to reorder"
          >⋮⋮</div>
          <span style={{ fontFamily: FONT, fontSize: 7.5, letterSpacing: 2, color: tokens.ink[2], textTransform: "uppercase", flexShrink: 0 }}>
            GAP
          </span>
          <input
            type="number"
            value={row.gap ?? 0}
            step={0.5}
            min={0}
            onClick={e => e.stopPropagation()}
            onChange={e => onUpdateRow({ ...row, gap: parseFloat(e.target.value) || 0 })}
            style={{
              fontFamily: FONT, fontSize: 9, padding: "2px 4px",
              border: `1px solid ${tokens.ink[4]}`, borderRadius: 0,
              width: 46, textAlign: "center", background: tokens.neutral[0],
            }}
          />
          <span style={{ fontFamily: FONT, fontSize: 8, color: tokens.ink[4], flexShrink: 0 }}>pt</span>
          <div style={{ flex: 1 }} />
          <div style={{ display: "flex", gap: 1, flexShrink: 0 }}>
            <RowActionBtn title="Insert row above" onClick={() => onInsertAbove(row.id)}>↑</RowActionBtn>
            <RowActionBtn title="Insert row below" onClick={() => onInsertBelow(row.id)}>↓</RowActionBtn>
            <RowActionBtn title="Duplicate gap row" onClick={() => onDuplicateRow(row.id)}>⎘</RowActionBtn>
            <RowActionBtn title="Delete gap row" onClick={() => onRemoveRow(row.id)} danger>⊗</RowActionBtn>
          </div>
        </div>
      ) : (
        /* ── Normal content row ── */
        <>
          <div style={{
            display: "flex", alignItems: "center", gap: 4,
            padding: "3px 6px 3px 4px",
            background: (leftSelected || rightSelected) ? tokens.ink[5] : tokens.neutral[0],
            border: `1px solid ${tokens.ink[4]}`,
            borderRadius: 0,
          }}>
            {/* Drag handle */}
            <div
              {...attributes} {...listeners}
              style={{ width: 14, cursor: "grab", color: tokens.ink[4], fontSize: 10, userSelect: "none", textAlign: "center", flexShrink: 0 }}
              title="Drag to reorder"
            >⋮⋮</div>

            {/* Left chip */}
            <BlockChip
              block={row.left} rowId={row.id} side="left"
              isSelected={leftSelected}
              onSelect={onSelectCell} onRemove={onRemoveBlock} onAdd={onAddBlock} onMove={onMoveBlock}
              menuCourses={menuCourses}
            />

            {/* Right chip */}
            <BlockChip
              block={row.right} rowId={row.id} side="right"
              isSelected={rightSelected}
              onSelect={onSelectCell} onRemove={onRemoveBlock} onAdd={onAddBlock} onMove={onMoveBlock}
              menuCourses={menuCourses}
            />

            {/* Action buttons */}
            <div style={{ display: "flex", gap: 1, flexShrink: 0 }}>
              <RowActionBtn title="Insert row above" onClick={() => onInsertAbove(row.id)}>↑</RowActionBtn>
              <RowActionBtn title="Insert row below" onClick={() => onInsertBelow(row.id)}>↓</RowActionBtn>
              <RowActionBtn title="Duplicate row" onClick={() => onDuplicateRow(row.id)}>⎘</RowActionBtn>
              <RowActionBtn
                title={row.pinToBottom ? "Unpin from bottom" : "Pin to bottom"}
                onClick={() => onUpdateRow({ ...row, pinToBottom: !row.pinToBottom })}
                active={!!row.pinToBottom}
              >⤓</RowActionBtn>
              <RowActionBtn title="Delete row" onClick={() => onRemoveRow(row.id)} danger>⊗</RowActionBtn>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function RowActionBtn({ children, onClick, title, danger = false, active = false }) {
  const [hov, setHov] = useState(false);
  return (
    <button
      onClick={onClick} title={title} aria-label={title}
      onMouseEnter={() => setHov(true)}
      onMouseLeave={() => setHov(false)}
      style={{
        width: 24, height: 36, border: "none", borderRadius: 0, cursor: "pointer",
        fontFamily: FONT, fontSize: 11, padding: 0, lineHeight: 1,
        background: active ? tokens.ink[5] : hov ? (danger ? tokens.red.bg : tokens.ink[5]) : "transparent",
        color: active ? SELECTED_RING : hov ? (danger ? tokens.red.text : SELECTED_RING) : tokens.ink[4],
        transition: "all 0.1s",
        touchAction: "manipulation",
      }}
    >{children}</button>
  );
}

// ── Drag overlay ──────────────────────────────────────────────────────────────

function getBlockLabel(block) {
  if (!block) return "—";
  return (BLOCK_META[block.type] || KT_BLOCK_META[block.type] || {}).label || block.type;
}

function OverlayRow({ row }) {
  return (
    <div style={{
      background: tokens.neutral[0], border: `1.5px solid ${SELECTED_RING}`, borderRadius: 0,
      padding: "5px 10px", opacity: 0.9,
      fontFamily: FONT, fontSize: 8.5, color: SELECTED_RING, letterSpacing: 1,
    }}>
      {getBlockLabel(row.left)}
      {" · "}
      {getBlockLabel(row.right)}
    </div>
  );
}

// ── Block picker modal ────────────────────────────────────────────────────────

function BlockPickerModal({ onPick, onClose, menuCourses, blockMeta = BLOCK_META, blockGroups = BLOCK_GROUPS }) {
  const [hov, setHov] = useState(null);
  const [filter, setFilter] = useState("");

  const filtered = filter.trim()
    ? Object.entries(blockMeta).filter(([t, m]) =>
        !m.hidden && (
          m.label.toLowerCase().includes(filter.toLowerCase()) ||
          m.desc.toLowerCase().includes(filter.toLowerCase()) ||
          t.includes(filter.toLowerCase())))
    : null;

  return (
    <div
      style={{
        position: "fixed", inset: 0, zIndex: 1000,
        background: "rgba(0,0,0,0.35)",
        display: "flex", alignItems: "center", justifyContent: "center",
      }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        style={{
          background: tokens.neutral[0], borderRadius: 0, padding: "20px 24px",
          width: 500, maxHeight: "75vh", overflowY: "auto",
          fontFamily: FONT,
        }}
        onClick={e => e.stopPropagation()}
      >
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 14 }}>
          <span style={{ fontSize: 9, letterSpacing: 3, textTransform: "uppercase", color: tokens.ink[0], fontWeight: 700 }}>
            ADD BLOCK
          </span>
          <button onClick={onClose} style={{ border: "none", background: "none", cursor: "pointer", fontSize: 16, color: tokens.ink[4] }}>×</button>
        </div>

        <input
          autoFocus
          type="text"
          placeholder="Filter blocks…"
          value={filter}
          onChange={e => setFilter(e.target.value)}
          style={{ ...baseInp, width: "100%", marginBottom: 14, fontSize: 11 }}
        />

        {(filtered ? [{ id: "search", label: "Results", desc: "" }] : blockGroups).map(group => {
          const entries = filtered
            ? filtered
            : Object.entries(blockMeta).filter(([, m]) => m.group === group.id && !m.hidden);
          if (entries.length === 0) return null;
          return (
            <div key={group.id} style={{ marginBottom: 16 }}>
              {!filtered && (
                <div style={{ fontSize: 7.5, letterSpacing: 3, color: tokens.ink[4], textTransform: "uppercase", marginBottom: 8 }}>
                  {group.label}
                  <span style={{ marginLeft: 8, fontSize: 7, color: tokens.ink[4], letterSpacing: 1 }}>{group.desc}</span>
                </div>
              )}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 5 }}>
                {entries.map(([type, meta]) => (
                  <button
                    key={type}
                    onClick={() => onPick(type)}
                    onMouseEnter={() => setHov(type)}
                    onMouseLeave={() => setHov(null)}
                    style={{
                      display: "flex", alignItems: "center", gap: 9,
                      padding: "9px 11px", border: "1.5px solid",
                      borderColor: hov === type ? meta.color : tokens.ink[4],
                      borderRadius: 0, cursor: "pointer",
                      background: hov === type ? (meta.bg || tokens.ink.bg) : tokens.ink.bg,
                      textAlign: "left", transition: "all 0.1s",
                    }}
                  >
                    <span style={{ fontSize: 13, color: meta.color, width: 18, textAlign: "center", flexShrink: 0 }}>
                      {meta.icon}
                    </span>
                    <div>
                      <div style={{ fontSize: 8.5, letterSpacing: 0.5, fontWeight: 700, color: tokens.ink[0], marginBottom: 2 }}>
                        {meta.label}
                      </div>
                      <div style={{ fontSize: 7, color: tokens.ink[3], lineHeight: 1.4 }}>
                        {meta.desc}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Block inspector (right panel) ─────────────────────────────────────────────

function AlignButtons({ value, onChange }) {
  const opts = [
    { v: "left",   icon: "⟵" },
    { v: "center", icon: "↔" },
    { v: "right",  icon: "⟶" },
  ];
  return (
    <div style={{ display: "flex", gap: 3 }}>
      {opts.map(o => (
        <button
          key={o.v}
          onClick={() => onChange(o.v)}
          title={o.v}
          style={{
            width: 32, height: 26, border: `1px solid ${value === o.v ? SELECTED_RING : tokens.ink[4]}`,
            borderRadius: 0, cursor: "pointer", fontFamily: FONT, fontSize: 11,
            background: value === o.v ? tokens.ink[5] : tokens.neutral[0],
            color: value === o.v ? SELECTED_RING : tokens.ink[3],
          }}
        >{o.icon}</button>
      ))}
    </div>
  );
}

function BlockInspector({ block, onUpdate, menuCourses, wines = [], cocktails = [], spirits = [], beers = [] }) {
  if (!block) return (
    <div style={{ fontFamily: FONT, fontSize: 8.5, color: tokens.ink[4], letterSpacing: 1, padding: "24px 0", textAlign: "center", lineHeight: 2 }}>
      SELECT A CELL<br />TO CONFIGURE
    </div>
  );

  const meta = BLOCK_META[block.type] || KT_BLOCK_META[block.type] || {};
  const fields = meta.fields || [];

  const setField = (key, val) => onUpdate({ ...block, [key]: val });

  const isDrinks = block.type === "drinks";
  const drinkSource = isDrinks ? (block.drinkSource || "pairing") : null;

  if (fields.length === 0 && !isDrinks) return (
    <div>
      <div style={{ fontFamily: FONT, fontSize: 8, letterSpacing: 2, color: meta.color || tokens.ink[3], textTransform: "uppercase", marginBottom: 8 }}>
        {meta.icon} {meta.label}
      </div>
      <div style={{ fontFamily: FONT, fontSize: 8.5, color: tokens.ink[3], lineHeight: 1.6 }}>{meta.desc}</div>
      <div style={{ marginTop: 10, fontFamily: FONT, fontSize: 7.5, color: tokens.ink[4], letterSpacing: 1 }}>
        NO CONFIGURABLE FIELDS
      </div>
    </div>
  );

  return (
    <div>
      <div style={{ fontFamily: FONT, fontSize: 8, letterSpacing: 2, color: meta.color || tokens.ink[3], textTransform: "uppercase", marginBottom: 14 }}>
        {meta.icon} {meta.label}
      </div>

      {isDrinks && (
        <div style={{ marginBottom: 14 }}>
          <div style={{ fontFamily: FONT, fontSize: 7.5, letterSpacing: 1.5, color: tokens.ink[3], textTransform: "uppercase", marginBottom: 5 }}>Source</div>
          <select
            value={drinkSource}
            onChange={e => setField("drinkSource", e.target.value)}
            style={{ ...baseInp, fontSize: 10.5, width: "100%", marginBottom: 12 }}
          >
            <option value="pairing">Pairing (by the seat's pairing)</option>
            <option value="optional_pairing">Optional Pairing (course-owned)</option>
            <option value="by_the_glass">By the Glass</option>
            <option value="bottle">Bottle Wine</option>
            <option value="aperitif">Aperitif</option>
            <option value="digestivo">Digestivo</option>
          </select>

          {drinkSource === "pairing" && (<>
            <label style={{ fontFamily: FONT, fontSize: 9, color: tokens.ink[2], display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
              <input type="checkbox" checked={block.showByGlass !== false} onChange={e => setField("showByGlass", e.target.checked)} />
              By-the-glass fallback
            </label>
            <label style={{ fontFamily: FONT, fontSize: 9, color: tokens.ink[2], display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
              <input type="checkbox" checked={block.showBottle !== false} onChange={e => setField("showBottle", e.target.checked)} />
              Bottle wine fallback
            </label>
          </>)}

          {drinkSource === "optional_pairing" && (
            <div style={{ fontFamily: FONT, fontSize: 8.5, color: tokens.ink[3], lineHeight: 1.5 }}>
              Uses optional pairing data from the course editor (ALCO / N/A, EN / SI). Auto-selects based on seat pairing type.
            </div>
          )}

          {(drinkSource === "by_the_glass" || drinkSource === "bottle") && (
            <div style={{ fontFamily: FONT, fontSize: 8.5, color: tokens.ink[3], lineHeight: 1.5 }}>
              Consumes next {drinkSource === "by_the_glass" ? "by-the-glass wine" : "bottle wine"} from the seat/table queue.
            </div>
          )}

          {drinkSource === "aperitif" && (
            <div style={{ fontFamily: FONT, fontSize: 8.5, color: tokens.ink[3], lineHeight: 1.5 }}>
              Consumes next aperitif from the seat's aperitif queue.
            </div>
          )}

          {drinkSource === "digestivo" && (
            <div style={{ fontFamily: FONT, fontSize: 8.5, color: tokens.ink[3], lineHeight: 1.5 }}>
              Consumes next digestivo from the seat's digestivo queue — the coffee
              or spirit ordered inside the menu. Place the block where the menu
              serves it; one block prints one digestivo.
            </div>
          )}
        </div>
      )}

      {fields.map(field => (
        <div key={field.key} style={{ marginBottom: 14 }}>
          <div style={{ fontFamily: FONT, fontSize: 7.5, letterSpacing: 1.5, color: tokens.ink[3], textTransform: "uppercase", marginBottom: 5 }}>
            {field.label}
          </div>

          {field.type === "course_select" ? (
            <select
              value={block[field.key] || ""}
              onChange={e => setField(field.key, e.target.value)}
              style={{ ...baseInp, fontSize: 10.5, width: "100%" }}
            >
              <option value="">(none)</option>
              {menuCourses.filter(c => c.course_key).map(c => (
                <option key={c.course_key} value={c.course_key}>
                  {c.menu?.name || c.course_key}
                </option>
              ))}
            </select>
          ) : field.type === "select" ? (
            field.key === "align" ? (
              <AlignButtons value={block[field.key] || "left"} onChange={v => setField(field.key, v)} />
            ) : (
              <select
                value={block[field.key] || (field.options?.[0] || "")}
                onChange={e => setField(field.key, e.target.value)}
                style={{ ...baseInp, fontSize: 10.5, width: "100%" }}
              >
                {(field.options || []).map(opt => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
            )
          ) : field.type === "textarea" ? (
            <textarea
              value={block[field.key] ?? ""}
              onChange={e => setField(field.key, e.target.value)}
              rows={3}
              style={{ ...baseInp, fontSize: 11, resize: "vertical" }}
              placeholder={field.placeholder || ""}
            />
          ) : field.type === "number" ? (
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <input
                type="number"
                value={block[field.key] ?? ""}
                min={field.min}
                max={field.max}
                step={field.step || 1}
                onChange={e => setField(field.key, parseFloat(e.target.value) || 0)}
                style={{ ...baseInp, fontSize: 12, flex: 1 }}
              />
              {field.min !== undefined && (
                <span style={{ fontFamily: FONT, fontSize: 7, color: tokens.ink[4], letterSpacing: 0 }}>
                  {field.min}–{field.max}
                </span>
              )}
            </div>
          ) : field.type === "image" ? (
            <ImageField value={block[field.key] || ""} onChange={v => setField(field.key, v)} />
          ) : field.type === "checkbox" ? (
            <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={!!block[field.key]}
                onChange={e => setField(field.key, e.target.checked)}
              />
              <span style={{ fontFamily: FONT, fontSize: 9, color: tokens.ink[2] }}>{field.label}</span>
            </label>
          ) : (
            <input
              type="text"
              value={block[field.key] ?? ""}
              onChange={e => setField(field.key, e.target.value)}
              style={{ ...baseInp, fontSize: 12 }}
              placeholder={field.placeholder || ""}
            />
          )}
        </div>
      ))}
    </div>
  );
}

// Picks an image file and stores it inline (data URI) on the block, so the
// layout carries it to every device without a separate upload store.
const IMAGE_FIELD_MAX_BYTES = 400 * 1024;
function ImageField({ value, onChange }) {
  const [error, setError] = useState("");
  const pick = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|gif|svg\+xml)$/.test(file.type)) { setError("Use a PNG, JPG, WEBP, GIF or SVG image."); return; }
    if (file.size > IMAGE_FIELD_MAX_BYTES) { setError("Image is over 400 KB — use a smaller file."); return; }
    const reader = new FileReader();
    reader.onload = () => { setError(""); onChange(String(reader.result || "")); };
    reader.onerror = () => setError("Could not read that file.");
    reader.readAsDataURL(file);
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {value && (
        <div style={{ padding: 6, border: `1px solid ${tokens.ink[5]}`, background: tokens.neutral[0] }}>
          <img src={value} alt="" style={{ maxWidth: "100%", maxHeight: 48, display: "block" }} />
        </div>
      )}
      <div style={{ display: "flex", gap: 6 }}>
        <label style={{ ...baseInp, fontSize: 10, cursor: "pointer", width: "auto", textAlign: "center", flex: 1 }}>
          {value ? "Replace image" : "Upload image"}
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" onChange={pick} style={{ display: "none" }} />
        </label>
        {value && (
          <button type="button" onClick={() => onChange("")} style={{ ...baseInp, fontSize: 10, cursor: "pointer", width: "auto" }}>Remove</button>
        )}
      </div>
      {error && <div style={{ fontFamily: FONT, fontSize: 9, color: tokens.red.text }}>{error}</div>}
    </div>
  );
}

// ── A5 preview panel ──────────────────────────────────────────────────────────

// A5 at 96 dpi: 148mm × 210mm ≈ 559px × 793px
const A5_PX_W = 559;
const A5_PX_H = 793;
const A5_RATIO = A5_PX_W / A5_PX_H; // ≈ 0.705

function LivePreview({ previewHtml, loading, label = "A5" }) {
  const containerRef = useRef(null);
  const [scale, setScale] = useState(0.62);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const avH = el.clientHeight - 50; // header label + padding
      const avW = el.clientWidth - 32;
      const fitH = Math.min(avH / A5_PX_H, avW / A5_PX_W);
      setScale(Math.max(0.35, Math.min(1, fitH)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={containerRef} style={{
      flex: 1, overflow: "hidden", background: tokens.ink[5],
      display: "flex", flexDirection: "column", alignItems: "center",
      padding: "20px 16px",
    }}>
      <div style={{
        fontFamily: FONT, fontSize: 7.5, letterSpacing: 3, color: tokens.ink[3],
        textTransform: "uppercase", marginBottom: 14, flexShrink: 0,
        width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 10,
      }}>
        <span>LIVE PREVIEW {loading ? "· updating…" : `· ${label}`}</span>
      </div>

      {/* Paper wrapper */}
      <div style={{
        width: A5_PX_W * scale,
        height: A5_PX_H * scale,
        overflow: "hidden",
        flexShrink: 0,
        
        borderRadius: 0,
        position: "relative",
        background: tokens.neutral[0],
      }}>
        <iframe
          srcDoc={previewHtml || `<html><body style='background:${tokens.neutral[0]}'></body></html>`}
          style={{
            width: A5_PX_W,
            height: A5_PX_H,
            border: "none",
            display: "block",
            transform: `scale(${scale})`,
            transformOrigin: "top left",
          }}
          title="Menu preview"
          sandbox="allow-scripts"
        />
      </div>
    </div>
  );
}

// ── Ticket preview (kitchen mode) ────────────────────────────────────────────

const TICKET_PX_W = 260; // matches kitchenTicketGenerator width

function TicketPreview({ previewHtml, loading }) {
  return (
    <div style={{
      flex: 1, overflow: "auto", background: tokens.ink[5],
      display: "flex", flexDirection: "column", alignItems: "center",
      padding: "20px 16px",
    }}>
      <div style={{
        fontFamily: FONT, fontSize: 7.5, letterSpacing: 3, color: tokens.ink[3],
        textTransform: "uppercase", marginBottom: 14, flexShrink: 0,
        width: "100%", display: "flex", alignItems: "center", justifyContent: "center",
      }}>
        LIVE PREVIEW · TICKET {loading ? "· updating…" : ""}
      </div>
      <div style={{
        width: TICKET_PX_W,
        minHeight: 200,
        overflow: "hidden",
        flexShrink: 0,
        background: tokens.neutral[0],
        border: `1px solid ${tokens.ink[4]}`,
      }}>
        <iframe
          srcDoc={previewHtml || `<html><body style='background:#fff'></body></html>`}
          style={{ width: TICKET_PX_W, minHeight: 200, height: 900, border: "none", display: "block" }}
          title="Kitchen ticket preview"
          sandbox="allow-scripts"
        />
      </div>
    </div>
  );
}

// ── Preview helpers ───────────────────────────────────────────────────────────

/** Compact removable tag for items in preview drink lists */
// ── Main export ───────────────────────────────────────────────────────────────

export default function MenuTemplateEditor({
  menuTemplate,
  onUpdateTemplate,
  onUpdateLayoutStyles,
  menuRules = DEFAULT_MENU_RULES,
  onUpdateMenuRules,
  onSaveMenuRules,
  menuRulesSaving = false,
  menuRulesSaved = false,
  menuCourses = [],
  logoDataUri = "",
  layoutStyles = {},
  wines = [],
  cocktails = [],
  spirits = [],
  beers = [],
  aperitifOptions = [],
  profileLabel = "",
  // Short menu template — lives inside the same profile as menuTemplate.
  // LONG/SHORT toggle switches between editing these two without switching profiles.
  shortMenuTemplate = null,
  onUpdateShortMenuTemplate = null,
  // Kitchen mode
  profileTarget = "guest_menu",
  ticketTemplate = null,
  onUpdateTicketTemplate = null,
  shortTicketTemplate = null,
  onUpdateShortTicketTemplate = null,
}) {
  const [selectedCell, setSelectedCell] = useState(null); // { rowId, side }
  const [pickerTarget, setPickerTarget] = useState(null); // { rowId, side }
  const [activeRowId,  setActiveRowId]  = useState(null);
  const [previewHtml,  setPreviewHtml]  = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [leftOpen,    setLeftOpen]    = useState(true);
  const [rightOpen,   setRightOpen]   = useState(true);
  const [previewOpen, setPreviewOpen] = useState(true);
  const [layoutStylesOpen, setLayoutStylesOpen] = useState(false);
  // Kitchen mode: "ticket" edits the ticket layout; "courses" edits course order
  const [kitchenTab, setKitchenTab] = useState("ticket");
  const previewTimer = useRef(null);
  const didMigrateSpacersRef = useRef(false);
  const didNormalizeRowGapsRef = useRef(false);
  const didMigrateDrinksRef = useRef(false);

  // ── Preview data state — configurable dummy seat (not persisted) ──
  const [previewDataOpen, setPreviewDataOpen] = useState(false);
  const [previewGuests,   setPreviewGuestsRaw] = useState(1);
  const [previewSeatIdx,  setPreviewSeatIdx]   = useState(0);
  const [previewSeats,    setPreviewSeats]      = useState([makePreviewSeat(1)]);
  const [previewBottles,  setPreviewBottles]    = useState([]);
  const [previewLang,     setPreviewLang]       = useState("en");
  const [previewMenuType, setPreviewMenuType]   = useState("");
  // Which template is being edited: false = LONG (menuTemplate), true = SHORT (shortMenuTemplate).
  const [editingShort,    setEditingShort]      = useState(false);
  // Set while the rebuild confirm is open. REBUILD loads a blank default over
  // the saved template and auto-persists, so it is gated behind a confirm
  // whenever there is work to lose.
  const [confirmRebuild,  setConfirmRebuild]    = useState(false);

  // ── Menu title / thank-you note / team names — shared localStorage with the menu workspace ──
  const [menuTitle,    setMenuTitle]    = useState(() => readMenuTitle("en"));
  const [thankYouNote, setThankYouNote] = useState(() => readThankYouNote("en"));
  const [teamNames,    setTeamNames]    = useState(readTeamNames);

  // Persist both languages through the store seam so the menu workspace's on-mount
  // load sees the admin's latest edits and doesn't overwrite them with a stale
  // value.
  const syncTitleToStore = () => {
    if (!supabase) return;
    saveStateKey("menu_gen_title", { en: readMenuTitle("en"), si: readMenuTitle("si") });
  };
  const syncThankYouToStore = () => {
    if (!supabase) return;
    saveStateKey("menu_gen_thankyou", { en: readThankYouNote("en"), si: readThankYouNote("si") });
  };

  useLiveSetting("menu_gen_team", state => {
    const value = typeof state?.value === "string" ? state.value : "";
    setTeamNames(value); writeTeamNames(value);
  });
  useLiveSetting("menu_gen_title", state => {
    // Legacy untagged text cannot safely be assigned to a language.
    if (state && typeof state.en !== "string" && typeof state.si !== "string") return;
    for (const language of ["en", "si"]) {
      const value = state?.[language] ?? "";
      writeMenuTitle(language, value);
      if (language === previewLang) setMenuTitle(value);
    }
  });
  useLiveSetting("menu_gen_thankyou", state => {
    // Legacy untagged text cannot safely be assigned to a language.
    if (state && typeof state.en !== "string" && typeof state.si !== "string") return;
    for (const language of ["en", "si"]) {
      const value = state?.[language] ?? "";
      writeThankYouNote(language, value);
      if (language === previewLang) setThankYouNote(value);
    }
  });

  // When language is switched, save current lang to storage then load the next lang
  const handleLangChange = (nextLang) => {
    writeMenuTitle(previewLang, menuTitle);
    writeThankYouNote(previewLang, thankYouNote);
    setPreviewLang(nextLang);
    setMenuTitle(readMenuTitle(nextLang));
    setThankYouNote(readThankYouNote(nextLang));
  };

  const setPreviewGuests = (n) => {
    const count = Math.max(1, Math.min(8, n));
    setPreviewGuestsRaw(count);
    setPreviewSeats(prev => Array.from({ length: count }, (_, i) => prev[i] || makePreviewSeat(i + 1)));
    setPreviewSeatIdx(prev => prev >= count ? count - 1 : prev);
  };

  const updatePreviewSeat = (idx, patch) => {
    setPreviewSeats(prev => prev.map((s, i) => i === idx ? { ...s, ...patch } : s));
  };

  const template = editingShort
    ? (shortMenuTemplate || { version: 2, rows: [] })
    : (menuTemplate || { version: 2, rows: [] });
  const rows = Array.isArray(template.rows) ? template.rows : [];

  // ── Kitchen mode — active rows/update switch ──────────────────────────────
  const isKitchen = profileTarget === "kitchen_flow";
  const editingTicketLayout = isKitchen && kitchenTab === "ticket";
  const activeTicketTemplate = (isKitchen && editingShort)
    ? (shortTicketTemplate || { version: 1, rows: [] })
    : (ticketTemplate || { version: 1, rows: [] });
  const ticketRows = Array.isArray(activeTicketTemplate.rows) ? activeTicketTemplate.rows : [];

  // ── One-time migration: convert any old spacer-block rows to gap rows ──────
  // Old templates stored gaps as { left: { type: "spacer", height: N } } rows.
  // We silently fold the spacer height into row.gap so they render as gap rows.
  useEffect(() => {
    if (didMigrateSpacersRef.current) return;
    if (!Array.isArray(menuTemplate?.rows)) return;
    const hasSpacers = menuTemplate.rows.some(
      r => r.left?.type === "spacer" || r.right?.type === "spacer"
    );
    didMigrateSpacersRef.current = true;
    if (!hasSpacers) return;
    const migrated = {
      ...menuTemplate,
      rows: menuTemplate.rows.map(row => {
        const lSpacer = row.left?.type === "spacer";
        const rSpacer = row.right?.type === "spacer";
        if (!lSpacer && !rSpacer) return row;
        const spacerH = Math.max(
          lSpacer ? (row.left.height ?? 8) : 0,
          rSpacer ? (row.right.height ?? 8) : 0,
        );
        return {
          ...row,
          left:  lSpacer ? null : row.left,
          right: rSpacer ? null : row.right,
          gap:   (row.gap || 0) + spacerH,
        };
      }),
    };
    onUpdateTemplate(migrated);
  }, [menuTemplate, onUpdateTemplate]);

  // ── One-time migration: normalize row.gap into explicit gap rows ────────────
  // Older saved templates may have "gap above" stored directly on content rows.
  // Since gaps are now edited only via explicit gap-only rows, we convert:
  //   [ { gap: N, left/right: content } ] → [ { gapRow(N) }, { gap: 0, content } ]
  // This makes every gap visible/editable in the row list.
  useEffect(() => {
    if (didNormalizeRowGapsRef.current) return;
    if (!Array.isArray(menuTemplate?.rows)) return;
    const needsNormalize = menuTemplate.rows.some(r => (r?.gap || 0) > 0 && (r.left || r.right));
    didNormalizeRowGapsRef.current = true;
    if (!needsNormalize) return;
    const normalized = [];
    for (const r of menuTemplate.rows) {
      const g = Number(r?.gap || 0) || 0;
      const hasContent = !!(r?.left || r?.right);
      if (g > 0 && hasContent) {
        normalized.push({ ...makeRow(), left: null, right: null, widthPreset: "100/0", gap: g });
        normalized.push({ ...r, gap: 0 });
      } else {
        normalized.push(r);
      }
    }
    onUpdateTemplate({ ...menuTemplate, rows: normalized });
  }, [menuTemplate, onUpdateTemplate]);

  // ── One-time migration: convert legacy block types to unified drinks ─────────
  useEffect(() => {
    if (didMigrateDrinksRef.current) return;
    if (!Array.isArray(menuTemplate?.rows)) return;
    const LEGACY_TYPES = new Set(["pairing", "optional_pairing", "forced_pairing", "by_the_glass", "bottle"]);
    const hasLegacy = menuTemplate.rows.some(r =>
      LEGACY_TYPES.has(r.left?.type) || LEGACY_TYPES.has(r.right?.type)
    );
    didMigrateDrinksRef.current = true;
    if (!hasLegacy) return;
    const migrate = (b) => {
      if (!b || !LEGACY_TYPES.has(b.type)) return b;
      const source =
        b.type === "optional_pairing" || b.type === "forced_pairing" ? "optional_pairing"
        : b.type === "by_the_glass" ? "by_the_glass"
        : b.type === "bottle" ? "bottle"
        : "pairing";
      return {
        ...b,
        type: "drinks",
        drinkSource: source,
        catalogItemId: b.catalogItemId ?? b.catalogId ?? null,
      };
    };
    const migrated = {
      ...menuTemplate,
      rows: menuTemplate.rows.map(r => ({
        ...r,
        left: migrate(r.left),
        right: migrate(r.right),
      })),
    };
    onUpdateTemplate(migrated);
  }, [menuTemplate, onUpdateTemplate]);

  // menuTitle and thankYouNote come from state (shared localStorage with the menu workspace)

  // ── Keyboard: Escape deselects / closes picker ──
  useEffect(() => {
    const handler = (e) => {
      if (e.key === "Escape") {
        setPickerTarget(null);
        setSelectedCell(null);
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, []);

  // ── Live preview (debounced 250ms) ──
  useEffect(() => {
    clearTimeout(previewTimer.current);
    setPreviewLoading(true);
    previewTimer.current = setTimeout(() => {
      try {
        if (isKitchen) {
          // Kitchen mode: render ticket HTML from courses + ticket template
          // Derive course list from the kitchen profile's menuTemplate (course blocks)
          const kitchenCourses = rows
            .map(r => [r.left, r.right])
            .flat()
            .filter(b => b?.type === "course" && b.courseKey)
            .map(b => {
              const found = menuCourses.find(c => c.course_key === b.courseKey);
              return found || { course_key: b.courseKey, menu: { name: b.courseKey } };
            });
          const html = generateKitchenTicketHTML(kitchenCourses, activeTicketTemplate);
          setPreviewHtml(html);
        } else {
          const seat = previewSeats[previewSeatIdx] || makePreviewSeat(previewSeatIdx + 1);
          const table = {
            menuType: previewMenuType,
            restrictions: (seat.restrictions || []).map(key => ({ note: key, pos: seat.id })),
            bottleWines: previewBottles,
            birthday: false,
          };
          const html = generateMenuHTML({
            seat,
            table,
            menuCourses,
            menuTemplate: template,
            _logo: logoDataUri,
            menuTitle,
            thankYouNote,
            teamNames,
            lang: previewLang,
            beerChoice: null,
            layoutStyles,
            menuRules,
            catalog: { wines, cocktails, spirits, beers },
            aperitifOptions,
          });
          setPreviewHtml(html);
        }
      } catch {}
      setPreviewLoading(false);
    }, 250);
    return () => clearTimeout(previewTimer.current);
  }, [isKitchen, template, rows, ticketTemplate, menuCourses, logoDataUri, layoutStyles, menuRules, previewSeats, previewSeatIdx, previewBottles, previewLang, previewMenuType, menuTitle, thankYouNote, teamNames]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = useCallback(newRows => {
    if (editingShort) {
      onUpdateShortMenuTemplate?.({ ...template, rows: newRows });
    } else {
      onUpdateTemplate({ ...template, rows: newRows });
    }
  }, [editingShort, template, onUpdateTemplate, onUpdateShortMenuTemplate]);

  const updateTicketRows = useCallback((newRows) => {
    if (editingShort) {
      const base = shortTicketTemplate && typeof shortTicketTemplate === "object" ? shortTicketTemplate : { version: 1, rows: [] };
      onUpdateShortTicketTemplate?.({ ...base, rows: newRows });
    } else {
      const base = ticketTemplate && typeof ticketTemplate === "object" ? ticketTemplate : { version: 1, rows: [] };
      onUpdateTicketTemplate?.({ ...base, rows: newRows });
    }
  }, [editingShort, ticketTemplate, onUpdateTicketTemplate, shortTicketTemplate, onUpdateShortTicketTemplate]);

  // Active rows and update function switch based on kitchen tab
  const activeRows = editingTicketLayout ? ticketRows : rows;
  const activeUpdateFn = editingTicketLayout ? updateTicketRows : update;

  // ── DnD ──
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  function handleDragStart({ active }) { setActiveRowId(active.id); }
  function handleDragEnd({ active, over }) {
    setActiveRowId(null);
    if (!over || active.id === over.id) return;
    const oi = activeRows.findIndex(r => r.id === active.id);
    const ni = activeRows.findIndex(r => r.id === over.id);
    if (oi !== -1 && ni !== -1) activeUpdateFn(arrayMove(activeRows, oi, ni));
  }

  // ── Row mutations ──
  const addRow = () => {
    if (editingTicketLayout) {
      activeUpdateFn([...activeRows, makeKtRow()]);
    } else {
      activeUpdateFn([...activeRows, makeRow()]);
    }
  };
  const addGapRow = () => activeUpdateFn([...activeRows, { ...(editingTicketLayout ? makeKtRow() : makeRow()), gap: 12 }]);

  const removeRow = rowId => {
    activeUpdateFn(activeRows.filter(r => r.id !== rowId));
    if (selectedCell?.rowId === rowId) setSelectedCell(null);
  };

  const duplicateRow = rowId => {
    const idx = activeRows.findIndex(r => r.id === rowId);
    if (idx === -1) return;
    const orig = activeRows[idx];
    const copy = { ...orig, id: makeRowId(editingTicketLayout ? "kt" : "row"), left: orig.left ? { ...orig.left } : null, right: orig.right ? { ...orig.right } : null };
    const next = [...activeRows];
    next.splice(idx + 1, 0, copy);
    activeUpdateFn(next);
  };

  const insertAbove = rowId => {
    const idx = activeRows.findIndex(r => r.id === rowId);
    if (idx === -1) return;
    const next = [...activeRows];
    next.splice(idx, 0, editingTicketLayout ? makeKtRow() : makeRow());
    activeUpdateFn(next);
  };

  const insertBelow = rowId => {
    const idx = activeRows.findIndex(r => r.id === rowId);
    if (idx === -1) return;
    const next = [...activeRows];
    next.splice(idx + 1, 0, editingTicketLayout ? makeKtRow() : makeRow());
    activeUpdateFn(next);
  };

  const updateRow = updatedRow => {
    activeUpdateFn(activeRows.map(r => r.id === updatedRow.id ? updatedRow : r));
  };

  const removeBlock = (rowId, side) => {
    activeUpdateFn(activeRows.map(r => r.id === rowId ? { ...r, [side]: null } : r));
    if (selectedCell?.rowId === rowId && selectedCell?.side === side) setSelectedCell(null);
  };

  // Swap a block to the other cell (left↔right)
  const moveBlock = (rowId, fromSide) => {
    const toSide = fromSide === "left" ? "right" : "left";
    activeUpdateFn(activeRows.map(r => {
      if (r.id !== rowId) return r;
      return { ...r, [toSide]: r[fromSide], [fromSide]: r[toSide] };
    }));
    // Update selection to follow the moved block
    if (selectedCell?.rowId === rowId && selectedCell?.side === fromSide) {
      setSelectedCell({ rowId, side: toSide });
    }
  };

  const pickBlock = type => {
    if (!pickerTarget) return;
    const { rowId, side } = pickerTarget;
    const block = editingTicketLayout ? makeKtBlock(type) : makeBlock(type);
    activeUpdateFn(activeRows.map(r => r.id === rowId ? { ...r, [side]: block } : r));
    setSelectedCell({ rowId, side });
    setPickerTarget(null);
  };

  const updateSelectedBlock = newBlock => {
    if (!selectedCell) return;
    const { rowId, side } = selectedCell;
    activeUpdateFn(activeRows.map(r => r.id === rowId ? { ...r, [side]: newBlock } : r));
  };

  const selectedBlock = selectedCell
    ? activeRows.find(r => r.id === selectedCell.rowId)?.[selectedCell.side] ?? null
    : null;

  // What a rebuild would destroy, counted off the template actually on screen.
  // The numbers go in the confirm body: "23 rows" means nothing to an owner,
  // "19 dishes you placed" is the thing they would have to re-pick by hand.
  const filledCourseSlots = activeRows.reduce((total, row) => (
    total
    + (row?.left?.type === "course" && row.left.courseKey ? 1 : 0)
    + (row?.right?.type === "course" && row.right.courseKey ? 1 : 0)
  ), 0);
  // Nothing on the canvas → nothing to lose → no confirm. This keeps the
  // empty-state "Generate Default Template" button a single tap.
  const rebuildIsDestructive = activeRows.length > 0;

  const applyRebuild = () => {
    if (editingTicketLayout) {
      if (editingShort) {
        onUpdateShortTicketTemplate?.(buildDefaultTicketTemplate());
      } else {
        onUpdateTicketTemplate?.(buildDefaultTicketTemplate());
      }
    } else if (editingShort) {
      // Rebuild ONLY the short template — must never touch the long menu.
      // Loads the default short layout (header, aperitif/pairing scaffolding,
      // section gap, footer) with EMPTY course slots so the user picks each dish.
      onUpdateShortMenuTemplate?.(buildDefaultShortMenuTemplate());
    } else {
      // Loads the default long layout with all section gaps and EMPTY course
      // slots — never one row per dish; the user fills each slot in.
      onUpdateTemplate(buildDefaultLongMenuTemplate());
    }
    setSelectedCell(null);
  };

  const rebuild = () => {
    if (rebuildIsDestructive) { setConfirmRebuild(true); return; }
    applyRebuild();
  };

  const targetLabel = editingTicketLayout
    ? (editingShort ? "short kitchen ticket" : "kitchen ticket")
    : (editingShort ? "SHORT menu" : "LONG menu");
  const rebuildConfirmBody = editingTicketLayout
    ? `Resetting the ${targetLabel} layout replaces all ${activeRows.length} `
      + `row${activeRows.length === 1 ? "" : "s"} with the default layout. Your block choices and `
      + "field settings on this layout are discarded."
    : `Resetting the ${targetLabel} replaces all ${activeRows.length} `
      + `row${activeRows.length === 1 ? "" : "s"} with an EMPTY default layout — it does not fill `
      + `the layout in from your courses. ${filledCourseSlots > 0
          ? `The ${filledCourseSlots} dish${filledCourseSlots === 1 ? "" : "es"} you placed `
            + `${filledCourseSlots === 1 ? "is" : "are"} cleared and must be picked again by hand, `
            + "along with your"
          : "Your"} spacing, fonts and per-block settings.`;
  const rebuildConfirmReassurance = editingTicketLayout
    ? "Only this ticket layout changes. Your courses and menu templates are untouched."
    : `Your courses themselves are untouched, and the ${editingShort ? "Long" : "Short"} menu is `
      + "left exactly as it is. This profile's saved layout is overwritten immediately.";

  const activeRow = activeRowId ? activeRows.find(r => r.id === activeRowId) : null;

  // ── Render ──
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 500, fontFamily: FONT }}>

      {/* ── Preview Data Panel (collapsible strip above 3 panels) — guest menu only ── */}
      {!isKitchen && (
        <PreviewDataPanel
          wines={wines} cocktails={cocktails} spirits={spirits} beers={beers}
          aperitifOptions={aperitifOptions}
          guests={previewGuests}     onGuestsChange={setPreviewGuests}
          seatIdx={previewSeatIdx}   onSeatIdxChange={setPreviewSeatIdx}
          seats={previewSeats}       onUpdateSeat={updatePreviewSeat}
          menuCourses={menuCourses}
          bottleWines={previewBottles} onBottleWinesChange={setPreviewBottles}
          lang={previewLang}         onLangChange={handleLangChange}
          menuType={previewMenuType} onMenuTypeChange={(nextType) => {
            setPreviewMenuType(nextType);
            setEditingShort(nextType === "short");
          }}
          open={previewDataOpen}     onToggle={() => setPreviewDataOpen(v => !v)}
        />
      )}

      {/* ── Menu Title + Thank You Note — guest menu only ── */}
      {!isKitchen && (
        <div style={{ display: "flex", gap: 12, padding: "8px 14px", borderBottom: `1px solid ${tokens.ink[4]}`, background: tokens.ink.bg, alignItems: "center", flexShrink: 0 }}>
          {profileLabel && (
            <span style={{ fontFamily: FONT, fontSize: 7.5, letterSpacing: 2, color: tokens.charcoal?.default || "#222", textTransform: "uppercase", whiteSpace: "nowrap", border: `1px solid ${tokens.ink[4]}`, padding: "2px 7px", flexShrink: 0 }}>
              {profileLabel}
            </span>
          )}
          <div style={{ display: "flex", alignItems: "center", gap: 6, flex: 1 }}>
            <span style={{ fontFamily: FONT, fontSize: 7.5, letterSpacing: 2, color: tokens.ink[4], textTransform: "uppercase", whiteSpace: "nowrap" }}>Menu Title</span>
            <input
              value={menuTitle}
              onChange={e => { setMenuTitle(e.target.value); writeMenuTitle(previewLang, e.target.value); syncTitleToStore(); }}
              style={{ fontFamily: FONT, fontSize: 10, padding: "4px 8px", border: `1px solid ${tokens.ink[4]}`, borderRadius: 0, outline: "none", flex: 1, minWidth: 80 }}
            />
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flex: 2 }}>
            <span style={{ fontFamily: FONT, fontSize: 7.5, letterSpacing: 2, color: tokens.ink[4], textTransform: "uppercase", whiteSpace: "nowrap" }}>Thank You Note</span>
            <input
              value={thankYouNote}
              onChange={e => { setThankYouNote(e.target.value); writeThankYouNote(previewLang, e.target.value); syncThankYouToStore(); }}
              style={{ fontFamily: FONT, fontSize: 10, padding: "4px 8px", border: `1px solid ${tokens.ink[4]}`, borderRadius: 0, outline: "none", flex: 1, minWidth: 140 }}
            />
          </div>
        </div>
      )}

      {/* Kitchen profile label bar */}
      {isKitchen && profileLabel && (
        <div style={{ padding: "6px 14px", borderBottom: `1px solid ${tokens.ink[4]}`, background: tokens.ink.bg, display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
          <span style={{ fontFamily: FONT, fontSize: 7.5, letterSpacing: 2, color: tokens.charcoal?.default || "#222", textTransform: "uppercase", border: `1px solid ${tokens.ink[4]}`, padding: "2px 7px" }}>
            {profileLabel}
          </span>
          <span style={{ fontFamily: FONT, fontSize: 8, color: tokens.ink[3] }}>
            Kitchen ticket editor — preview uses sample data
          </span>
        </div>
      )}


      {/* ── Three-panel layout ── */}
      <div style={{ display: "flex", flex: 1, minHeight: 0, gap: 0 }}>

      {/* ── Left: Row editor ── */}
      <aside style={{
        width: leftOpen ? 380 : 28, flexShrink: 0, borderRight: `1px solid ${tokens.ink[4]}`,
        background: tokens.ink.bg, display: "flex", flexDirection: "column",
        overflow: "hidden", transition: "width 0.18s ease",
      }}>
        {/* Header */}
        <div style={{ padding: leftOpen ? "12px 12px 8px" : "8px 4px", borderBottom: `1px solid ${tokens.ink[4]}`, flexShrink: 0 }}>
          {/* Kitchen mode tab toggle */}
          {leftOpen && isKitchen && (
            <div style={{ display: "flex", gap: 2, marginBottom: 8 }}>
              {[
                { id: "ticket",  label: "TICKET LAYOUT" },
                { id: "courses", label: "COURSE ORDER"  },
              ].map(tab => (
                <button
                  key={tab.id}
                  onClick={() => { setKitchenTab(tab.id); setSelectedCell(null); setPickerTarget(null); }}
                  style={{
                    flex: 1, fontFamily: FONT, fontSize: 7.5, letterSpacing: 1.5,
                    padding: "6px 0", border: `1px solid ${kitchenTab === tab.id ? tokens.charcoal.default : tokens.ink[4]}`,
                    borderRadius: 0, cursor: "pointer", textTransform: "uppercase",
                    background: kitchenTab === tab.id ? tokens.charcoal.default : tokens.neutral[0],
                    color: kitchenTab === tab.id ? tokens.neutral[0] : tokens.ink[3],
                  }}
                >{tab.label}</button>
              ))}
            </div>
          )}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: leftOpen ? 8 : 0 }}>
            {leftOpen && (
              <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ fontSize: 7.5, letterSpacing: 3, color: tokens.ink[4], textTransform: "uppercase" }}>
                  {isKitchen ? (editingTicketLayout ? "TICKET LAYOUT" : "COURSE ORDER") : "LAYOUT EDITOR"}
                </span>
                {!isKitchen && (
                  <span
                    title="You are editing the LONG / SHORT version of this profile. Use the MENU toggle in Preview Data to switch."
                    style={{
                      fontFamily: FONT, fontSize: 7.5, letterSpacing: 1.5, fontWeight: 700,
                      padding: "1px 6px", borderRadius: 0, textTransform: "uppercase",
                      border: `1px solid ${editingShort ? tokens.charcoal.default : tokens.ink[4]}`,
                      background: editingShort ? tokens.charcoal.default : tokens.neutral[0],
                      color: editingShort ? tokens.neutral[0] : tokens.ink[2],
                    }}
                  >{editingShort ? "SHORT" : "LONG"}</span>
                )}
              </span>
            )}
            <div style={{ display: "flex", alignItems: "center", gap: 6, marginLeft: leftOpen ? 0 : "auto", marginRight: leftOpen ? 0 : "auto" }}>
              {leftOpen && (
                <span style={{ fontSize: 7.5, color: tokens.ink[4], fontFamily: FONT }}>
                  {activeRows.length} row{activeRows.length !== 1 ? "s" : ""}
                </span>
              )}
              <button
                onClick={() => setLeftOpen(v => !v)}
                title={leftOpen ? "Collapse panel" : "Expand panel"}
                style={{
                  border: "none", background: "transparent", cursor: "pointer",
                  color: tokens.ink[4], fontSize: 12, padding: "2px 4px", lineHeight: 1,
                  fontFamily: FONT,
                }}
                onMouseEnter={e => { e.currentTarget.style.color = GOLD; }}
                onMouseLeave={e => { e.currentTarget.style.color = tokens.ink[4]; }}
              >{leftOpen ? "◂" : "▸"}</button>
            </div>
          </div>

          {/* "Save" button intentionally removed — edits auto-persist via
              updateProfiles → sanitize → Supabase upsert. */}

          {/* Rebuild button */}
          {leftOpen && (
          <button
            onClick={rebuild}
            style={{
              width: "100%", fontFamily: FONT, fontSize: 7.5, letterSpacing: 1,
              padding: "5px 0", border: `1px solid ${tokens.ink[4]}`, borderRadius: 0,
              cursor: "pointer", background: tokens.neutral[0], color: tokens.ink[3],
              textTransform: "uppercase",
            }}
            title={editingTicketLayout
              ? "Reset ticket layout to default"
              : (editingShort
                  ? "Load the default SHORT layout — section gaps and EMPTY course slots you fill in by hand (leaves the Long menu untouched)"
                  : "Load the default LONG layout — all section gaps and EMPTY course slots you fill in by hand (leaves the Short menu untouched)")}
          >↺ {editingTicketLayout ? "RESET TICKET LAYOUT" : (editingShort ? "RESET SHORT TO BLANK LAYOUT" : "RESET LONG TO BLANK LAYOUT")}</button>
          )}

          {/* Spacing settings moved to the SPACING SETTINGS panel above the 3-panel area */}
        </div>

        {/* Scrollable row list */}
        {leftOpen && <div style={{ flex: 1, overflowY: "auto", padding: "8px 8px 0" }}>
          {activeRows.length === 0 && (
            <div style={{
              textAlign: "center", padding: "32px 16px",
              fontSize: 8.5, color: tokens.ink[4], letterSpacing: 1.5, lineHeight: 2.2,
              textTransform: "uppercase",
            }}>
              NO ROWS YET
              <br />
              <button
                onClick={rebuild}
                style={{
                  marginTop: 10, fontFamily: FONT, fontSize: 8, letterSpacing: 1,
                  padding: "8px 16px", border: `1.5px solid ${GOLD}`, borderRadius: 0,
                  cursor: "pointer", background: "transparent", color: GOLD,
                  textTransform: "uppercase",
                }}
              >↺ Generate Default Template</button>
            </div>
          )}

          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
          >
            <SortableContext items={activeRows.map(r => r.id)} strategy={verticalListSortingStrategy}>
              {activeRows.map(row => (
                <SortableRow
                  key={row.id}
                  row={row}
                  selectedCell={selectedCell}
                  onSelectCell={(rowId, side) => setSelectedCell({ rowId, side })}
                  onRemoveBlock={removeBlock}
                  onAddBlock={(rowId, side) => setPickerTarget({ rowId, side })}
                  onMoveBlock={moveBlock}
                  onRemoveRow={removeRow}
                  onDuplicateRow={duplicateRow}
                  onInsertAbove={insertAbove}
                  onInsertBelow={insertBelow}
                  onUpdateRow={updateRow}
                  menuCourses={menuCourses}
                />
              ))}
            </SortableContext>
            <DragOverlay dropAnimation={null}>
              {activeRow ? <OverlayRow row={activeRow} /> : null}
            </DragOverlay>
          </DndContext>
        </div>}

        {/* Add row / add gap */}
        {leftOpen && <div style={{ padding: "8px", flexShrink: 0, borderTop: `1px solid ${tokens.ink[4]}`, display: "flex", gap: 4 }}>
          <button
            onClick={addRow}
            style={{
              flex: 1, fontFamily: FONT, fontSize: 8, letterSpacing: 2, padding: "8px 0",
              border: `1.5px dashed ${tokens.ink[4]}`, borderRadius: 0, cursor: "pointer",
              background: "transparent", color: tokens.ink[4], textTransform: "uppercase",
              transition: "all 0.12s",
            }}
            onMouseEnter={e => { e.currentTarget.style.borderColor = GOLD; e.currentTarget.style.color = GOLD; }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = tokens.ink[4]; e.currentTarget.style.color = tokens.ink[4]; }}
          >+ ADD ROW</button>
          <button
            onClick={addGapRow}
            title="Add a gap-only row for section spacing"
            style={{
              flex: 1, fontFamily: FONT, fontSize: 8, letterSpacing: 2, padding: "8px 0",
              border: `1.5px dashed ${tokens.ink[4]}`, borderRadius: 0, cursor: "pointer",
              background: "transparent", color: tokens.ink[2], textTransform: "uppercase",
              transition: "all 0.12s",
            }}
            onMouseEnter={e => { e.currentTarget.style.borderColor = GOLD; e.currentTarget.style.color = GOLD; }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = tokens.ink[4]; e.currentTarget.style.color = tokens.ink[2]; }}
          >+ ADD GAP</button>
        </div>}
      </aside>

      {/* ── Center: Live A5 preview (collapsible, click to deselect) ── */}
      <div style={{
        flex: previewOpen ? 1 : 0,
        display: "flex", flexDirection: "column",
        transition: "flex 0.18s ease",
        minWidth: previewOpen ? 200 : 28,
        borderLeft: `1px solid ${tokens.ink[4]}`, borderRight: `1px solid ${tokens.ink[4]}`,
      }}>
        {!previewOpen && (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", paddingTop: 8 }}>
            <button
              onClick={() => setPreviewOpen(true)}
              title="Show preview"
              style={{ border: "none", background: "transparent", cursor: "pointer", color: tokens.ink[4], fontSize: 12, padding: "2px 4px", lineHeight: 1, fontFamily: FONT }}
              onMouseEnter={e => { e.currentTarget.style.color = GOLD; }}
              onMouseLeave={e => { e.currentTarget.style.color = tokens.ink[4]; }}
            >◂▸</button>
            <span style={{ fontFamily: FONT, fontSize: 7, letterSpacing: 1, color: tokens.ink[4], writingMode: "vertical-lr", marginTop: 8 }}>PREVIEW</span>
          </div>
        )}
        {previewOpen && (
          <div style={{ flex: 1, display: "flex", flexDirection: "column", position: "relative" }} onClick={() => setSelectedCell(null)}>
            <button
              onClick={(e) => { e.stopPropagation(); setPreviewOpen(false); }}
              title="Collapse preview"
              style={{ position: "absolute", top: 6, right: 6, zIndex: 2, border: "none", background: "transparent", cursor: "pointer", color: tokens.ink[4], fontSize: 10, padding: "2px 4px", lineHeight: 1, fontFamily: FONT }}
              onMouseEnter={e => { e.currentTarget.style.color = GOLD; }}
              onMouseLeave={e => { e.currentTarget.style.color = tokens.ink[4]; }}
            >✕</button>
            {isKitchen ? (
              <TicketPreview previewHtml={previewHtml} loading={previewLoading} />
            ) : (
              <LivePreview
                previewHtml={previewHtml}
                loading={previewLoading}
                label={`P${previewSeatIdx + 1} · ${pairingName(previewSeats[previewSeatIdx]?.pairing || "—")} · ${previewLang.toUpperCase()}${previewMenuType === "short" ? " · SHORT" : ""}`}
              />
            )}
          </div>
        )}
      </div>

      {/* ── Right: Block inspector + Page Setup ── */}
      <aside style={{
        width: rightOpen ? 264 : 28, flexShrink: 0, borderLeft: `1px solid ${tokens.ink[4]}`,
        background: tokens.neutral[0],
        display: "flex", flexDirection: "column",
        overflow: "hidden",
        transition: "width 0.18s ease",
      }}>
        {/* Collapse toggle */}
        <div style={{ padding: rightOpen ? "10px 14px 6px" : "8px 4px", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: rightOpen ? "space-between" : "center", borderBottom: rightOpen ? `1px solid ${tokens.ink[4]}` : "none" }}>
          {rightOpen && (
            <span style={{ fontFamily: FONT, fontSize: 7.5, letterSpacing: 3, color: tokens.ink[4], textTransform: "uppercase" }}>
              BLOCK INSPECTOR
            </span>
          )}
          <button
            onClick={() => setRightOpen(v => !v)}
            title={rightOpen ? "Collapse panel" : "Expand panel"}
            style={{
              border: "none", background: "transparent", cursor: "pointer",
              color: tokens.ink[4], fontSize: 12, padding: "2px 4px", lineHeight: 1,
              fontFamily: FONT,
            }}
            onMouseEnter={e => { e.currentTarget.style.color = GOLD; }}
            onMouseLeave={e => { e.currentTarget.style.color = tokens.ink[4]; }}
          >{rightOpen ? "▸" : "◂"}</button>
        </div>
        {rightOpen && (
          <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column" }}>
            <div style={{ padding: "12px 14px 14px", flex: 1 }}>
              <BlockInspector
                block={selectedBlock}
                onUpdate={updateSelectedBlock}
                menuCourses={menuCourses}
                wines={wines}
                cocktails={cocktails}
                spirits={spirits}
                beers={beers}
              />
            </div>
            <LayoutStylesPanel
              layoutStyles={layoutStyles}
              onUpdateLayoutStyles={onUpdateLayoutStyles}
              open={layoutStylesOpen}
              onToggle={() => setLayoutStylesOpen(v => !v)}
            />
          </div>
        )}
      </aside>

      {/* Block picker modal */}
      {pickerTarget && (
        <BlockPickerModal
          onPick={pickBlock}
          onClose={() => setPickerTarget(null)}
          menuCourses={menuCourses}
          blockMeta={editingTicketLayout ? KT_BLOCK_META : BLOCK_META}
          blockGroups={editingTicketLayout ? KT_BLOCK_GROUPS : BLOCK_GROUPS}
        />
      )}
      {/* Rebuild guard. REBUILD reads like it fills the layout in from the
          courses; it does the opposite — a blank scaffold with every dish
          slot emptied, written straight through to the store. */}
      {confirmRebuild && (
        <ConfirmDialog
          danger
          label={editingTicketLayout ? "[RESET TICKET LAYOUT]" : "[RESET TO BLANK LAYOUT]"}
          confirmLabel={editingTicketLayout ? "RESET LAYOUT" : "RESET TO BLANK"}
          body={rebuildConfirmBody}
          reassurance={rebuildConfirmReassurance}
          onCancel={() => setConfirmRebuild(false)}
          onConfirm={() => { setConfirmRebuild(false); applyRebuild(); }}
        />
      )}
      </div>{/* end three-panel */}
    </div>
  );
}
