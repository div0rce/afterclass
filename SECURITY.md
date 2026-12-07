# Security policy

## Reporting a vulnerability

Email **hello@afterclass.lol** with "Security" in the subject. Include what you found, where (URL, endpoint or file), and the steps to reproduce it. Please do not open a public GitHub issue, and do not access other players' data or degrade the service while testing.

We aim to acknowledge a report within 3 days and to tell you what we will do about it within 14 days. We credit reporters who want credit once the fix ships.

## Scope

In scope: afterclass.lol and its subdomains, and the code in this repository. Out of scope: third-party services we use (report those to their owners), denial-of-service tests, and social engineering.

## Supported versions

Only the current `main` branch, which is what production runs, receives fixes.

## Threat model

The threat model, data classes, controls and incident response are in [`docs/SECURITY.md`](docs/SECURITY.md); player data handling is in [`docs/PRIVACY.md`](docs/PRIVACY.md).
