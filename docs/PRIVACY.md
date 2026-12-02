# Rutgers Quad: Privacy Policy

> **Draft.** Owner: the operator named below. Effective date: **[EFFECTIVE DATE]**.
> Placeholders in **[BRACKETS]** are filled in before launch. Shown to users at `/privacy` (`apps/web/src/app/privacy/page.tsx`); change both together.
> Every claim here must stay true of the running system: change this document in the same change as
> any behaviour it describes.

Rutgers Quad is an independent student project operated by **Moustafa Nasr** (contact:
**moustafa.nasr@rutgers.edu**). It is **not affiliated with Rutgers University**. We are not the university, and
we have no access to your education records.

## 1. What we collect

| Data | Why | Who can see it |
| --- | --- | --- |
| **Your Rutgers email address** | To check you're a Rutgers student and to send sign-in links | Only you and the operator. **Never shown publicly.** |
| **Handle and display name** (you choose them) | Your public identity on Quad | Everyone |
| **Your pixel placements** (position, colour, time) | The canvas itself | Everyone. Attributed to your handle, including the permanent archive and replay |
| **Stats derived from placements** (counts, heatmap, leaderboard rank) | Profiles and leaderboards | Everyone |
| **Your active guild** (name and your contribution to it) | Shown on your profile | Everyone |
| **Friends and other guild details** (friend list, guild pages and membership lists) | Social features | Signed-in members |
| **Reports you file** and moderation actions about your account | Keeping the canvas safe | You (your own reports) and moderators |
| **A session cookie** | Keeping you signed in | Only your browser and our server |
| **Your IP address**, briefly, held in memory or cache | Rate limiting and abuse prevention | Not stored in logs. Held only for the rate-limit window |

We **don't** collect passwords (sign-in is by emailed link), we don't use advertising or tracking
cookies, and we don't run third-party analytics.

Our server logs record each request's method, route pattern, status, timing and community. They don't
record your email, IP address, cookies, or what you typed.

## 2. How we use it

Only to run Quad:

- signing you in;
- showing the canvas and your public profile;
- computing stats and leaderboards;
- enforcing the cooldown and rate limits;
- moderating content;
- keeping the service secure and working.

**We don't sell your data, share it with advertisers, or use it for anything unrelated to Quad.**

## 3. Who else handles it

- **Email delivery:** [Resend](https://resend.com) sends your sign-in links, so it processes your email
  address.
- **Hosting:** the service and its database run on **[HOSTING PROVIDER]** servers in the United States.

These providers process data only to provide their service to us. We may disclose data if the law
requires it, or to protect people's safety.

## 4. Cookies

One essential cookie keeps you signed in. It is HTTP-only and expires after 12 hours, or when you sign
out. There are no other cookies.

## 5. How long we keep it

- **Your account (email, handle, display name):** until you ask us to delete it.
- **Pixel placements and the canvas archive:** permanently. The archive is the record of the
  semester's artwork.
- **Moderation audit log:** kept permanently, so moderation stays accountable.
- **Sign-in links:** single-use, and they expire after 15 minutes. **Sessions:** 12 hours.
- **Rate-limit counters:** only for their short window.
- **Backups:** we keep rolling backups for disaster recovery. Deleted data disappears from them as old
  backups age out.

## 6. Your choices and rights

- **See and change your info:** your profile and settings show your handle and display name, and you
  can change them there.
- **Delete your account:** email **moustafa.nasr@rutgers.edu** from your Rutgers address. We will:
  - delete your email address and sign-in data;
  - remove you from friends and guilds;
  - replace your handle on past pixels, leaderboards and archives with an anonymous label.

  The pixels themselves stay on the canvas and in its archive, because they're part of a shared
  artwork other people built on.
- **Questions or a copy of your data:** email **moustafa.nasr@rutgers.edu**.

## 7. Security

- Sign-in uses single-use, expiring links.
- Sessions are kept server-side.
- Your email never leaves the private parts of the system.
- All traffic is encrypted (HTTPS).
- Access to the database and logs is limited to the operator.

No system is perfect. If a breach affects your data, we'll tell you.

## 8. Children

Quad is for Rutgers students. We don't knowingly collect data from children under 13. If you believe
we have, contact us and we'll delete it.

## 9. Changes

We'll post updates at `/privacy` with a new effective date, and show an in-app notice for significant
changes.

## 10. Contact

**Moustafa Nasr**, **moustafa.nasr@rutgers.edu**.

---

## Document control

- **Grounded in:**
  - `AUTHENTICATION.md`: magic-link sign-in, sessions, and `DC3` email never public.
  - `PROFILES.md`: `DC2` public identity.
  - `OBSERVABILITY.md` and `apps/api/src/plugins/access-log.ts`: DC-safe access log.
  - `MODERATION.md`: the audit log.
  - `ARCHIVES.md`: permanent archive.
- **Required before launch:** the account-deletion flow in §6 (email erasure plus handle
  anonymisation). It is a manual operator procedure until built; tracked in `LAUNCH_PLAN.md` §2.8.
- **Not legal advice.**
