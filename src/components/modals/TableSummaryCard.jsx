import { waterStyle, extraPairingForSeat, pairingName } from "../../constants/pairings.js";
import { BEV_TYPES } from "../../constants/beverageTypes.js";
import { COUNTRY_NAMES, stripCountryFromRegion, inferCountryFromRegion } from "../../constants/countries.js";
import { restrLabel } from "../../constants/dietary.js";
import { groupDrinks, qtySuffix } from "../../utils/drinkQuantities.js";
import { POUR_MODE_LABEL, POUR_MODE_TITLE, seatPourMode } from "../../utils/pourMode.js";
import { tokens } from "../../styles/tokens.js";
import { shareTag } from "../../utils/seatExtras.js";
import { useIsMobile } from "../../hooks/useIsMobile.js";

const FONT = tokens.font;
const PAIRING_COLOR = { Wine: tokens.text.body, "Non-Alc": tokens.neutral[500], Premium: tokens.neutral[500], "Our Story": tokens.green.text };
const PAIRING_BG = { Wine: tokens.tint.parchment, "Non-Alc": tokens.neutral[50], Premium: tokens.neutral[50], "Our Story": tokens.green.bg };

export default function TableSummaryCard({ table: t, groupLabel, optionalExtras = [], optionalPairings = [] }) {
  const isMobile = useIsMobile(640);
  const label = groupLabel || String(t.id).padStart(2, "0");
  return (
    <div style={{ border: `1px solid ${tokens.neutral[200]}`, borderRadius: 0, overflow: "hidden", marginBottom: 12 }}>
      <div style={{ padding: isMobile ? "10px 12px" : "12px 16px", background: tokens.neutral[50], borderBottom: `1px solid ${tokens.neutral[200]}`, display: "flex", gap: isMobile ? 10 : 14, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ fontFamily: FONT, fontSize: isMobile ? 18 : 22, fontWeight: 300, color: tokens.neutral[900], letterSpacing: 1, lineHeight: 1 }}>{label}</span>
        {t.resName && <span style={{ fontFamily: FONT, fontSize: isMobile ? 13 : 14, fontWeight: 500, color: tokens.neutral[900] }}>{t.resName}</span>}
        {t.arrivedAt && <span style={{ fontFamily: FONT, fontSize: 11, color: tokens.green.text, fontWeight: 500 }}>arr. {t.arrivedAt}</span>}
        {t.menuType && <span style={{ fontFamily: FONT, fontSize: 9, letterSpacing: 1, padding: "3px 8px", border: `1px solid ${tokens.neutral[200]}`, borderRadius: 0, color: tokens.neutral[600], background: tokens.neutral[0] }}>{t.menuType}</span>}
        {t.guests > 0 && <span style={{ fontFamily: FONT, fontSize: 10, color: tokens.neutral[500] }}>{t.guests} guests</span>}
        {t.birthday && <span style={{ fontSize: 14 }}>🎂</span>}
        {t.notes && <span style={{ fontFamily: FONT, fontSize: 10, color: tokens.neutral[500], fontStyle: "italic", marginLeft: isMobile ? 0 : "auto", flexBasis: isMobile ? "100%" : "auto" }}>{t.notes}</span>}
      </div>
      <div style={{ padding: isMobile ? "6px 10px 10px" : "8px 12px 12px" }}>
        {(t.seats || []).map((s) => {
          const ws = waterStyle(s.water);
          const restr = (t.restrictions || []).filter((r) => r.pos === s.id);
          const extras = optionalExtras.filter((d) => (s.extras?.[d.key] || s.extras?.[d.id])?.ordered);
          // One chip per drink with a ×N when the guest took a round of it —
          // five identical "Negroni" chips said the same thing and pushed the
          // rest of the seat's line off the card.
          const bevChips = (list, ts) => groupDrinks(list).map((g) => ({ label: `${g.item.name}${qtySuffix(g.qty)}`, ts }));
          const allBevs = [
            ...bevChips(s.aperitifs, BEV_TYPES.aperitif),
            // Ordered like an aperitif, served inside the menu — the summary
            // and the archive have to count it like every other pour, or the
            // night's drinks read short by however many digestivos went out.
            ...bevChips(s.digestivos, BEV_TYPES.digestivo),
            ...bevChips(s.glasses, BEV_TYPES.wine),
            ...bevChips(s.cocktails, BEV_TYPES.cocktail),
            ...bevChips(s.spirits, BEV_TYPES.spirit),
            ...bevChips(s.beers, BEV_TYPES.beer),
          ];
          return (
            <div key={s.id} style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", padding: "8px 4px", borderBottom: `1px solid ${tokens.neutral[100]}` }}>
              <span style={{ fontFamily: FONT, fontSize: 10, fontWeight: 600, color: restr.length ? tokens.red.text : tokens.neutral[500], minWidth: 28, letterSpacing: 0.5 }}>P{s.id}</span>
              {s.gender && (() => {
                const gs = s.gender === "Mr" ? tokens.gender.male : tokens.gender.female;
                return <span style={{ fontFamily: FONT, fontSize: 9, fontWeight: 700, padding: "1px 5px", border: `1px solid ${gs.border}`, background: gs.bg, color: gs.text }}>{s.gender}</span>;
              })()}
              {s.water !== "—" && <span style={{ fontFamily: FONT, fontSize: 10, padding: "2px 8px", borderRadius: 0, background: ws.bg || tokens.neutral[100], color: tokens.neutral[700], border: `1px solid ${tokens.neutral[200]}` }}>{s.water}</span>}
              {s.pairing && <span style={{ fontFamily: FONT, fontSize: 10, padding: "2px 8px", borderRadius: 0, border: `1px solid ${tokens.neutral[200]}`, color: PAIRING_COLOR[s.pairing] || tokens.neutral[600], background: PAIRING_BG[s.pairing] || tokens.neutral[50] }}>{pairingName(s.pairing)}{shareTag(s.pairingSharedWith) ? ` ${shareTag(s.pairingSharedWith)}` : ""}</span>}
              {/* An unpaired guest drinking by the glass or the bottle — the
                  summary shows it where the pairing would be, so the chair
                  never reads as "ordered nothing". */}
              {seatPourMode(s) && <span title={POUR_MODE_TITLE[seatPourMode(s)]} style={{ fontFamily: FONT, fontSize: 10, padding: "2px 8px", borderRadius: 0, border: `1px solid ${tokens.neutral[500]}`, color: tokens.neutral[700], background: tokens.tint.parchment, fontWeight: 700 }}>{POUR_MODE_LABEL[seatPourMode(s)]}</span>}
              {extras.map((d) => {
                const p = extraPairingForSeat(s, d, optionalPairings);
                const exTag = shareTag((s.extras?.[d.key] || s.extras?.[d.id])?.sharedWith);
                return (
                  <span key={d.key} style={{ fontFamily: FONT, fontSize: 10, padding: "2px 7px", borderRadius: 0, border: `1px solid ${tokens.green.border}`, color: tokens.green.text, background: tokens.green.bg }}>
                    {d.name}{p ? ` · ${p}` : ""}{exTag ? ` ${exTag}` : ""}
                  </span>
                );
              })}
              {allBevs.map((b, i) => (
                <span key={i} style={{ fontFamily: FONT, fontSize: 10, padding: "2px 7px", borderRadius: 0, border: `1px solid ${b.ts.border}`, color: b.ts.color, background: b.ts.bg }}>
                  {b.label}
                </span>
              ))}
              {restr.map((r, i) => (
                <span key={i} style={{ fontFamily: FONT, fontSize: 10, padding: "2px 7px", borderRadius: 0, border: `1px solid ${tokens.red.border}`, color: tokens.red.text, background: tokens.red.bg }}>
                  ⚠ {restrLabel(r.note)}
                </span>
              ))}
            </div>
          );
        })}
      </div>
      {(t.bottleWines || []).length > 0 && (
        <div style={{ padding: "10px 16px 14px", borderTop: `1px solid ${tokens.neutral[100]}`, display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ fontFamily: FONT, fontSize: 8, letterSpacing: 2, color: tokens.neutral[400], textTransform: "uppercase", marginBottom: 2 }}>Bottles</div>
          {/* Two of the same wine is one line reading ×2 — the count is what
              the pass and the bill are after, and it has to survive the trip
              from the sheet's counter to here. */}
          {groupDrinks(t.bottleWines).map(({ key, item: w, qty }) => {
            const rawVintage = String(w?.vintage || "").trim();
            const vintage = rawVintage.match(/^\d{4}$/) ? `'${rawVintage.slice(2)}` : rawVintage;
            const title = [w?.producer, w?.name, vintage].filter(Boolean).join(" ");
            const rawCountry = w?.country || inferCountryFromRegion(w?.region);
            const country = COUNTRY_NAMES[rawCountry] || rawCountry;
            const region = stripCountryFromRegion(w?.region, rawCountry);
            const sub = [region, country].filter(Boolean).join(", ") || w?.notes || "";
            return (
              <div key={key} style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                <span style={{ fontFamily: FONT, fontSize: 12, fontWeight: 700, color: tokens.neutral[900], textTransform: "uppercase", letterSpacing: 0.3 }}>🍾 {title}{qtySuffix(qty)}</span>
                {sub && <span style={{ fontFamily: FONT, fontSize: 11, color: tokens.neutral[500] }}>{sub}</span>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
