# Eyes Down

Cheat on three exams without getting caught. Every way to cheat is one held thumb: the room goes out of sight while it is down, what it is worth grows, and it only counts if you let go before you are seen. Under two minutes, and a GPA at the end. A solo game (`RUNS.md`): how a run is dealt, checked and ranked is there, and this doc is the game itself.

It ships behind its registry entry (`exam`, `cadence: 'arcade'`) and is off until an operator turns it on.

**Related:** ADR-0048, ADR-0060, `RUNS.md`, `MOMENTS.md` §5.6, `LEADERBOARDS.md`, `FRONTEND.md` §9b-3
**Code:** `packages/core/src/exam/index.ts` (every rule and number), `exam/questions.ts` (what the papers ask), `apps/web/src/platform/exam.tsx` (the page), `exam-scene.ts` (the hall, in three.js, on `toon.ts`).

## 1. Three ways to cheat

Each is a **dive**: hold, and the view drops to what you are doing. You cannot see who is looking, only the shadow that falls on the desk: a dim one when somebody is about to look or listen, a red one when you are seen. Letting go always brings your eyes up.

| | Hold, and | Worth | What goes wrong |
|---|---|---|---|
| **Peek** (left or right) | let go while your neighbor's arm is off their answers | 2, or 4 in the middle third of that moment | They cover up again, and for longer after they were read from |
| **Film** | keep the phone on the line as it slides | Each shot is worth one more than the last, up to 5. Nothing is kept until the phone is down | The longer it is out, the more there is to lose |
| **Note** | drag to a friend in front and let go | 8, when the answer comes back and is picked up within five seconds | The hand shakes the longer it aims. One on the floor is heard. One that lands in front of somebody is taken |

A dive still counts if it ends within 9 ticks (a third of a second) of being seen. After that its points are gone.

An answer can also be tapped honestly, for 1. It is dull, it is safe under any eyes, and it takes suspicion down, because it looks like work. Four choices, one right, and a wrong one costs time.

**In the last eight seconds of a paper everything counts double.**

## 2. Being looked at

The professor is at the front, a TA walks the rows, and the ones beside you look up now and then. Each has a cone on the floor that is exactly what they can see, and everybody stirs before they look.

**Suspicion rises only while a thumb is down, or an answer lies on the desk, inside somebody's cone.** It falls with eyes up.

When it is full they come over, and it is **the straight face**: four seconds with the professor's nose in the camera and a laugh pulling one way and then the other. Lean against it. Keep it, and they go away, worth 5. Lose it, or need it a third time in one paper, and the paper is taken. The run is over with the GPA it had.

## 3. The papers

| Paper | Seconds | Points for a 4.00 | A freshman learns |
|---|---|---|---|
| Quiz | 25 | 26 | Peek |
| Midterm | 32 | 38 | Film, and a TA |
| Final | 40 | 56 | Note, and both neighbors look up |

A year above freshman has all three ways from the first paper and asks for more points: 8, 8 and 14.

Grades have no ceiling: points past the target are extra credit, so a GPA can pass 4.00. It is over all three papers, and one never handed in is a zero. Scores are kept in hundredths (`370`) and written as a GPA (`3.70`): `platform.scoreText` is the one place that does it.

A run of more than zero on the day's exam leaves "@ana got a 3.70 and learned nothing." in the feed for others to beat.

## 4. Four years

Each year is a harder room with somebody new in it, and pays more.

| Year | Who is new |
|---|---|
| Freshman | A professor who looks away a lot |
| Sophomore | One who turns straight back round |
| Junior | A TA with big ears, who sees nothing and hears a shutter or a dropped note inside the ring round them |
| Senior | One who reads a newspaper and does not, and a second TA |

## 5. Why go again

- **In the next minute.** Again is one press. The end of a run says what it earned and how far the next upgrade is, and a lost run earns too.
- **Tomorrow.** **Today's exam** is the same for everybody on a campus, in a room the day picks, with one cough and one favor from each friend and nothing of your own. Only this one is on the boards (ADR-0060).
- **This month.** **Play** is the year you are in, with your bookbag. It earns credits: 4 for turning up, and `GPA in hundredths × (3 + years) / 30`, where freshman is zero.

| Bookbag | Levels cost | What it does |
|---|---|---|
| Next year | 60, 150, 300 | The harder room, which pays more |
| Better camera | 30, 80, 160 | A shot takes 3 ticks less, from 26 |
| Good friends | 40, 110 | Tap one in front and they block the view for three seconds, once a paper and then twice. Two at once, and the professor stands up and sees over everybody |
| Fake cough | 50, 130 | Everybody looks the wrong way for two and a half seconds. It works in a dive |
| Poker face | 40, 120 | The laugh pulls less |

Credits are earned in this game and spent in it. Nothing in the bookbag is sold, for money or tickets, and nothing is random (ADR-0015, ADR-0060). A loss leads to no shop (ADR-0047): what it offers is the upgrade its own credits already cover.

## 6. The questions

They are hard on purpose, and every one has a true answer: a list of facts written for this game, from no real exam, course or school. Nobody gets one twice in a run before they have all been asked.

What the player does is a cartoon of cheating. The game gives no method that would work in a real room, names no course, professor or school, and says nothing about the player beyond the joke.

## 7. The page

- **Lobby:** the hall with somebody else's exam in it, the two ways in, the bookbag and today's top five.
- **The first play:** the first time somebody presses a key to play, they get a practice round before it (`exam-lesson.ts`, [FRONTEND.md](FRONTEND.md) §9b-4): hold Peek, let go when the arm moves, do it again, let go when the desk goes red, and tap an answer. It is the start of one freshman's quiz on the real rules, with the clock held at ten seconds gone and the suspicion held short of full, so it cannot be lost. Nothing of it is sent. Its last key, or Skip, starts the exam that was asked for. The "?" on the hall plays it again.
- **An exam:** the hall on top with the paper, its grade so far, the clock and how sure they are of you; your paper under it, and the four keys at the bottom under the thumbs. On a wide screen the paper is beside the hall. Each way to cheat has one line that says what to do, until it has worked once.
- **The end:** the GPA, the three grades, who saw what for a player who was caught, and either the place today or the credits.

Keys, for a desktop: hold A or D to peek left or right, S to film and W for a note, with the arrows to follow the line, aim, and keep a straight face. 1 to 4 answer, E picks up a note, Q coughs, Z, X and C ask a friend, Enter goes on. Nothing has to be held: with a cheat's own button focused, Enter or Space starts it and the next press ends it. The cough button stays up during a cheat, for the other thumb.

With reduced motion on, the lobby is one held moment, and nothing pulses, shakes or slides. In an exam people still walk and turn, because that is the game. A page that loses the player's attention (a call, another tab) brings their eyes up and stops the clock.

## 8. Tests

- `apps/api/src/platform/exam-rules.test.ts`: every number above, each year's professor, and a hundred seeds replayed to the same state with five different bookbags. It also holds the balance: cheating well beats honesty, never letting go is caught, and guessing fails.
- `apps/api/src/__tests__/platform-runs.integration.test.ts`: the day's exam from deal to board to the feed, and a run with a bookbag that pays and is ranked nowhere.
- `apps/web/src/platform/exam.test.tsx`: the lobby a visitor, a student and a closed game get, and what the page says.
- `apps/web/src/platform/first-play.test.ts`: the practice round, finished by somebody who does what each line says and never lost by somebody who only reads.
- `scripts/e2e-exam.mjs`, walked by `scripts/e2e-platform.mjs`: somebody new is taught, goes on to a real quiz and leaves it on purpose; a visitor sits three exams by thumb and is caught in the next run; a student plays by keyboard, the server comes to the same GPA, and credits buy the next year. Every screen fits from 320 wide to a desktop. It plays the same run beside the page, so the page is checked against the rules and not against itself.
- `scripts/e2e-exam.test.mjs`: that walk's own player with no browser, against a page made of the rules and of the page's way with keys. It never presses a key it is still holding, which a page takes for a repeat and not a press, and the page's run ends with the walk's, to the same state, on every seed tried: the player that loses on purpose on 400 seeds with three bookbags (a straight face nobody is keeping holds by luck on a few, and the run goes on), and the rules' own player on 60.
- The look check photographs the first play at its start, after the first answer and at its end, and a peek, a mark, a film, a friend's answer, the straight face and being caught, on a phone and a desktop. The run is the same to the tick and the hall is stopped first, so the hall itself is compared too.

What these cannot say is whether it is fun. That takes people on phones.
