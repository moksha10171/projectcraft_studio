## What does this change?

<!-- One or two sentences: the behaviour before and after. -->

## Why?

<!-- The problem it solves, and who hits it (learner, teacher, maker, developer, self-hoster, AI agent). Link the issue: Fixes #123 -->

## How was it checked?

<!-- Commands you ran and what you tried by hand. Say which board, OS and browser, and whether real hardware was involved.
     Do not describe an animation or a successful build as hardware validation. -->

## Checklist

- [ ] `pnpm check` passes (type-check, lint, frontend and backend tests)
- [ ] Interface changes: `pnpm test:ui` and `pnpm test:a11y` pass, with labels in Title Case
- [ ] New behaviour has a test, or the reason it cannot is stated above
- [ ] `CHANGELOG.md` has a line under Unreleased for anything a user would notice
- [ ] No secrets, databases, screenshots or local test reports are included
- [ ] Still local-first: no new required account, hosted service or telemetry
