-- Additive: when an account went past the line that says Afterclass is for people 18 or older
-- (docs/adr/0059-eighteen-and-over.md). Null for every existing account: each is shown the line once, the
-- next time it opens the app. What an account has already said about its age is not touched.
ALTER TABLE "User" ADD COLUMN "ageLineAt" TIMESTAMP(3);
