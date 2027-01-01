# Eyes Down

Cheat on four exams without getting caught. Hold a thing out to copy from it, and let go before anybody looks. One thumb, about three minutes, and a GPA at the end. A solo game (`RUNS.md`): how a run is dealt, checked and ranked is there, and this doc is the game itself.

It ships behind its registry entry (`exam`, `cadence: 'arcade'`) and is off until an operator turns it on.

**Related:** ADR-0048, `RUNS.md`, `MOMENTS.md` §5.6, `LEADERBOARDS.md`, `FRONTEND.md` §9b-3
**Code:** `packages/core/src/exam/index.ts` (every rule and number), `exam/questions.ts` (what the papers ask), `apps/web/src/platform/exam.tsx` (the page), `exam-scene.ts` (the hall, in three.js, on `toon.ts`).

## 1. Being looked at

The professor is at the front, TAs walk the rows, and somebody sits on each side. Each of them has a cone on the floor that is exactly what they can see. The professor also reads and looks away. The ones beside you lift their heads, with a mark over them, two thirds of a second before they look.

**Holding something while you are inside a cone always raises suspicion. Holding it outside one never does, and neither does an empty hand.** Suspicion falls while nothing is out. When it is full, the paper is taken and the run is over, with the GPA the player had.

## 2. The exams

Each is ten questions in 75 seconds, and brings one new thing.

| Exam | You brought | What is different | TAs | Who looks up beside you |
|---|---|---|---|---|
| Quiz | a calculator | Allowed on the desk, so a look costs little. After a second of being watched it costs more than four times as much | 1 | one |
| Midterm | a cheat sheet | Faster. It costs a lot in any look, and is in sight for a moment after you let go | 1 | both |
| Midterm 2 | both | Some questions want both. Both out at once costs double | 2 | both |
| Final | your phone | Put it over the box on the paper and hold it still for two seconds: one picture answers two questions. A third of a second in a cone is the end | 2 | both |

In the final three classmates sit in front. Tap one and they lean over, which blocks the cones coming from that side for three seconds. Each does it twice. Two at once, and the professor stands up and looks straight at you, over everybody.

**Cheating compounds.** A question has four choices. The more of a paper was cheated, the more wrong choices the next one has, up to eight.

## 3. The questions

Any answer can be tapped honestly. They are hard on purpose, and every one has a true answer: a list of facts, and sums made up fresh for each run. They were written for this game and come from no real exam, course or school. Nobody gets the same fact twice in a run.

What the player does is a cartoon of cheating. The game gives no method that would work in a real room, names no course, professor or school, and says nothing about the player beyond the joke.

## 4. Marks

| Right out of ten | 10 | 9 | 8 | 7 | 6 | fewer |
|---|---|---|---|---|---|---|
| Grade | A | A- | B | C | D | F |
| Points | 4.00 | 3.70 | 3.00 | 2.00 | 1.00 | 0 |

The GPA is over all four exams. One that was never sat is a zero, so getting caught in the final still keeps what the first three earned. Scores are kept in hundredths (`370`) and always written as a GPA (`3.70`): `platform.scoreText` is the one place that does it.

A run of more than zero leaves "@ana got a 3.70 and learned nothing." in the feed for others to beat.

## 5. Learned by playing

There is no rules page and no how-to. Each exam says what you brought, and then one line stands on the key that holds it until it has worked once: "Hold to cheat", "Hold. Hide it from every cone", "Hold, drag to the box, keep still". When somebody is looking and something is out, the key turns red and says "Let go!". The classmates say what they are for until one has been asked.

## 6. The page

- **Lobby:** the hall with somebody else's exam in it, one key, the player's best and today's top five.
- **An exam:** the hall on top with the clock, which exam it is and how sure they are of you; the paper under it, with a box for each question; and the thing to hold at the bottom, under the thumb. On a wide screen the paper is beside the hall.
- **A mark:** the letter, how much of it was cheated, and how many choices the next exam has for it. It moves on by itself, or with one tap.
- **The end:** the GPA, all four grades, where it stands today, and who saw what for a player who was caught. Its big key plays again. Nothing here leads to a shop (ADR-0047).

Keys, for a desktop: Space holds what the question wants, A and S hold the left and the right thing, the arrows move the phone, 1 to 8 answer, Q, W and E ask a classmate, Enter goes on. For somebody who cannot hold a key down, Enter on the thing itself takes it out and puts it away.

With reduced motion on, the lobby is one held moment, and nothing pulses, shakes or slides. In an exam people still walk and turn, because that is the game, but they do it without a bob or a glide: everyone is drawn where the rules have them. The edge of the hall turns red when somebody is looking, never the whole screen.

A page that loses the player's attention (a call, another tab) puts everything away and stops the clock.

## 7. Tests

- `apps/api/src/platform/exam-rules.test.ts`: every number above, suspicion inside and outside a cone for thousands of positions, and a hundred seeds replayed to the same state.
- `apps/api/src/__tests__/platform-runs.integration.test.ts`: a run from deal to board to the feed.
- `apps/web/src/platform/exam.test.tsx`: the lobby a visitor, a student and a closed game get, and what the last screen says.
- `scripts/e2e-exam.mjs`, walked by `scripts/e2e-platform.mjs`: a visitor sits all four exams by thumb and is caught in the next run, a student plays by keyboard and the server comes to the same GPA, and every screen fits from 320 wide to a desktop. It plays the same run beside the page, so the page is checked against the rules and not against itself.
- The look check photographs the quiz with somebody looking, a mark, the second midterm, the final and being caught, on a phone and a desktop. The run is the same to the tick and the hall is stopped first, so the hall itself is compared too.
