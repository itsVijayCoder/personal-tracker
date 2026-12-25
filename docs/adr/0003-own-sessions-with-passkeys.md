# 0003 Passkeys checked by a library, sessions of our own

Accepted, 25 December 2026

## Context

One owner, no passwords, no email. The app needs an MPIN, a lock decided by the server, devices, and recovery codes. Libraries such as Better Auth bring accounts, passwords and providers that would stay unused, and none of the parts above.

## Decision

SimpleWebAuthn checks registration and sign-in. Sessions, lock, MPIN, grants and recovery live in `modules/access`, as designed in the spec.

## Consequences

- Little code, but it is the code where a mistake costs most. It has its own milestone, table tests on every route, and a security review.
- No outside account, no message costs.
- More than one user would need a new decision.
