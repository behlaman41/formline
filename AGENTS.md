Follow the user's current scope. Read ROADMAP.md and .specs/mvp before resuming work.
Use one session for planning, implementation and verification. Follow the stages below,
repeating build and verify for each task requested. Stop at planning for planning-only requests.
Keep secrets out of files. Do not publish, spend money or modify external services without authorization.

## scope

Read IDEA.md as product input. Define one user, their core task, a concrete successful result, edge cases, and non-goals in .specs/mvp/spec.md. Ask only about material unknowns. Record decisions.

## plan

Update ROADMAP.md with small milestones. Map each requirement to a milestone and a user-visible check. Fill plan.md and tasks.md in .specs/mvp. Start with the smallest complete user journey. Remove irrelevant template prompts.

## build

Implement the next unblocked task within the agreed scope. Add regression tests, run them, document setup in README.md and update tasks.md.

## verify

Try the agreed user journey and one new edge case. Record commands, observations and Pass, Fail or Untested per criterion in .specs/mvp/validation.md. Preserve expected outcomes. Fix failures and rerun. Report blockers honestly.

## handoff

Update ROADMAP.md from evidence. Summarize how to try the result, any untested behavior and the next useful task. Keep releases local unless authorized.
