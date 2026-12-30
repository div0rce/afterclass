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

Everyone, from their first second. A player who has not made one is given one of 18 starting people, chosen by their name (`character.called`; capitals do not matter), so it is the same person on every page and every device. Each letter moves on to somebody else, which is what first run shows while the name is typed (`FRONTEND.md` §9b), and a new name later brings a new person until the player makes their own. Nothing is written for them: `User.look` stays null until they save, and `AccountResponse.characterMade` says which it is. That flag and the look beside it come from one read, so an answer given during a save never mixes the old and the new.

The first run offers the maker as a step with a Skip (`FRONTEND.md` §9b). After that it is one tap from the You page.

## 2. What can be picked

39 things, each from a fixed list (a list that can be left at none has one more option than is counted here):

| Part | Picks |
| --- | --- |
| Skin | 36 tones from very light to very dark, with a close match for each of the ten on the Monk scale |
| Head | 5 shapes, 3 ears, 3 cheeks, 2 amounts of freckles, 11 marks (moles, scars, a birthmark, vitiligo, dimples) |
| Eyes | 13 kinds, 8 colors, 3 spacings, 7 brows, 8 on the face (liner, lids, glitter, a bindi, a tilak) |
| Nose and mouth | 7 noses, 13 mouths in 4 places, 6 lip colors |
| Hair | 41 styles in 18 colors, 9 beards in the hair's color or their own |
| Worn | 6 glasses, 15 on the head (two hijabs, a head wrap, a turban, a patka, a kippah, a durag, a beanie, caps), 4 earrings, 4 piercings, 3 hearing devices, 8 round the neck |
| Body | 4 builds, 3 heights, a wheelchair, a cane, a white cane, a prosthetic leg on either side |
| Clothes | 13 tops, 6 bottoms, 4 pairs of shoes, each in 18 colors |
| Backdrop | 12 colors, the tile behind the face |

A saved character is a **look**: the digit `1` for this version, then one base 62 digit for each pick in a fixed order (`FIELDS`). It fits in a column, a card and an address. The server can check one without knowing what anything looks like (`isLook`): the right length, the right version, every digit inside its list.

The first 38 picks are always written, so a look is at least 39 characters. A pick added since (so far one, where the mouth sits) goes on the end, and only when it is not the first of its list. So a look saved before that pick existed still reads, still means the same person, and there is one way to write each person.

- **`CHARACTER-INV-1`** Only a look that `isLook` accepts is ever stored or sent. Anything else in the column reads as "has not made one".
- **`CHARACTER-INV-2`** The lists only grow, and only at the end. An option moved, removed or put in the middle would change people who never touched the maker. `character-rules.test.ts` holds a copy of every released list. A new pick goes on the end of `FIELDS`, and the first option of its list is how everyone looked before it.
- **`CHARACTER-INV-3`** No pick is limited by another, by gender, or by price. The maker leaves out a part only while it cannot be seen (hair under a hijab, height in a wheelchair), and the pick is kept for when it can.

## 3. The art

Every part is drawn once, as shapes, in `scripts/character/parts.mjs`. The build lays the shapes on two grids: **big** (40 cells across and 54 down, the maker and every face) and **room** (20 by 27, which is the dorm room's own pixel size, so a person is made of the same pixels as the furniture). The few things that must sit exactly in a cell (eyes, cheeks, glasses) are placed by cell on both.

- A part names a role, not a color: `skin`, `hair`, `top`. The palette fills the roles in when a person is drawn, with a darker shade of each worked out from it.
- **A nose and a mouth never touch**, with any glasses, whichever two are picked and wherever the mouth is moved: there is always a row of skin between them. When the mouth goes up, the nose, its rings and a mustache go up with it. A lip ring, a mole by the lip and dimples go where the mouth goes. A mouth that is only a line is drawn light on a dark beard, so it can be seen.
- The ink is one cell wide and one color, `#0b0d1c`, the room's.
- A face is the top 40 rows of the big picture. In a room the person stands on the middle of the tile, lit from the upper left; the room draws their shadow (`ROOM.md` §2c).
- The big picture has five **poses**: `stand`, `sit`, `play` (a phone in both hands, held sideways), `laugh` and `cheer`, given as `pose` to `character.figure`, `Whole` and `Person`. The head stays in the same columns in all of them. Whoever sits has the seat's top edge at row 46 (`character.SEAT`) and their soles at row 53, tall or short, so one couch fits everybody; a player in a wheelchair keeps their own chair. The room picture only stands.
- To change a drawing: edit `parts.mjs`, run `node scripts/build-character-art.mjs`, commit both. A unit test fails when the built file is not what the drawings make.
- To add an option: put it at the end of its list, in the drawing and in the test's copy of the lists.

## 4. The maker

`/character`, and the same component in first run. The person stands on a stage in their own backdrop color, with the choices on a sheet under them (beside them on a wide screen).

- **Seven groups, one thing at a time.** The groups are a row of pictures, and the parts of the open one are a row of names under it. Each part has the sheet to itself, so nothing is found by scrolling past something else.

  | Group | Parts |
  | --- | --- |
  | Start | the 18 starting people, and your photo (§4a) |
  | Skin | Tone, Cheeks, Freckles, Marks, Makeup |
  | Face | Shape, Eyes, Brows, Nose, Mouth, Ears |
  | Hair | Hair, Headwear, Beard |
  | Body | Build, Height, Mobility, Hearing |
  | Clothes | Tops, Bottoms, Shoes, Neckwear |
  | Extras | Glasses, Earrings, Piercings, Backdrop |

  Someone who has not made a character begins on Start; everyone else begins on Hair. A group opens on the part it was left on.
- **Two keys move the mouth** up and down, in four places, while Mouth is open, and two bring the eyes closer or wider while Eyes is. They stand on the stage beside the face, so the change is seen where it happens, and each stops at its last step.
- **Every choice is a picture of you with it on**, cut to the part that matters. Colors are swatches in a row that stays in view. A screen reader hears each one by name, and each part is a set of radio keys, so the arrow keys work.
- **It cannot be got wrong.** Undo goes back a step at a time, up to 60. Shuffle makes a whole person. What has not been saved is kept in the browser until it is, so a closed tab costs nothing.
- **When headwear covers the hair** Hair says so and keeps the color, with a key to Headwear.
- **The way out** is a cross at the bottom left on a phone, standing on the sheet's corner, because that is where every way back is (`FRONTEND.md` §9c), and at the top left on a wide screen. First run puts its Skip there. The photo's screens have theirs in the same corner.
- **Save** is the only write: `PUT /api/v1/account/character` with the look. The page shows Done instead when there is nothing to save. The way out works while a save is on its way: the answer then moves nobody, and takes away nothing that was changed since.
- The person blinks, hops when something changes and cheers when saved. With reduced motion they stand still.
- **In the iPhone app** it is the same maker drawn in Swift ([IOS.md](IOS.md) §1c). What it offers is written from this one, and its rules are held to this one's answers.

## 4a. Start from a photo

The first tile of Start is "Your photo". It asks, fits, and offers six people. The one that is picked becomes one step in the maker (Undo takes it back) and Hair opens, because hair is the part a photo says least surely.

1. **The ask** says what happens to the photo before a camera or a file is opened. "Take a photo" opens the phone's own camera (`<input type="file" capture="user">`, so the page itself never has the camera); "Choose one" opens the photo library. A computer shows only "Choose one".
2. **The fit** puts the photo behind an oval. It is dragged, pinched, zoomed with the slider or moved with the arrow keys, and always covers the frame (`selfie-fit.ts`).
3. **The people** wear what was read: the skin tone, the hair color, a beard or glasses if there are any, the color of the top, and headwear if cloth goes all round the face. Each has a different guess at the hair.

- **`CHARACTER-INV-4`** The photo, and everything read off it, stays in the page. It is not sent, stored or logged, not even the reading; it is wiped when it leaves the screen, and only the picks of the person that was tapped are ever saved, by the player's own Save. The same holds in the iPhone app, where the photo stays in the maker's own memory. No other feature may read a photo of a player: not ranking, offers, ads, matching or the staff desk.
- **It reads color, not faces.** `selfie-read.ts` looks at the color of a few places in the oval and at where the hair ends. It does not find, measure or recognise a face, and it never guesses an age, a gender or where anyone is from. There is no model and nothing is downloaded.
- **Nobody has to.** The 18 starting people are beside it, and a photo is asked for nowhere else.
- **No photo of a real person is in this repository**, in a test or anywhere else. The suites use a person painted by `scripts/painted-photo.mjs`.

## 5. Share cards

The pictures a link unfurls to (`apps/web/src/og/cards.tsx`) are drawn without asking the API about a player, so they do not know anyone's character. They keep the mark drawn from the name (`apps/web/src/og/mark.ts`) rather than show a face that is not theirs.

## 6. The icons, put away

Before characters a player wore an icon: a cosmetic of kind `avatar`. Those are put away, not deleted.

- The art, the 18 items, who owns which and which one each player had on are all still in the database and the catalog.
- `art.SHELVED_KINDS` lists the kinds that are put away. The shop, the closet, the market, the Workshop and first run leave them out; buying, wearing, listing or drawing one is refused.
- To bring them back, take `avatar` off that list, which opens the shop, the market, the Workshop and wearing one again. Then decide where an icon shows: the web app draws a player's character wherever it drew their icon (`Avatar` in `apps/web/src/platform/pixels.tsx`), and the closet's icon shelf and first run's free icons are gone from the pages.

Badges are not part of this and did not change.

## 7. What is kept about a person

The look (§2), and nothing else. A look says what a player chose to look like, not what they look like. It goes on the player card like their name, is read by nothing that ranks, matches, prices or advertises, and is erased with the account.

## 8. Tests

- `apps/api/src/platform/character-rules.test.ts`: the lists only grow, every option draws differently, a look survives the round trip, one saved before a pick was added still reads, no nose touches a mouth, the poses share one seat and keep the face where it was, the art is what the drawings make.
- `apps/api/src/__tests__/platform-character.integration.test.ts`: everyone has one, only a real one is saved, others see it, the icons are away and still owned.
- `apps/api/src/platform/account.test.ts`: your own account answers with one look, also while a save lands.
- `apps/web/src/platform/maker.test.tsx`: every pick has one place in the maker, every option can be told apart in its picture, the keys that move the mouth and the eyes, undo, the unsaved copy.
- `apps/web/src/platform/selfie-read.test.ts`: every skin tone and hair color is read back off a painted person, and hair length, curls, beards, glasses and headwear. `selfie-fit.test.ts`: the photo always covers the frame. `selfie.test.ts`: the files that touch the photo have no way to send or keep it.
- `scripts/e2e-platform.mjs` makes a character in first run, changes it on `/character` (the mouth's keys too), and starts one from a painted photo while it watches that nothing is sent or stored. `scripts/e2e-layout.mjs` opens every part at every size, and on a phone held sideways, and under an iPhone's island and home bar, and fails when a name cannot be read, a key lies over the face or another key, the way out is not in its corner, or no option fits under the colors. The look check photographs every part and the photo's screens.
