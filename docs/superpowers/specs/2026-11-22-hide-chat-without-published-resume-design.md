# Hide Chat Without a Published Resume

## Intent

When no CV is published, the public page should not invite visitors to chat with a portfolio that has no published content. Keep the existing empty-state notice, administration link, and generic page heading.

## Goals

- Render visitor chat only when the active portfolio status is `published`.
- Hide the chat conversation, suggestions, error, question field, and send button for `no_resume`, `profile_pending`, or an unavailable release.
- Preserve current visitor chat behavior for a published portfolio.

## Non-goals

- Change chat API, retrieval, or answer behavior.
- Change the existing empty-state copy or administration flow.
- Change database schema, migrations, or production settings.

## Approaches

- **Selected — gate chat on the home page.** The home page reads the active portfolio state through `readPortfolio()`. Render `VisitorChat` only when `portfolio.status === "published"`. This avoids mounting chat at all in empty or pending states.
- Keep chat mounted but disabled or replace its contents. This still presents a chat area on an empty portfolio and does not meet the goal.

## Verification

Cover `no_resume`, `profile_pending`, `published`, and an unavailable release in the home page regression test. The empty and unavailable states must omit visitor chat; the published state must render it.
