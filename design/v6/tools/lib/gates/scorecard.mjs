// Canonical registry of the 51 frozen scorecard rows (S01–S26, I01–I25) from
// design/v6/direction.md §7, of the two that were added later (S27, I26, marked
// `extension`, in no mean or total of the frozen rows), plus explicit
// hardware-only verification items.

export const SCORECARD_ROWS = [
  // ==================== SCREENS (S01–S26) ====================
  {
    id: "S01",
    kind: "screen",
    name: "Setup · goal",
    p0: false,
    probe:
      "Select Specialize, switch goals twice, toggle cut, revisit starting weights. No blue flash or CTA movement.",
    hardwareOnly: ["VoiceOver/TalkBack spoken state announcements"],
  },
  {
    id: "S02",
    kind: "screen",
    name: "Setup · priorities",
    p0: false,
    probe:
      "Choose and clear Rear delts. Change its level, enter recent sets, return to the same chip. Name never shifts.",
    hardwareOnly: ["VoiceOver/TalkBack spoken priority level", "Real phone keyboard on recent sets"],
  },
  {
    id: "S03",
    kind: "screen",
    name: "Setup · time",
    p0: false,
    probe:
      "Drag 60→95→65, toggle weekdays, change daily limits and day count. Control stays under thumb and all seven days pass.",
    hardwareOnly: ["120 Hz ProMotion drag smoothness", "Real touch digitizer latency", "Native OS select picker wheel/sheet"],
  },
  {
    id: "S04",
    kind: "screen",
    name: "Setup · equipment and effort",
    p0: false,
    probe:
      "Fresh Step 4, Barbell off/on, edit stations, no results, High then Lean. No long frame or involuntary scroll. Fit count matches review.",
    hardwareOnly: ["Low-end mobile CPU cold worker startup", "VoiceOver/TalkBack live estimation announcements"],
  },
  {
    id: "S05",
    kind: "screen",
    name: "Setup · review",
    p0: false,
    probe:
      "Compare scheduled and unscheduled plans and unresolved focus gap. Review, edit, back and accept without losing inputs.",
    hardwareOnly: ["VoiceOver/TalkBack reading order of plan facts"],
  },
  {
    id: "S06",
    kind: "screen",
    name: "Today",
    p0: true,
    probe:
      "Fresh/main/long, 47/34 insets, preview and completed day. Fit budget, correct Start scope, no padding-only travel.",
    hardwareOnly: [
      "Physical iOS/Android safe-area insets & home indicator",
      "Physical elastic rubber-band pull past ends",
      "One-handed thumb reachability on real device",
    ],
  },
  {
    id: "S07",
    kind: "screen",
    name: "Today · active, deload, block end",
    p0: true,
    probe:
      "Resume a draft, inspect deload, discard cancel, return after gap and start next block. No implicit action.",
    hardwareOnly: ["Cold relaunch from installed PWA icon after OS eviction"],
  },
  {
    id: "S08",
    kind: "screen",
    name: "Workout · live",
    p0: true,
    probe:
      "Log 60 × 7 on Bench and correct it. Identity, selected row, timer, Undo and Log stay reachable.",
    hardwareOnly: [
      "Real iOS/Android numeric keyboard visualViewport panning & Done key",
      "One-handed sweaty thumb logging & accidental neighboring hit check",
    ],
  },
  {
    id: "S09",
    kind: "screen",
    name: "Workout · unequal, rest and feedback",
    p0: true,
    probe:
      "Switch sides, edit left, extend, expire, undo, stop for discomfort. Preserve input and caution at 320.",
    hardwareOnly: [
      "Real OS background/screen-lock timer expiry within 1 s",
      "Optional device vibration alert on rest expiry",
    ],
  },
  {
    id: "S10",
    kind: "screen",
    name: "Finish",
    p0: true,
    probe:
      "One of 19, all done, already skipped, Escape and resume. All applicable decisions visible on entry.",
    hardwareOnly: ["One-handed reachability of Finish without grip shift"],
  },
  {
    id: "S11",
    kind: "screen",
    name: "Summary",
    p0: true,
    probe:
      "Partial and full finishes, deload and discomfort. Next day and same lift unambiguous, Done reachable.",
    hardwareOnly: ["VoiceOver/TalkBack reading order of discomfort above advice"],
  },
  {
    id: "S12",
    kind: "screen",
    name: "Swap",
    p0: true,
    probe:
      "Switch scope twice, restore today, change plan with and without exclusion, Undo and allow again. Scope clear before and after.",
    hardwareOnly: ["VoiceOver/TalkBack announcement of exclusion scope and Undo"],
  },
  {
    id: "S13",
    kind: "screen",
    name: "History · both lists",
    p0: false,
    probe:
      "Empty, twelve sessions, multiple blocks, switch views and revisit row four. Preserve scroll and date context.",
    hardwareOnly: ["Native iOS edge swipe-back & Android system Back gesture"],
  },
  {
    id: "S14",
    kind: "screen",
    name: "Past session",
    p0: false,
    probe:
      "Open via History and trend, inspect partial and skipped entries, open lift, Back twice. Correct origin and full table.",
    hardwareOnly: ["Screen reader table navigation for unequal/skipped rows"],
  },
  {
    id: "S15",
    kind: "screen",
    name: "Exercise trend",
    p0: false,
    probe:
      "One and multiple results, plateau, total work, bodyweight and comparison reset. Metric, date and chart agree.",
    hardwareOnly: ["Real finger drag accuracy & spoken date/value on scrub"],
  },
  {
    id: "S16",
    kind: "screen",
    name: "Plan",
    p0: false,
    probe:
      "Compare same plan to editor, fold day, inspect direct/indirect, allow exercise, check active lock.",
    hardwareOnly: ["VoiceOver/TalkBack reading of disabled active-lock reason"],
  },
  {
    id: "S17",
    kind: "screen",
    name: "Plan editor",
    p0: false,
    probe:
      "Rename, reorder, +sets, change increment, swap, remove and Undo, cancel dirty. No fake dates, jump or lost focus.",
    hardwareOnly: ["Native OS select menus for weekday minutes & increment"],
  },
  {
    id: "S18",
    kind: "screen",
    name: "Settings",
    p0: false,
    probe:
      "Installed and browser, signed in and local-only, invalid file, replace cancel. Actual data status first.",
    hardwareOnly: [
      "Real OS file picker & share sheet export",
      "Real installed PWA offline-ready service worker cache & airplane-mode relaunch",
    ],
  },
  {
    id: "S19",
    kind: "screen",
    name: "Welcome",
    p0: false,
    probe:
      "New device, full and invite-only. Only eligible entry actions. No duplicative intro or re-centering.",
    hardwareOnly: ["Real OS install / standalone launch surface"],
  },
  {
    id: "S20",
    kind: "screen",
    name: "Sign up",
    p0: false,
    probe:
      "Name, busy, cancel, unsupported lock and ambiguous outcome. Single submission, stable action and typed name.",
    hardwareOnly: ["Real OS WebAuthn / Face ID / Touch ID passkey registration ceremony"],
  },
  {
    id: "S21",
    kind: "screen",
    name: "Sign in",
    p0: false,
    probe:
      "Switch from create, cancel passkey, retry, return with log. No setup or guest flash.",
    hardwareOnly: ["Real OS WebAuthn passkey prompt & cancellation return"],
  },
  {
    id: "S22",
    kind: "screen",
    name: "Join",
    p0: false,
    probe:
      "Valid, invalid and expired invite, name entry, cancellation and success. Preserve route context.",
    hardwareOnly: ["Real OS passkey ceremony via invite deep link"],
  },
  {
    id: "S23",
    kind: "screen",
    name: "Recover",
    p0: false,
    probe:
      "Existing-device warning, cancel, failure and success to Account. No stale code on Back.",
    hardwareOnly: ["Real OS passkey recovery ceremony"],
  },
  {
    id: "S24",
    kind: "screen",
    name: "Manage account †",
    p0: false,
    probe:
      "Load lists out of order, rename, remove constraints, previous copies and sign out cancel. No destructive default.",
    hardwareOnly: ["Live authenticated server session & real passkey deletion"],
  },
  {
    id: "S25",
    kind: "screen",
    name: "People †",
    p0: false,
    probe:
      "Admin guard, capacity, pending switch, duplicate names, invite and recovery link, copy failure. Preserve focus and one-use notice.",
    hardwareOnly: ["Real native navigator.share sheet & mobile clipboard permissions"],
  },
  {
    id: "S26",
    kind: "screen",
    name: "Sync and recovery †",
    p0: false,
    probe:
      "Two logs, replaced copy, ownership, offline return, interrupted save. No prompt over live workout.",
    hardwareOnly: ["Real airplane-mode toggle & live multi-device sync race"],
  },

  {
    id: "S27",
    kind: "screen",
    name: "Split builder",
    p0: false,
    extension: true,
    probe:
      "A blank six-day week from “Build my own” to Today: name a day, pick, review, finish, copy, skip a day and return to it, look at the week, reload, save. The primary names what comes next, nothing moves by more than 1 px, every pick counts once, and with storage full nothing says “Draft saved”.",
    hardwareOnly: ["The phone’s own keyboard over the search", "One thumb through a six-day week", "VoiceOver/TalkBack reading of the day bar and its marks"],
  },
  // ==================== INTERACTIONS (I01–I25) ====================
  {
    id: "I01",
    kind: "interaction",
    name: "Button press and release",
    p0: true,
    probe:
      "Hold, release, pan away, cancel and keyboard. Tint on contact, no second activation.",
    hardwareOnly: ["Real phone touch digitizer contact-to-glass latency"],
  },
  {
    id: "I02",
    kind: "interaction",
    name: "Tab change",
    p0: true,
    probe:
      "Today → History → Plan → Today rapidly. One current marker, no blank frame, no bar movement.",
    hardwareOnly: ["120 Hz ProMotion indicator motion", "VoiceOver/TalkBack tab announcement"],
  },
  {
    id: "I03",
    kind: "interaction",
    name: "Push and Back",
    p0: true,
    probe:
      "Enter from scrolled list, UI Back, native Back, deep link and interrupted return. Restore row within 1 px.",
    hardwareOnly: ["iOS edge-swipe interactive Back cancellation & Android system Back"],
  },
  {
    id: "I04",
    kind: "interaction",
    name: "Setup step and estimates",
    p0: true,
    probe:
      "Fresh and changed profiles, rapid Back while solving. Header and footer fixed, newest result only.",
    hardwareOnly: ["Real phone cold worker timing on mobile SoC"],
  },
  {
    id: "I05",
    kind: "interaction",
    name: "Sheet enter/exit",
    p0: true,
    probe:
      "Open and immediately close all three shells. One scrim, no text ghost, restored focus.",
    hardwareOnly: ["120 Hz sheet trajectory & mobile GPU compositing"],
  },
  {
    id: "I06",
    kind: "interaction",
    name: "Dialog and nested Back",
    p0: false,
    probe:
      "Cancel discard by Escape and backdrop, enter a child picker. One layer per Back, no tap-through.",
    hardwareOnly: ["Android hardware/gesture Back dismissing one layer"],
  },
  {
    id: "I07",
    kind: "interaction",
    name: "Time slider",
    p0: true,
    probe:
      "Slow and fast drag, reverse, endpoints, tap, vertical cancel, keyboard. Continuous center, snapped output.",
    hardwareOnly: ["Real finger tracking on 120 Hz / 60 Hz touch glass"],
  },
  {
    id: "I08",
    kind: "interaction",
    name: "Chart inspection",
    p0: false,
    probe:
      "Scrub, pointer exit, vertical pan, keys, metric change. Correct nearest point with steady axis box.",
    hardwareOnly: ["Real finger scrub & spoken date/value on mobile screen reader"],
  },
  {
    id: "I09",
    kind: "interaction",
    name: "Workout steppers",
    p0: true,
    probe:
      "Ten taps, 9→10, fractions, min/max and left/right. Exact increments with stationary wells.",
    hardwareOnly: ["Rapid sweaty thumb tapping on physical glass"],
  },
  {
    id: "I10",
    kind: "interaction",
    name: "Editor stepper and native menus",
    p0: false,
    probe:
      "Cross a time warning, restore limits, use minutes menu. No displaced controls or lost values.",
    hardwareOnly: ["Native iOS/Android <select> picker overlay & cancel behavior"],
  },
  {
    id: "I11",
    kind: "interaction",
    name: "Segments",
    p0: true,
    probe:
      "4→5→2 and rapid RIR changes. One plate, stable labels, retained optional-clear semantics.",
    hardwareOnly: ["VoiceOver/TalkBack announcement of cleared/unanswered RIR"],
  },
  {
    id: "I12",
    kind: "interaction",
    name: "Chips and weekdays",
    p0: true,
    probe:
      "Check off muscle, equipment and weekday at 320. Full target, stable label, non-color mark.",
    hardwareOnly: ["Real thumb accuracy on 320 px 7-day weekday rail"],
  },
  {
    id: "I13",
    kind: "interaction",
    name: "Radio rows and cards",
    p0: true,
    probe:
      "Goal and volume switches, repeat chosen default. No highlight rectangle or auto-scroll.",
    hardwareOnly: ["Real mobile Safari/Chrome tap highlight suppression"],
  },
  {
    id: "I14",
    kind: "interaction",
    name: "Checkboxes",
    p0: true,
    probe:
      "Toggle whole row and icon, check focus and multi-select. One change, anchored labels.",
    hardwareOnly: ["VoiceOver/TalkBack checked state announcement"],
  },
  {
    id: "I15",
    kind: "interaction",
    name: "Switches",
    p0: true,
    probe:
      "Toggle weekdays, calorie deficit, permanent exclusion, slow server. Stable control, honest pending state.",
    hardwareOnly: ["VoiceOver/TalkBack busy/checked announcements"],
  },
  {
    id: "I16",
    kind: "interaction",
    name: "Text entry and keyboard",
    p0: false,
    probe:
      "Name, search and numeric, invalid input, Done, back, keyboard changes. No hidden input or accidental Log.",
    hardwareOnly: [
      "Real iOS/Android software keyboard visualViewport resize & OS pan",
      "Real iOS Done button & decimal/comma keypad",
      "Pinch-zoom / no unwanted form auto-zoom",
    ],
  },
  {
    id: "I17",
    kind: "interaction",
    name: "Log, edit and Undo",
    p0: true,
    probe:
      "Rapid double-tap Log, edit once, Undo, reload. One set, correct draft, fixed action and visible identity.",
    hardwareOnly: ["Real-world mid-set double-tap timing & thumb feel"],
  },
  {
    id: "I18",
    kind: "interaction",
    name: "Progress and rest",
    p0: true,
    probe:
      "±15, skip, expiry, resume from background and undo. Correct clock within one second, no control drift.",
    hardwareOnly: ["Real OS app suspension / screen lock background timer accuracy & vibration"],
  },
  {
    id: "I19",
    kind: "interaction",
    name: "Toasts and persistent notices",
    p0: false,
    probe:
      "Restore, replacement, Undo, navigate, save failure. No obstructed action, extra travel or stale success.",
    hardwareOnly: ["VoiceOver/TalkBack polite status vs alert live-region interruption"],
  },
  {
    id: "I20",
    kind: "interaction",
    name: "List appearance and reorder",
    p0: false,
    probe:
      "Fresh results, slow data, reordering and removal. No cascade, stable focus and adjacent anchors.",
    hardwareOnly: ["VoiceOver/TalkBack reorder announcement ('Upper moved to day 2')"],
  },
  {
    id: "I21",
    kind: "interaction",
    name: "Expand and collapse",
    p0: false,
    probe:
      "Open and close first/last item and near bottom. Summary stays fixed except real scroll clamp.",
    hardwareOnly: ["Touch scroll feel near physical rubber-band clamp"],
  },
  {
    id: "I22",
    kind: "interaction",
    name: "Swap scope and apply",
    p0: true,
    probe:
      "Change scope then pick first match, include avoided exception. Consequences and Undo truthful.",
    hardwareOnly: ["VoiceOver/TalkBack confirmation of applied swap & exclusion"],
  },
  {
    id: "I23",
    kind: "interaction",
    name: "Finish and replace",
    p0: true,
    probe:
      "Save for later, cancel and confirm on separate runs. Never resurrect completed session.",
    hardwareOnly: ["Physical browser Back/Forward after install relaunch"],
  },
  {
    id: "I24",
    kind: "interaction",
    name: "Loading, empty and retry",
    p0: false,
    probe:
      "Cold start, slow, empty and error. No false empty content, existing recovery paths remain.",
    hardwareOnly: ["Real offline PWA cold boot in airplane mode after SW install"],
  },
  {
    id: "I25",
    kind: "interaction",
    name: "Account handoff †",
    p0: false,
    probe:
      "Passkey cancel/retry, sign out and session expiry mid-workout. Keep OS handoff and local continuity.",
    hardwareOnly: ["Real OS WebAuthn modal handoff & external browser/app-switch return"],
  },
  {
    id: "I26",
    kind: "interaction",
    name: "Assign and rearrange training days",
    p0: false,
    extension: true,
    probe:
      "With weekdays and without: copy a day into an empty one, change the copy, move a day in Week, move a lift to another day, remove a day, undo each. One move and one undo, focus stays with the day, Undo puts it back within 1 px and Cancel changes nothing.",
    hardwareOnly: ["VoiceOver/TalkBack announcement of a move and its Undo"],
  },
];

export const GLOBAL_HARDWARE_ONLY_ITEMS = [
  "Real iPhone (iOS Safari standalone PWA) and Android (Chrome installed PWA) physical touch digitizer & finger-to-glass latency (high-speed camera verification).",
  "120 Hz ProMotion / LTPO display cadence and real mobile GPU rasterization / thermal throttling (headless runs at 60 Hz).",
  "Real iOS & Android software keyboard appearance (visualViewport-only resize without layout viewport shrink), numeric/decimal Done key, OS auto-pan, and pinch-zoom.",
  "Physical notch / Dynamic Island / home-indicator safe-area insets (automated runs use CSS `env()` simulation at 47/34 px).",
  "Native iOS left-edge interactive swipe-back cancellation, Android system Back gesture, and physical rubber-band overscroll pull past both ends.",
  "VoiceOver (iOS) and TalkBack (Android) spoken reading order, live-region announcements (`aria-live`), and table navigation.",
  "Real OS passkey / WebAuthn biometric ceremony (Face ID / Touch ID / screen lock prompt, cancellation, and OS focus return).",
  "Native OS file picker, download manager, and `navigator.share` sheet for backup export/restore and invite link sharing.",
  "Real backgrounding / screen-lock suspension for rest timer expiry within 1 s and optional haptic vibration alert.",
  "Installed PWA service-worker offline caching, airplane-mode cold launch after installation, app update lifecycle, and local log survival across OS storage pressure.",
  "One-handed gym ergonomics (sweaty thumb reach, glare readability, accidental neighboring hits on RIR/Finish/weekdays without shifting grip).",
];
