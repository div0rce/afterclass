# ADR-0069: Ride Share: We Arrange the Meetup, and Sell No Ride

- **Status:** **Accepted** · **Date:** 2027-01 · **Deciders:** Product owner (Rides tab, 2027-01-02) · **Linked docs:** ADR-0015, ADR-0050, `docs/RIDES.md`, `docs/PRIVACY.md`, `docs/TERMS.md`, `docs/NON_GOALS.md`

## 1. Context

Students asked for a way to share rides, and the owner asked for it beside the campus buses in one Rides tab, with student drivers and a disclaimer.

Sharing a ride puts strangers in a car. New Jersey regulates companies that sell rides, and leaves alone a driver who takes others along on a trip they were making anyway. Ordinary car insurance often covers the second and excludes the first. The product also has no chat and no direct messages, which is how most ride boards work.

## 2. Decision

1. **We arrange a meetup.** No fare, no fee, no payment in the app, no pay for driving. In an Uber, Uber is the ride company.
2. **A student driver shares gas and no more.** The app works out the share, the driver always pays one too, and it is rounded down. Two drives a day and none at night, so it never looks like a job.
3. **A driver says yes to four things, and a rider to a warning each time.** Each yes is stored with the number of the wording it was for.
4. **Places and spots come from a list.** No typed address, and no start at a home.
5. **Nothing about a ride is shown to a player who can't join one.** A verified phone and 18 or older first. Until then, counts.
6. **The car is for people in the ride.** Color, model and plate reach nobody who only asked.
7. **No chat.** A number to match on, "I'm here" and two ways to say late do the job.
8. **A report takes the player out of rides at once,** and staff can put them back.
9. **Turning up is counted.** Two missed rides in 30 days is a pause.
10. **Two switches, both off.** Student drivers can stay off while Ubers run.

## 3. Consequences

+ A ride needs one other person, and the page can say so honestly when there is none.
+ A leak of the page tells nobody where a student lives.
− A group that needs to say something else has no way to do it here.
− Gas without tolls is less than a New York trip costs a driver.
− A disclaimer does not decide whether a driver's insurer pays. That risk stays, and is written where a rider reads it.
− With no text provider live, nobody can be verified and nobody can join.

## 4. Alternatives Considered

- **Take payment in the app:** rejected. Money for a ride through us is what a ride company does.
- **Let drivers set a price:** rejected, for the same reason, and because their insurance likely stops there.
- **A board with a note on each ride:** rejected. A note is a chat and an address box.
- **Check licenses and insurance:** not now. It means holding documents, and a check done badly promises more than none.
- **Women only rides:** not now. We don't ask for a gender outside Valentine, and a label anyone can pick protects nobody. Friends and crew is the filter that holds.

## 5. Affected Docs / Contracts

New `@quad/core` module `rides` and `@quad/config/rides`. Migration `20270323090000_ride_share`, additive: `rides`, `ride_seats`, `ride_drivers`, `ride_reports`. Routes under `/api/v1/rides`. Inbox kinds `ride.*`. Campus parts `rides` and `drivers`. `RIDES.md`, `API.md`, `DATABASE.md`, `MODERATION.md`, `PRIVACY.md`, `/privacy`, `TERMS.md`, `/terms`.

## 6. When to Revisit

- A lawyer or an insurer says something that changes what a driver or rider should be told.
- Another state's campus: the insurance words are New Jersey's.
- Drivers are asked for tolls.

## Document Control

- **Path:** `docs/adr/0069-ride-share.md` · **Acceptance:** ☑ both parts are off by default and answer 404 ☑ a player who only asked is never sent the car or the number ☑ a driver's share is never less than a rider's (`rides-rules.test.ts`, `platform-rides.integration.test.ts`).
