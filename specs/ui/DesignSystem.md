# UI Component Spec: `Design system (tokens + primitives)`

> Reminders: **no business logic in React components** (orchestrate only) · **`DC2` only, never `DC3`** · types from `@quad/core`/`@quad/ui` · **stop, don't guess** on contract changes. Conforms to `FRONTEND.md`.

- **Status:** `ready` · **Owner lane:** Frontend · **Linked docs:** `FRONTEND.md`, `RENDERING.md`, `CODE_QUALITY.md`

## 1. Component Purpose · Scope · Non-goals

The **visual language** Quad's own screens are skinned in: pixel content inside Afterclass frames (`docs/DESIGN.md` §7). The field is the Afterclass night, panels are decks, shadows are flat and hard (no blur) and fall down and to the right, main buttons are chunky keys that press down, and one accent is derived from the tenant. What stays Quad's own is the pixel: the pixel face for its name, numbers and keys, square swatches, crisp one-pixel art. It is realized as a **token layer + a set of presentational primitives** that every Quad screen composes from, so no screen re-invents colours, type, borders, or shadows.

**Scope:** the design tokens, the type scale, and the reusable `.quad-*` primitive classes + the thin React wrappers (`AppBar`, `PixelLogo`, `GameBack`, `GameMe`) that consume them. **Non-goals:** no business decisions, no data fetching, no direct API/WS ownership — these are pure presentation.

**Where it lives (resolution of `FRONTEND.md` §19 "design-system tokens"):**

- **Tokens + `.quad-*` primitive classes:** `apps/web/src/app/globals.css` (`:root` for the neutral, tenant-independent scale; `body` for the accent derivation).
- **React primitives:** `apps/web/src/components/ui/` (`app-bar.tsx`, `pixel-logo.tsx`) and `apps/web/src/components/game-bar.tsx` (the way back to the arcade and the player's corner).
- **The game screen's own parts** (table, tray, HUD, swatches, sheets) are `.quad-game*` and friends in `apps/web/src/canvas/game.css`, built from the same tokens.
- **Promotion to `@quad/ui` is deferred.** `@quad/ui` is currently an empty skeleton with no consumers; the tokens/primitives stay **app-local** until a dedicated change first extracts shared components across apps. Keeping them app-local avoids cross-package `transpilePackages` plumbing the visual layer does not yet need (`CODE_QUALITY` no-scope-creep).

## 2. Props / Contracts

**Tokens (CSS custom properties).**

- The night, with the same values `.ac-root` holds in `platform/platform.css`: `--field` `#0b0e24` (the page), `--surface` `#141838` and `--surface-2` `#1e2456` (decks), `--edge` `#2a3070` (lines), `--pit` `#05071a` (every hard shadow), `--canvas-well` `#f4f4f4` (an unpainted board).
- Type on the night: `--text` `#f7f4ea`, `--text-soft`, `--muted` `#a3a8c8`, `--faint`; `--lit-ink` `#0b0d1c` is type on a lit key; `--ticket` `#ffd635` is tickets and nothing else.
- Fixed semantic/status colours (NOT tenant-derived), picked to read on the night: `--live-green`, `--live-red`, `--status-blue`, `--status-orange`, `--pumpkin`, `--silver`, `--bronze`.
- Structure: `--border-structural` (3px), `--border-component` (2px), `--radius-key` (12px), `--radius-card` (16px); flat shadows `--shadow-board` (`8px 8px 0 var(--pit)`), `--shadow-card` (`4px 4px 0`), `--shadow-key` (`0 4px 0`, the edge a key presses down onto).
- Type: `--font-pixel` (Press Start 2P, wired via `next/font/google` in `layout.tsx`) for Quad's name, numbers and keys (the `.quad-pixel` class), and `--font-text` (Figtree, the Afterclass text face, from `platform/text-font.ts`) for everything a player reads; `body` uses `--font-text`. Sizes: the pixel face at 10 and 12, the text face at 14 and 16, and 20 for the one figure that leads a panel. `--font-mono` (VT323) stays loaded for one thing, the six digits of a mailed sign-in code on Afterclass (`.ac-input--code`); no Quad screen sets a word in it.

**Tenant accent (the one config-driven token group).** The server injects `--tenant-primary` on `<body>` (from `PublicTenant.themePrimary`; neutral `FALLBACK_PRIMARY` for unknown hosts). The accent is derived from it **in CSS**, declared on `body` so it tracks the injected value:

- `--qa` = `var(--tenant-primary, var(--surface-2))`: a fill that white type reads on (the plate, the Place key, the lit page in the nav)
- `--qa-strong` = `color-mix(in srgb, var(--qa) 55%, #000)`: the edge under an accent key
- `--qa-lit` = `color-mix(in srgb, var(--qa) 62%, #fff)`: the same hue lifted until it reads as type on the night
- `--qa-tint` / `--qa-tint2` = the accent sunk 34% / 16% into a deck

No campus colour is ever hardcoded (`FE-INV-6`, `PRIN-CONFIG-OVER-CODE`). The 32-colour **canvas palette** is separate tenant config in `@quad/config` (`P-CANVAS-4`) — it is data, never CSS custom properties.

**App shell — full-bleed.** Every screen is a full-bleed app screen, not a boxed card: `.quad-page` is a full-viewport flex column so the **app bar spans edge to edge** and content sits on the night below it. The design-board caption `.quad-board-label` is a design-tool artifact and is **not rendered in the app** (`display:none`); the app bar plus each screen's own heading carry context. The **live canvas** is its own full-viewport shell that never scrolls (`.quad-game` in `canvas/game.css`, three arrangements, `FRONTEND.md` §9a).

**The bar.** `.quad-appbar` is laid out like the Afterclass bar: on the left the way back to the arcade (`.quad-back`, a round key) and Quad's name plate (`.quad-plate`, in the accent), then Quad's pages (`.quad-nav`), and on the right the player (`.quad-tix`, tickets in the ticket yellow linked to the shop, and `.quad-me`, the avatar linked to You, or one paper Sign in key). Under 720px the keys keep the first row and the pages take the one under it. The game screen on a phone has no bar: the same three parts float over the table as its HUD.

**Primitive classes (presentation only), in `globals.css`.** `.quad-page` (full-bleed screen), `.quad-panel` (a page's column), `.quad-card` (+`--sm/--card`, a deck with the card shadow), `.quad-empty` + `.quad-empty__board` (a designed empty state: a small board, one line, one key), `.quad-thumb` (a finished picture, 4:3), `.quad-btn` / `.quad-key` (+`--primary/--lg/--small/--lit`, native `:disabled`), `.quad-badge`, `.quad-dot` + `.quad-blink`, `.quad-eyebrow`, `.quad-stat-label`/`.quad-stat-value`, `.quad-appbar` (+`__left/__right/__tenant`), `.quad-nav`/`.quad-navlink` (+`--active`), `.quad-back`, `.quad-plate` (+`__name/__caret`), `.quad-wordmark`, `.quad-logo`, `.quad-live`, `.quad-tix`, `.quad-me`, `.quad-pixel`, `.quad-sr-only`, `.quad-canvas` (`image-rendering: pixelated`). The game screen's own classes (`.quad-game*`, `.quad-hud-btn`, `.quad-swatch`, `.quad-place`, `.quad-frame`, `.quad-marquee`, `.quad-tag*` (a picked pixel's tag), `.quad-mixer*`, `.quad-act` (the line of keys), `.quad-landing` and the sheets) live in `canvas/game.css`. A class is styled by one sheet only (`stylesheets.test.ts`).

**Interaction.** Clickable primitives are keys: `.quad-btn`/`.quad-key`/`.quad-back`/`.quad-hud-btn`/`.quad-place` sit on a hard edge and press down onto it on `:active`; swatches lift on `:hover` and the selected one wears a double ring; nav links brighten on hover; every one shows a 3px paper outline on `:focus-visible`. All via short transitions on transform/shadow/colour, off under `prefers-reduced-motion`, disabled controls excluded.

**React wrappers.** `AppBar({ tenantLabel?, nav?: {label,href,active?}[], right?: ReactNode })` — the way back, then the plate (mark + wordmark, a link to `/`), then the pages, then `right`; `PixelLogo({ size? })`; `GameBack()` — the round key to `/afterclass`, which the server sends to the platform's arcade; `GameMe()` / `GameMeView({ account })` — the player's corner from `GET /api/v1/account` (tickets and avatar when signed in, one Sign in key when not, nothing until the account has answered). `mainNav(active?)` lists Quad's pages: Canvas, Archive, Scores. The arcade is the back key, never a nav item.

## 3. State Ownership

No authoritative state. Tokens are static; the accent is a derived reflection of server-injected tenant config; primitives are stateless presentation. Screens own their own local UI state as before.

## 4. Accessibility Requirements

- Primitives carry no a11y *logic*; each screen keeps its `role`/`aria-*`/labels. Interactive primitives reuse native elements (`<button>`, `<a>`, `<input>`) so focus/keyboard work by default; the segmented toggle marks the active option with `aria-pressed`.
- **Colour is never the only signal:** status uses dot + text, the active nav adds an underline, the active toggle changes fill *and* is `aria-pressed`.
- The blinking dot/marquee animations are decorative and short; reduced-motion handling is a screen-level concern (`FRONTEND.md` §10).
- Contrast: paper-on-night, dim-on-night and white-on-accent meet AA for the chrome; accent used as type on the night is `--qa-lit`, never `--qa`; tenants supplying a low-contrast `--tenant-primary` is a config concern (`MULTI_TENANCY.md`).
- Every key is at least 44px in both directions on a phone, the way back included.

## 5. Performance Expectations

Plain global CSS + inline style objects (no Tailwind/CSS-in-JS/CSS Modules added — matches the existing tree). Fonts are self-hosted at build time via `next/font` (no render-blocking third-party request, no layout shift). `.quad-canvas` preserves `image-rendering: pixelated` (`RENDER-INV-6`); no global `image-rendering` override ships.

## 6. Forbidden Business Logic

None present — tokens/primitives make no validity, cooldown, authority, or membership decisions; the tickets shown in the bar are the server's number, read from the account, and are never computed or kept by the page; role-gated chrome (e.g. the staff links in the moderation bar) is UX, not security (`FE-INV-10`).

## 7. Data / Privacy Exposure

`DC2` only (handles/display names) where primitives surface identity (the player's corner shows the avatar and names the handle to a screen reader; never an email). No `DC3`. **Data-honesty rule:** where the source design shows information with no backing field or endpoint, screens **omit it rather than fabricate** — those gaps are recorded per screen (see the screen specs / `FRONTEND.md` §4 data sources), not invented in the UI.

## 8. Dependencies / Impacts

- **Render seam:** none directly; `.quad-canvas` is the class the canvas surfaces wear.
- **Config:** consumes `--tenant-primary` from the layout's tenant resolution and the palette from `@quad/config`.
- **Security:** primitives render only escaped React children; no `dangerouslySetInnerHTML`.

## 9. Tests Required

`components/game-bar.test.tsx` renders the bar, the way back and the player's corner in each state (waiting, signed out, signed in) and the nav list, covers the moments the corner asks for the account again (`onAccountMoments`), and fails when a Quad page reaches an Afterclass room with a router link instead of a plain one. `stylesheets.test.ts` fails when two sheets style one class and when a sheet reads a variable that nothing sets (a renamed token or a font that is no longer loaded), counting for Quad's sheets only what is set outside `src/platform/`, since Quad's pages are not inside `.ac-root`. In a browser, `scripts/e2e-quad-gameplay.mjs` checks that the tickets in the corner move when the practice round pays and when a pixel lands, `scripts/e2e-layout.mjs` checks every Quad page for fit and for a way back and presses it, and `scripts/e2e-platform.mjs` checks that Quad shows the account's tickets and avatar and that its way back lands on the arcade (`TESTING.md` §5.2, §8a). Build + typecheck gate the token/font wiring.

## 10. Acceptance Criteria · 11. Regression Risks · 12. Stop Conditions

- **Acceptance:** screens compose from these primitives; the accent tracks `--tenant-primary` (no hardcoded campus colour); fonts load build-time; pixel crispness preserved.
- **Regression risks:** aliasing the accent on `:root` instead of `body` would pin it to the fallback; a global `image-rendering` reset would blur the canvas; a night value changed here and not in `.ac-root` (or the other way) would split the two hosts' looks. The first two are guarded against here; the third is why the values are named beside each other in `docs/DESIGN.md` §7.
- **Stop conditions:** a primitive that needs to be shared across apps → stop and promote to `@quad/ui` (update `FRONTEND.md` + this spec); a screen needing a tenant fact not in `PublicTenant` (e.g. accepted email domains) → stop and extend `@quad/config`, do not hardcode.

## Document Control
- **Path:** `specs/ui/DesignSystem.md` · **Depends on:** `FRONTEND.md`, `RENDERING.md`, `CODE_QUALITY.md` · **Acceptance:** ☑ no business logic ☑ a11y defined ☑ DC2-only ☑ state ownership clear ☑ tokens/primitives + accent derivation documented ☑ `@quad/ui` promotion deferral recorded.
