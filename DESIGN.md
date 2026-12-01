# Design System: EduPulse School & Founder

## 1. Visual Theme & Atmosphere

EduPulse is a practical daily-use school ERP for teachers, accountants, administrators, parents, and the Founder. It should feel dependable, readable, and calm on inexpensive Android devices. Aim for a balanced operational density (6/10), predictable layout (variance 3/10), and restrained motion (2/10). Keep the existing Oxford-blue-and-gold identity and familiar screens. No unrelated redesign or data migration.

## 2. Color Palette & Roles

- **Oxford Ink** (`#0B1F3A`) — brand surfaces, primary actions, navigation contrast.
- **Midnight Depth** (`#07152B`) — dark brand gradient endpoint, not body text on white.
- **Paper Surface** (`#FFFFFF`) — light card and form backgrounds.
- **Slate Canvas** (`#F8FAFC`) — light application background.
- **Slate 900** (`#0F172A`) — accessible primary text.
- **Slate 500** (`#64748B`) — supplementary copy, never critical field instructions at tiny sizes.
- **Heritage Gold** (`#D4AF37`) — the single brand accent for borders, key headings, and visible keyboard focus.
- **Semantic Only** — emerald for confirmed success, amber for pending/attention, rose for errors or destructive actions. These are statuses, not competing brand accents.

Keep dark mode in the same cool slate family. Do not alternate warm and cool neutral grays.

## 3. Typography Rules

- **Display and interface:** Outfit, system-ui fallback; controlled weights 600–800, tight but not cramped headings.
- **Body:** Outfit, system-ui fallback; at least 14 px for information and 16 px for critical form entry where practical, with generous line height.
- **Metadata and identifiers:** device monospace, tabular numbers for money, counts, and dates.
- **No generic serif in the software UI.** The printed certificates and statements may retain formal document-specific type treatment.
- Avoid all-caps paragraphs, huge display headlines, and unreasonably small control labels.

## 4. Component Stylings

- **Primary buttons:** solid Oxford blue, restrained gold border and text; minimum 44 px tap height; subtle 1 px pressed movement, no glow.
- **Secondary buttons:** slate/white surfaces, a clearly visible focus ring, and distinct disabled state.
- **Cards:** rounded 16–20 px with faint Oxford-tinted shadow only where hierarchy requires elevation; prefer rows and dividers for dense records.
- **Inputs:** field label above, helpful hint inside only as a supplement, error message below; 44 px minimum mobile touch height.
- **Navigation:** School thumb-friendly bottom bar; Founder collapsible off-canvas sidebar with a visible menu button and dimmed backdrop.
- **Dialogs:** scrollable within the visible viewport even when the keyboard appears; keep action buttons reachable and support Android Back, Escape, and focus restoration.
- **Loading/sync/empty states:** disclose whether an action is pending, confirmed, or failed; never imply successful network delivery without evidence.
- **Iconography:** cohesive Lucide outline icons, never arbitrary decorative emoji or mismatched icon libraries.

## 5. Layout Principles

- Mobile-first at 320–430 px, and verify 360 px explicitly. Use a single column for long forms and record details on phones.
- Two-column form grids are acceptable from 640 px when they remain readable. Four columns belong on larger screens only.
- Touch targets are 44 x 44 px where feasible; keep attendance P/A/L actions legible and reachable.
- Tables may scroll inside a clearly bounded horizontal container; the whole page must not overflow sideways.
- Preserve long school names, Urdu text, multi-part personal names, and variable-length amounts without clipping action buttons.
- Use `100dvh` (with `100vh` fallback) for viewport-bound panels and mobile dialogs. Respect safe-area insets.
- Keep unrelated privileged Founder controls behind the named school workspace; daily tasks should not require navigating commercial setup panels.
- Print templates are separate: mobile scroll constraints must never truncate receipts, marks cards, or certificates in print.

## 6. Motion & Interaction

- Favor instant navigation and native scrolling. Animate only short `transform` and `opacity` transitions.
- Press feedback should be tactile but quiet; avoid scrolling animations and long reveal sequences.
- Honor `prefers-reduced-motion: reduce` by disabling decorative animation and transitions.
- No perpetual shimmer or pulsing loops on budget phones. Sync updates should be textual and functional.
- Keep JavaScript rerenders, remote fonts, and expensive visual effects to a minimum; performance has priority over novelty.

## 7. Anti-Patterns (Banned)

- No neon gradients, purple glows, oversized generic hero, floating decorative illustrations, or needless 3-column promotional cards.
- No fictitious school/fee/admission data in the UI, and no invented sync success.
- No tiny modal close buttons, unscrollable dialogs, horizontal page spill, or inaccessible icon-only controls.
- No generic marketing phrases ("Elevate", "Seamless", "Next-Gen") in operational forms.
- No extra settings panels on the School home screen, and no mixing The Monotheist personal website branding/content into school records.
- No unnecessary full-screen animations, auto-playing video, fake progress, or dependency-heavy effects.

## 8. Verification Matrix

Check School and Founder at widths 320, 360, 390, 768, and 1280 px; dark mode; landscape; 200% font scale; Android keyboard open; dialogs taller than viewport; TalkBack labels; Back and Escape dismissal; attendance buttons; dense fee tables; no whole-page horizontal scrolling; and low-bandwidth fallback. Use Firebase emulator data only for automated validation; do not mutate live school records for visual tests.
