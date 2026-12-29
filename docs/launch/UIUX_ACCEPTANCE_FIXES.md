# UI/UX coordinator acceptance fixes — 2026-12-30

Branch `feat/uiux-simplify`, integrated base `33e72ad`. The existing 09/tidy v2
merge remains intact. These follow-up changes contain no SQL or manifest edits.

Wallet source bookings, merged shared cards and standalone shared items now
occupy one `航班、住宿與交通` section. Source identity still uses trip/kind/source;
empty trips do not render an empty expanded section. The N>0 tidy entry sits
immediately above bookings. Unavailable shared reads retain source bookings.
Page-contained MatesPanel content uses the hero gutter; mates/activity pages
retain explicit bottom-tab/safe-area padding. Existing styles and three themes
remain in use.

Activity rows retain source/time/actor and CAS-gated undo. Unchanged fields are
omitted, including empty-equivalent summary values; clearing a field is shown.
Creation/share use compact name/route/dates/status/assignee summaries. Counts
reflect grouped operations. Preview loading uses actual initial fetching;
zero rows leave no loading/entry, and errors retain retry. Screenshot readiness
also waits for the preview to settle.

Fresh acceptance evidence is in
`/home/frank/trip-record-handoffs/uiux-simplify/run-20261230`:

- Typecheck passes; lint has 0 errors and 5 existing image warnings.
- `npm test`: 117 isolated test files pass, 0 fail/skip; direct Panel tests: 11.
- Responsive/theme matrix: 12 cases, 22 pages each (264); two wallet fixtures,
  hero gutters, source uniqueness, section placement and bottom clearance.
- Deep flows: 390x844 and 1440x900; actual u writes, claim/status/undo,
  standalone booking placement, private visibility and retry/identity checks.
- Dedicated tidy: cancel leaves 0; token-only confirm creates 3, exact receipt,
  entry hidden across reload; claim then More/activity/undo clears assignee.
- 46 after PNGs (40 baseline names plus 6 focused region shots), 10 compare
  JPGs and 16 updated measurement/UI_AUDIT rows. Baseline is unchanged.

Interrupted developer-chunk runs are excluded. An early desktop-only bottom
clearance assertion incorrectly measured the hidden nav's zero rectangle;
only the test was corrected, and desktop cases were rerun. Retained historical
home-refresh/invitation records are identified in VALIDATION.json.
The earlier PG17/09 upgrade verification is documented separately in
[UIUX_SUMMARY_INTEGRATION.md](UIUX_SUMMARY_INTEGRATION.md).

Deploy **09 SQL, then app**. Roll back **app first, then 09 rollback SQL**.
No deployment or push occurred. Final reset restores A=3 pending/0 shared,
B=3 shared/3 participants; u remains on 3300 with today 2035-01-10.
