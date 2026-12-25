# Characters

Every player is a small pixel person they can style. The person stands in the player's dorm room, and their face is what the rest of the app shows wherever it shows the player: the top bar, the feed, a scoreboard, a friend, a crew, Quad.

It is our own art, drawn for Afterclass: big round head, small body, one ink line, flat color. It is free, all of it, for everyone, and nothing about it is sold.

Code:
- `packages/core/src/character/`: what can be picked, how it is stored, and how it is put together. It is pure. `parts.ts` there is built, not written (§3).
- `scripts/character/`: the drawings. `scripts/build-character-art.mjs` builds them.
- `apps/api/src/platform/account.ts`: `PUT /account/character`.
- `packages/db/src/platform/accounts.ts`: `User.look`.
- `apps/web/src/platform/character.tsx`: a face, a whole person, a person in a room.
- `apps/web/src/platform/maker.tsx`, `maker-rules.ts`, `character.css`: the maker at `/character` and in first run.

## 1. Who has one

Everyone, from their first second. A player who has not made one is given one of 18 starting people, chosen by their name (`character.called`; capitals do not matter), so it is the same person on every page and every device. Each letter moves on to somebody else, which is what first run shows while the name is typed (`FRONTEND.md` §9b), and a new name later brings a new person until the player makes their own. Nothing is written for them: `User.look` stays null until they save, and `AccountResponse.characterMade` says which it is.

The first run offers the maker as a step with a Skip (`FRONTEND.md` §9b). After that it is one tap from the You page.

## 2. What can be picked

38 things, each from a fixed list (a list that can be left at none has one more option than is counted here):

| Part | Picks |
| --- | --- |
| Skin | 36 tones from very light to very dark, with a close match for each of the ten on the Monk scale |
| Head | 5 shapes, 3 ears, 3 cheeks, 2 amounts of freckles, 11 marks (moles, scars, a birthmark, vitiligo, dimples) |
| Eyes | 13 kinds, 8 colors, 3 spacings, 7 brows, 8 on the face (liner, lids, glitter, a bindi, a tilak) |
| Nose and mouth | 7 noses, 13 mouths, 6 lip colors |
| Hair | 41 styles in 18 colors, 9 beards in the hair's color or their own |
| Worn | 6 glasses, 15 on the head (two hijabs, a head wrap, a turban, a patka, a kippah, a durag, a beanie, caps), 4 earrings, 4 piercings, 3 hearing devices, 8 round the neck |
| Body | 4 builds, 3 heights, a wheelchair, a cane, a white cane, a prosthetic leg on either side |
| Clothes | 13 tops, 6 bottoms, 4 pairs of shoes, each in 18 colors |
| Backdrop | 12 colors, the tile behind the face |

A saved character is a **look**: the digit `1` for this version, then one base 62 digit for each pick in a fixed order (`FIELDS`), 39 characters in all. It fits in a column, a card and an address. The server can check one without knowing what anything looks like (`isLook`): the right length, the right version, every digit inside its list.

- **`CHARACTER-INV-1`** Only a look that `isLook` accepts is ever stored or sent. Anything else in the column reads as "has not made one".
- **`CHARACTER-INV-2`** The lists only grow, and only at the end. An option moved, removed or put in the middle would change people who never touched the maker. `character-rules.test.ts` holds a copy of every released list.
- **`CHARACTER-INV-3`** No pick is limited by another, by gender, or by price. The maker leaves out a part only while it cannot be seen (hair under a hijab, height in a wheelchair), and the pick is kept for when it can.

## 3. The art

Every part is drawn once, as shapes, in `scripts/character/parts.mjs`. The build lays the shapes on two grids: **big** (40 cells across and 54 down, the maker and every face) and **room** (20 by 27, which is the dorm room's own pixel size, so a person is made of the same pixels as the furniture). The few things that must sit exactly in a cell (eyes, cheeks, glasses) are placed by cell on both.

- A part names a role, not a color: `skin`, `hair`, `top`. The palette fills the roles in when a person is drawn, with a darker shade of each worked out from it.
- The ink is one cell wide and one color, `#0b0d1c`, the room's.
- A face is the top 40 rows of the big picture. In a room the person stands on the middle of the tile, lit from the upper left, with their own small shadow.
- The big picture has five **poses**: `stand`, `sit`, `play` (a game controller in both hands), `laugh` and `cheer`, given as `pose` to `character.figure`, `Whole` and `Person`. The head stays in the same columns in all of them. Whoever sits has the seat's top edge at row 46 (`character.SEAT`) and their soles at row 53, tall or short, so one couch fits everybody; a player in a wheelchair keeps their own chair. The room picture only stands.
- To change a drawing: edit `parts.mjs`, run `node scripts/build-character-art.mjs`, commit both. A unit test fails when the built file is not what the drawings make.
- To add an option: put it at the end of its list, in the drawing and in the test's copy of the lists.

## 4. The maker

`/character`, and the same component in first run. The person stands on a stage in their own backdrop color, with the choices on a sheet under them (beside them on a wide screen).

- **13 tabs**: Start, Skin, Hair, Eyes, Face, Beard, Glasses, Headwear, Jewelry, Body, Tops, Bottoms, Backdrop. Start holds the 18 starting people, and is where someone who has not made a character begins; everyone else begins on Hair.
- **Every choice is a picture of you with it on**, cut to the part that matters. Colors are swatches in a row that stays in view. A screen reader hears each one by name, and each group is a set of radio keys, so the arrow keys work.
- **It cannot be got wrong.** Undo goes back a step at a time, up to 60. Shuffle makes a whole person. What has not been saved is kept in the browser until it is, so a closed tab costs nothing.
- **When headwear covers the hair** the Hair tab says so and keeps the color, with a key to Headwear.
- **Save** is the only write: `PUT /api/v1/account/character` with the look. The page shows Done instead when there is nothing to save.
- The person blinks, hops when something changes and cheers when saved. With reduced motion they stand still.

## 5. Share cards

The pictures a link unfurls to (`apps/web/src/og/cards.tsx`) are drawn without asking the API about a player, so they do not know anyone's character. They keep the mark drawn from the name (`apps/web/src/og/mark.ts`) rather than show a face that is not theirs.

## 6. The icons, put away

Before characters a player wore an icon: a cosmetic of kind `avatar`. Those are put away, not deleted.

- The art, the 18 items, who owns which and which one each player had on are all still in the database and the catalog.
- `art.SHELVED_KINDS` lists the kinds that are put away. The shop, the closet, the market, the Workshop and first run leave them out; buying, wearing, listing or drawing one is refused.
- To bring them back, take `avatar` off that list.

Badges are not part of this and did not change.

## 7. What is kept about a person

The 39 characters, and nothing else. A look says what a player chose to look like, not what they look like. It goes on the player card like their name, is read by nothing that ranks, matches, prices or advertises, and is erased with the account.

## 8. Tests

- `apps/api/src/platform/character-rules.test.ts`: the lists only grow, every option draws differently, a look survives the round trip, the poses share one seat and keep the face where it was, the art is what the drawings make.
- `apps/api/src/__tests__/platform-character.integration.test.ts`: everyone has one, only a real one is saved, others see it, the icons are away and still owned.
- `apps/web/src/platform/maker.test.tsx`: every pick has one place in the maker, every option can be told apart in its picture, undo, the unsaved copy.
- `scripts/e2e-platform.mjs` makes a character in first run and changes it on `/character`. The look check photographs every tab.
