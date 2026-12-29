# Integrating Build my own

The branch starts at `b943ffe` and incorporates `3fbf27d` through merge `d06caf9`. Changes below are relative to `3fbf27d`. The generator and editor remain available. A person can open the builder from the first setup screen or from **Plan → New plan** while no workout is active. [Journey](proposal.md) · [Checks](validation.md) · [Review log](build-log.md)

## Existing files

- **`src/Setup.tsx`** passes a single optional builder entry to Goals for initial setup. Editing an existing plan omits it.
- **`src/setup/Goals.tsx`** puts that entry beside Restore a backup on the first step. It leaves step selection and browser history to Setup. Restore a backup stays aligned with the heading. With no draft, Build my own follows it.
- **`src/app/Plan.tsx`** opens the choice of generator or builder using the existing block and History warning. It keeps New plan disabled during a workout.
- **`src/app/route.ts`** registers the full-screen build destination. A second leave request during a history traversal no longer overrides the first one. This prevents a successful save after reload from taking the person to Plan instead of Today.
- **`src/App.tsx`** preloads and routes to the builder with or without a log. An active workout takes precedence. The editing and write guards prevent a refresh or update from replacing the screen during activation or discarding unsaved work. Saving checks for another window’s newer log, uses the ordinary `fresh` transition, then waits for durable storage before clearing the draft and leaving for Today. A failed write keeps the draft and block. The ordinary setup save now returns its existing promise so a pre-plan draft can be tied to a verified first local block after storage. Restoring a backup does not establish that link. These changes leave the account gate, stored plan schema and sync payload alone.
- **`src/app/ui.tsx`** lets Week use the shared Page with a class, a rename action on the title and a Back callback inside the builder. Existing page destinations retain their original route behavior. Lifts and Day share a fixed header and footer around the scrolling list.
- **`src/setup/PlanEditor.tsx`** marks the sticky time bar as covering the top of its scrolling list.
- **`src/ui/InlineStatus.tsx`** uses that bar’s actual location to bring Undo into view. It also returns the list to its earlier place when Undo immediately restores a removed row. The shared tap protection and modal history are those from `3fbf27d`.
- **`src/ui/modal.css`** clips the outer dialog so WebKit cannot scroll it to the focused heading mid-entrance. Older engines retain the hidden overflow fallback. The inner panel still scrolls. The shared heading size follows the text setting.
- **`tests/support/app.ts`** keeps the previous Undo visible after expanding a lift and checks the next removal's own message. This protects repeated removals against a moving target.
- **`tests/v4-editor.spec.ts`** checks that Undo can be tapped clear of the time bar at both widths and both text sizes.
- **`README.md`** explains how to start or copy a split, compare changes with Find room, resume a local draft and activate a plan.

## Decisions to preserve

An unrecognized name can stay in the draft. It contributes no sets or minutes and must be replaced or removed before saving. Rep ranges come from the library. All changes to the week require a choice by the lifter. Advice is calculated locally.

Muscle narrows the list to a group. Search takes over the header to make room for typing. The shortlist stays in place during day changes. Shortcuts remain available on filled days so the list does not jump. They change the shortlist there and leave the day name alone. Each lift appears only once per day.

View and list position survive reopening. A transient Undo or a partially completed reorder is not reopened. At 320 with doubled text, the header can return fully shown after up to 24 px of header scroll while the list keeps its pane anchor. A storage failure requires keeping the app open and retrying. A draft without evidence tying it to the claimed block stays on the device. People sharing an anonymous browser profile cannot be distinguished.
