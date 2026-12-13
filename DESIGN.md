# EduPulse School and Founder
Design specification for the private 3.2.15 candidate. Use the same component names in Stitch and Figma. The proposed type and motion settings apply to new designs. Existing builds retain their bundled fonts.

## 1. Visual theme and atmosphere
Design for a teacher taking attendance in a busy classroom. Keep the active school, class, date and meeting visible above the register. Give the task more space than its summary. Use density 6/10, layout variation 3/10 and motion 2/10. On sign-in, place the school emblem beside the left-aligned school name, then the role and its required fields. Give Sign in the only filled action.

## 2. Color palette and roles
| Figma variable | Light | Dark | Use |
| --- | --- | --- | --- |
| Surface/Canvas | #F8FAFC | #020617 | Page |
| Surface/Paper | #FFFFFF | #0F172A | Forms and dialogs |
| Text/Primary | #0B1F3A | #F8FAFC | Oxford blue headings and primary text in light mode |
| Text/Secondary | #475569 | #CBD5E1 | Dates, labels and helper text |
| Action/Gold | #D4AF37 | #D4AF37 | Primary action with Oxford blue lettering |
| Focus/Outer | #0B1F3A | #F9E6A7 | 3px focus outline with 2px contrasting inset gap |
| Status/Confirmed | #166534 | #86EFAC | Saved or present |
| Status/Attention | #9F1239 | #FDA4AF | Voided, failed or destructive |

Use gold sparingly. Pair every status color with a word. In print, use dark ink on white and preserve the VOIDED label in monochrome.

## 3. Typography
Use locally bundled Geist for new Latin designs. Set titles at 1.375rem (22px), weight 700, with a 28px line. Use 1rem (16px) body and input text with a 24px line, and 0.875rem (14px) labels with a 20px line. Limit prose to 65ch. Set amounts and receipt identifiers in Geist Mono with tabular figures. Keep Urdu labels in their own right-to-left text runs with a 2em line height. Test enlarged text and mixed-script names.

## 4. Component stylings
- **Receipt/History** uses divided rows with receipt number, date, amount and state. Keep Void separate from Print and Share. Confirm reversal with the amount and receipt number. When verified as voided, suppress all three actions.
- **Receipt/Detail** leads with the school and receipt number. Stack student, class, guardian and payment notes on small screens. Wrap long identifiers. Allow Amount paid and its value to occupy separate lines. Keep certificate PNG controls out of receipt history. Print the document alone with 12mm margins.
- **Attendance/Register** offers Present All, then individual exceptions and a count before saving. Keep morning and afternoon records distinct. Show pending offline changes separately from confirmed saves.
- **Founder/School** keeps the school code beside the name. When no teachers exist, show “No teachers assigned” and an authorized assignment action. Present deletion in a separate confirmation with the school name.
- **Form/Field** places persistent labels above inputs and errors below. Preserve entries after a failed save. Use matching skeleton rows during loading. Distinguish an empty register from a failed load with a short message and Retry.

## 5. Layout principles
Use a 4px spacing unit, 8px action gaps, 16px phone gutters and 12px button corners. Give controls at least 48 × 48px. Use a single task column below 768px. Above it, pair a flexible register with a 20rem (320px) summary when space permits. Cap content at 72rem (1152px). Keep dialogs within the visible keyboard-adjusted viewport with 16px clearance. Scroll inside the dialog. At 480px and below, stack receipt fields and let actions wrap. Keep wide marks tables in their own scroll region.

## 6. Motion and interaction
Use a 120ms press response and 160ms opacity transition on entry. Animate only transform and opacity. Honor reduced motion. Stop progress animation when the view closes. Cancel pending receipt output when the dialog closes or the role changes. Restore focus to the original control when available.

## 7. Anti-patterns and review
Avoid decorative gradients, equal-width dashboard tile walls, emoji controls, unlabeled icon actions, tiny gold text on white and continuous animation. Never represent a pending write as saved.

Review 320px, 360px, 480px and 768px frames with synthetic data, 200% text, long names and the keyboard open. Check both themes and a monochrome print preview. Close a receipt during verification, reopen it and confirm the previous request produces no output.
