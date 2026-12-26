# Trip Record UI redesign guide

Goal: open a trip and see the next step; one tap does something; every action answers.
Behaviour, URLs, permissions, data model, navigation names and the three themes stay as they are.

## Building blocks (use these, do not restyle controls per page)

- `app/ui.css`: tokens and `ui-*` classes. Three themes come from tokens; never hard-code a colour.
- `components/ui`: `Button` (`primary|secondary|soft|ghost|danger`, `icon`, `busy`), `IconButton` (needs `label`), `Card`, `Input`, `Badge`, `Avatar`, `AvatarStack`, `Person`, `Bubble`, `Notice`, `Disclosure`, `EmptyState`, `PageHead`.
- `components/scene`: `Landscape` (destination scenery) and `PlaceArt` (place sticker). `lib/scene.ts` picks them with `sceneFor(city, tripName)` and `placeFor(category, name)`. Real cover photos win; art is the fallback for missing, slow or broken images.
- `components/Modal`: dialog on desktop, bottom sheet on phones, with close button, Escape, focus trap and focus return. `size="wide"` for comparisons.
- `useToast()(message, type, duration, { label: '復原', run })`: only when the change can really be reversed.
- Classes: `ui-page`, `ui-panel`, `ui-section-head`, `ui-tiles`/`ui-tile`, `ui-chips`/`ui-chip`, `ui-segment`, `ui-progress`, `ui-ticket`/`ui-perforation`, `ui-field`, `ui-num`, `ui-muted`, `ui-glass`.
- Icons: `lucide-react`, decorative (`aria-hidden`). No emoji as interface icons (user-chosen group icons stay).

## Rules

1. One filled (primary) button per area. Edit is secondary or an icon button; destructive actions are quiet until the confirm step.
2. Icon plus a short verb. Icon-only controls need a readable label and must be universally known (edit, delete, close, back).
3. Keep times, places, money, errors and risk text visible. Move long explanations into `Disclosure`. Never show raw enum values, UUIDs or English developer labels to the user.
4. Dates read like `12/26（六）`, times like `15:00`. Show a time zone in words only when it differs or matters (`首爾時間`); keep the full zone in a disclosure or title. Money: `KRW 28,500`, `ui-num`, never add different currencies.
5. Tap targets at least 44x44 CSS px. No hover-only, long-press-only or drag-only action; dragging always has a tap alternative.
6. States for every action: pressed, busy (`busy` blocks repeats), success, failure with input kept, offline, no permission, empty with a next step.
7. Votes and footprints may show optimistically and must roll back on failure. Money, official plan, deletion and permissions wait for the server.
8. 120–220 ms transitions, reduced motion respected. No decorative entrance animation.
9. Phone first: one column, 360 px without horizontal page scroll, content clear of the bottom tabs and safe area. Desktop keeps the board and fast editing.
10. Selected state is never colour alone: also `aria-pressed`/`aria-checked`, weight, or a check icon.
11. Tests describe behaviour. If a control changes type (for example a select becomes buttons), update the locator and keep every assertion. Never use `force`, delete an assertion or widen a timeout to get green.
