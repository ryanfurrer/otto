# Design

[PATTERNS.md](PATTERNS.md) is how Otto's pages are built: page layout, lists, forms,
removing things, toasts, AI buttons and writing. Read it before designing a feature.
[audit-2026-12-16.md](audit-2026-12-16.md) is the first check of every page against it.
[list-rows.md](list-rows.md) proposes one row pattern for every list (FB-85), with a
preview page at `/brand/design-system/list-rows` and screenshots in
[mockups/list-rows/](mockups/list-rows/).

## Mockups

Static HTML pictures of design options, for deciding before building. Open a file in a
browser. Nothing here is used by the app.

- [server-navigation.html](server-navigation.html): three ways to move between servers
  (build order step 2).
- [two-modes.html](two-modes.html): the admin and member modes, the sign-in menu and three
  ways to tell the modes apart (step 5, mocked early so step 2 leaves room for it).
- [step-2-picks.html](step-2-picks.html): the chosen direction. Navigation option A with the
  logo bottom-left (picture only), the switcher's Manage and Member groups with Server Hub
  links, and the mode colors (Server Hubs in Tailwind neutral, manager pages as today, staff
  teal) in dark and light.
