# Ride Share

Students going to the same place find each other and split the ride. It is the second half of the Rides tab, beside the campus buses. Two kinds of ride:

- **Uber:** two to four students meet on campus and one of them books it in Uber. Uber shows the price. They settle up between themselves.
- **Student driver:** a student who is already going takes up to four others for a share of the gas.

Afterclass arranges the meetup. It sells no ride, takes no money, pays nobody for driving and never sets a price above the gas. The choices are in [ADR-0069](adr/0069-ride-share.md).

Two switches in the games file, both off until an operator turns them on: `rides`, and `drivers` for student drivers. Off, `rides` answers 404 and its page says it isn't open. With only `drivers` off there are Ubers and no student drives, and a drive already posted is seen only by the people in it.

Code: `packages/core/src/rides/index.ts` (the rules), `packages/config/src/rides.ts` (places and spots), `packages/db/src/platform/rides.ts`, `apps/api/src/platform/rides.ts`, and the page at `/rides/share`.

## 1. Who can use it

A player whose phone is verified and who has said they are 18 or older. It is asked again on every write. Until then the page shows how many rides go to each place and nothing about any of them: where somebody will be standing at 6 AM is not for a stranger to read.

Blocked players never see each other's rides, either way round.

## 2. Where rides go, and where they start

Places and meeting spots are a short list for each campus in `packages/config/src/rides.ts`. Rutgers has Newark Airport, the New Brunswick train station and New York, and its five student centers. There is no typed address anywhere, so nobody's home can end up in a ride. A campus with no list has no ride share.

## 3. The rules of a ride

| Rule | Value |
| --- | --- |
| People in it | Uber 2 to 4, student driver 2 to 5 with the driver |
| How far ahead | 30 minutes to 90 days |
| Two rides at once | Not within two hours of each other |
| Posts for one campus day | 3 Ubers, 2 drives |
| Student driving hours | Leaves between 5 AM and 11 PM |
| "I'm here" | From 30 minutes before until an hour after |
| The group can go | Everybody is here, or it is 5 minutes past and two are |
| Running late | 5 or 10 minutes, one tap |
| Nobody else two hours before | The page says so and points to the train |

Joining an Uber is one tap. A student driver is asked, and says yes or no. When the one who posted an Uber leaves, it passes to the next person; when a driver leaves, the ride is off and everybody in it is told.

**Meeting.** Everybody in a ride has the same two digit number on their phone, and no other live ride at that spot has it. A student driver's car color, model and plate are sent only to people who are in the ride.

**Turning up.** A card shows how many rides a player turned up for. Missing two that others turned up for within 30 days stops a player posting or joining until the older one is 30 days back.

**No messages.** There is no chat and no note ([NON_GOALS.md](NON_GOALS.md), `NG-CHAT`, `NG-DM`). The only typed words are a car's model and plate. Both are checked for shape, and the model goes through the word filter.

## 4. Student drivers

A driver says yes to four things, one tap each, before their first ride and again every 120 days:

1. I have a valid license, and my car is registered and insured.
2. My policy is New Jersey's Standard one or better, not Basic.
3. I asked my insurer. It allows sharing gas with riders I meet in an app.
4. I'm going there anyway, and I'll take only the gas money the app shows.

A rider says yes to a warning each time they ask a driver for a seat:

> A student is driving, not Afterclass. We don't check their driving, car or insurance. Their insurance may not cover you. You're choosing to ride with them.

The wording has a number (`WORDS`). What somebody said yes to is stored with it, so a yes never covers words that changed later. Changing a word without raising the number fails `rides-rules.test.ts`.

**The gas.** Miles by road from campus times 22.5 cents, split by everybody in the car with the driver, rounded down. The driver always pays a share, so nobody can come out ahead. Tolls are left out. The app shows the number and never moves the money.

A driver picks who can ask: friends and crew, or the whole campus.

**What this can't do.** A disclaimer makes the risk plain. It does not make an insurer pay, and nobody at Afterclass checks a license, a car or a policy. Before `drivers` is turned on, the owner decides with that in view.

## 5. Notifications

Kinds `ride.asked`, `ride.yes`, `ride.no`, `ride.joined`, `ride.left`, `ride.cancelled` and `ride.late` go to the inbox and open `/rides/share` (`packages/core/src/platform/inbox.ts`). Nothing goes out by email.

## 6. Reports

Anyone in a ride can report somebody else in it. That files a player report ([MODERATION.md](MODERATION.md) §6), blocks the player for the reporter, and keeps the reported player out of rides until staff settle it. Dismissed, they are back in. Upheld, they stay out.

## 7. What is kept

| What | How long |
| --- | --- |
| A driver's car | 30 days after the ride |
| The ride, and who was in it | 180 days after it |
| What a driver said yes to, and when | Kept, as the record of it |
| Ride reports | Kept with moderation records |

`createRidesSweep` deletes the first two once an hour, with the switches on or off. Deleting an account takes the player out of every ride first: an Uber still to leave passes on, a drive is called off, and the others are told (`departRides`).

## 8. Before it is turned on

- A text provider has to be live, since a verified phone is needed.
- The places' miles are checked against a map.
- `drivers` waits for the owner's own yes, apart from `rides`.
