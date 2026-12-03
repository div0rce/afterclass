-- Additive: the key that tells whether two accounts belong to one person, so an invite to
-- yourself under a second address never counts (docs/INVITES.md).

-- sha256 of "<university id>:<mailbox name, lowercased, without any +tag>". A student's addresses at
-- one university (netid@rutgers.edu, netid@scarletmail.rutgers.edu, netid+x@rutgers.edu) share it.
-- Private like the email it is derived from: never serialized, never logged.
ALTER TABLE "User" ADD COLUMN "identityKey" TEXT;

CREATE INDEX "User_identityKey_idx" ON "User"("identityKey");

-- Accounts that already exist get theirs now. The API computes the same value at sign-in
-- (apps/api/src/platform/invites.ts, identityKey) for every account created after this.
UPDATE "User" u
SET "identityKey" = encode(sha256(convert_to(
  m."tenantId" || ':' || split_part(left(lower(u."email"), length(u."email") - strpos(reverse(u."email"), '@')), '+', 1),
  'UTF8')), 'hex')
FROM (SELECT "userId", min("tenantId") AS "tenantId" FROM "Membership" GROUP BY "userId") m
WHERE m."userId" = u."id" AND u."identityKey" IS NULL;
