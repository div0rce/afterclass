# Design Rules (every Afterclass page)

These rules decide how a page looks. They come from the owner's design checklist and they apply to every page built or changed from now on. A page that breaks one is not done. The page-by-page structure of `apps/web` is in [FRONTEND.md](FRONTEND.md); this file is about the look.

## 1. Art first

1. Every page leads with a picture, a number or the thing you play with. Words come second. If the first screen is a heading and paragraphs, redo it.
2. One real subject per page, drawn for that page: the crowd on the daily game, the canvas on Quad. No invented dashboards, no stock or generated filler, no abstract gradient shapes.
3. The subject stands on something (a counter, a floor, a tray) and the page has one light direction: hard shadows fall down and to the right.
4. One detail only this product has on every page (the rarity tiles, the campus clock, a dated item).
5. Motion has a job: it shows time passing, a result landing or a thing you can press. It stops under `prefers-reduced-motion`. No scroll effects for their own sake, no custom cursors, no preloaders.

## 2. The Afterclass look

1. A dark room with lit screens: the page is the night color, and color belongs to a game or room. Each room spends exactly one color (`--room`) on its stage, its tab and its main button.
2. Three typefaces, already loaded in `fonts.ts`: the display face for names and numbers, the text face for everything else, the poster face inside artwork only. No other fonts.
3. Artwork is drawn in code as flat shapes with ink outlines, like the covers in `covers.tsx`. Never a purple gradient, a glow behind a headline, glass panels or emoji as icons.
4. Main buttons are chunky keys with a hard shadow that press down. They have hover, pressed, disabled and focus states.

## 3. Words

1. A screen carries one short line that says what to do or what happened. Cut eyebrow labels, numbered section tags, captions and anything that explains how a feature works.
2. No hype words and no em dashes in page copy. Say what the thing is.
3. Numbers are real and come from stored data (ADR-0015). No fake counters, reviews or "live" dots on things that are not live.

## 4. Type, spacing and contrast

1. At most four type sizes on a page. Build hierarchy with weight, color, space and case before adding a size. Steps are far apart: a heading is at least 1.5 times the body size.
2. Big type is set tight (line height under 1, slight negative tracking); small type is not. Body lines stay under about 70 characters.
3. Every gap, padding and size is a multiple of 4. Two gaps are either equal or one is at least twice the other. More space above a heading than below it; a button sits close to the line it acts on.
4. If two things differ, they differ a lot. No near-miss sizes, grays or gaps.
5. Neutrals are tinted toward the night color, never pure gray. An inner corner radius is the outer radius minus the padding.
6. Colors are named by role in CSS variables (`--room`, `--ink`, `--good`, `--bad`, the tile tiers). No one-off hex values in components when a variable exists.

## 5. Finished, not a demo

Each page ships with all of these, checked in a browser at 375 px and 1280 px wide:

1. Its own title, one `h1`, alt text or `aria-hidden` on every image, visible focus, and targets of at least 44 px.
2. Loading, empty, error and signed-out states that look designed. A destructive action asks first.
3. No sideways scroll on a phone, a main action reachable without scrolling, and headings that scale down instead of filling the screen.
4. No console errors, and nothing shipped that the page does not use.
5. Site-wide items every public page relies on: favicon, share image, description, `robots.txt`, sitemap, a real contact address, Privacy and Terms links, a designed 404.

## 6. Before a page is called done

Look at a screenshot and answer: Is the first thing you see a picture or a number? Could this screen belong to any other product? Is there a label or sentence nobody would miss? Are there more than four type sizes? Is any gap not a multiple of 4? If any answer is wrong, fix it before review.

## 7. A game with its own look

A game may keep a design language of its own. Quad is pixels and stays pixels. It still has to read as a room of Afterclass, so every game keeps some things and takes others:

1. **It keeps its subject and its face.** Quad keeps the board, crisp one-pixel art, square swatches, its campus color (`--qa`) and its pixel typeface for its own name, its numbers and its keys.
2. **It takes the room.** The table is the night color, trays and sheets are decks, shadows are hard and fall down and to the right, main buttons are chunky keys that press down, and every sentence is set in the Afterclass text face. A game has no second background theme and no second text face.
3. **It takes the frame.** On a phone the bottom left key is always the way back to the arcade, under the thumb; at a desk it leads the bar at the top. The top right is always the player: tickets in the ticket yellow, linked to the shop, then the player's face, linked to You. Signed out, the same place holds one Sign in key. A game's own menu hangs from its name plate, top left.
4. **Its pictures stand on the table.** A board, a finished picture or a replay is framed with the pit shadow, never laid flat on a flat page.
5. **Its colors are named by role and share the platform's values.** Quad's tokens (`--field`, `--surface`, `--edge`, `--pit`, `--text`, `--muted`, `--ticket`) hold the same values as the night, deck, line, paper, dim and ticket of `.ac-root`. A game spends one color of its own.

Quad's tokens and parts are speced in [`specs/ui/DesignSystem.md`](../specs/ui/DesignSystem.md); the game screen's layout is in [FRONTEND.md](FRONTEND.md) §9a.
