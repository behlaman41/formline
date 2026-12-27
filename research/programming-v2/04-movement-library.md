# 04 · Movement library audit

26 December 2026 · Research only. No production code, plans or backups were changed.

**Answer:** V1's library cannot support intelligent selection yet. It knows one muscle, one equipment type and, in the planner, a compound yes/no. It does not know that an incline press needs a bench, that a row uses the elbow flexors, or that a deadlift is a hinge. Add a small tag set beside the library, filter on real setup first, then order by session role. Two tagged gaps need new exercises: a bench-free row and a cable squat.

**How to read the evidence**
- **Observed:** read from the code, or run in memory against the production planner.
- **Study:** a primary study or review. I read PubMed abstracts, not full papers, unless noted.
- **Directory:** ExRx or ACE classification. Expert opinion, not proof of growth. ExRx blocked direct page access, so I read its entries through search extracts.
- **Provisional:** my tagging from basic joint actions. Needs a coach's review.

## 1. What V1 does today (observed)

| Finding | Evidence | Consequence |
|---|---|---|
| Equipment is one word per exercise | [`eligibleExercises`](../../src/planner.ts) checks only `type`, line 248 | Ticking Dumbbells and Bodyweight allows 27 exercises. Ten need something else: six need a bench or support, four need a pull-up bar, dip bars or an ab wheel |
| Case E breaks its own constraint | Ran it: incline dumbbell press, dumbbell pullover and incline curl | 3 of 8 slots and 9 of 21 sets need a bench the user does not have, with no warning |
| Removing those ten leaves no back exercise in E | Reran E with the ten excluded | V1 reports "No available exercise for back". The library lacks a bench-free row |
| Case H has no quad exercise | Ran it: cable fly × 6 on both days, 18 min each | It warns about quads, but still names the plan "Chest + quads focus". The bilateral fly also needs two pulleys |
| Compound status drives both time and order | `COMPOUND`, `setMinutes` and `rank` | A mechanical fact is used as a session role. Focus muscles then override it (line 432), which puts curls first in case B |
| Secondary muscles are not recorded | [`library.ts`](../../src/library.ts) has `muscleGroup` only | The planner cannot see curls before pulldowns, or pushdowns before bench |
| Only the first three or four choices per muscle are considered | `slice(0, variety)`, line 401 | In 600 synthetic full-equipment profiles, 29 of 76 exercises never appeared, including deadlift, overhead press, dip and front squat. This may be sensible, but it is a hidden ranking, not a stated reason |
| The swap list is not a substitute list | [`PlanEditor.tsx`](../../src/setup/PlanEditor.tsx) shows everything for that muscle in the same fixed order | Swapping a squat can offer a leg extension with no note that the job changed. Sets carry over unchanged |

## 2. Inventory

All 76 production IDs, checked by script against `library.ts`. Tags describe the usual version of each exercise.

- **Muscles:** ch chest, bk back, qd quads, hm hamstrings, gl glutes, ad adductors, er spinal erectors, sd/rd/fd side/rear/front delts, bi biceps, br brachialis and brachioradialis, tr triceps, cv calves, tp traps, fa forearms, ab abs. Primary before the semicolon, secondary after.
- **J (joint action):** C compound, I single-joint. A mechanical fact.
- **Role (what it can do in a session):** M can open a session, S supporting work, A accessory. A default, not a ranking. Any exercise can open a session by explicit choice.
- **Flags:** G grip may limit it. T unsupported trunk or low back demand. B one side at a time. L hard to match to the lifter with basic equipment: too light later on, or, for pull-up and dip, too hard to scale down. No flag means none tagged, not "no fatigue".
- **Basis:** E at least one study informs the tag. D directory. P provisional. **?** contested, see section 3.

**chest**

| ID (V1 type) | Pattern | Primary; secondary | J | Role | Needs beyond V1 type | Flags | Substitutes, best first | Basis |
|---|---|---|---|---|---|---|---|---|
| `barbell-bench-press` (barbell) | horizontal press | ch; tr fd | C | M | bench + rack | – | dumbbell-bench-press, machine-chest-press, dumbbell-floor-press | D |
| `incline-barbell-press` (barbell) | incline press | ch (upper); fd tr | C | M | incline bench + rack | – | incline-dumbbell-press, machine-chest-press | E |
| `incline-dumbbell-press` (dumbbell) | incline press | ch (upper); fd tr | C | M | incline bench | – | incline-barbell-press, dumbbell-bench-press, machine-chest-press | D |
| `dumbbell-bench-press` (dumbbell) | horizontal press | ch; tr fd | C | M | bench | – | dumbbell-floor-press, barbell-bench-press, machine-chest-press | D |
| `machine-chest-press` (machine) | horizontal press | ch; tr fd | C | M | chest press machine | – | dumbbell-bench-press, barbell-bench-press | P |
| `cable-fly` (cable) | horizontal adduction | ch; fd | I | A | **two pulleys** (bilateral version) | – | pec-deck | D |
| `pec-deck` (machine) | horizontal adduction | ch; fd | I | A | pec deck | – | cable-fly | P |
| `dumbbell-floor-press` (dumbbell) | horizontal press, short range | ch tr; fd | C | M | floor only | L | push-up, dumbbell-bench-press | P |
| `push-up` (bodyweight) | horizontal press | ch; tr fd | C | M S | floor only | L | dumbbell-floor-press, dumbbell-bench-press | E |

**back**

| ID (V1 type) | Pattern | Primary; secondary | J | Role | Needs beyond V1 type | Flags | Substitutes, best first | Basis |
|---|---|---|---|---|---|---|---|---|
| `deadlift` (barbell) | hinge from floor | gl er; hm qd ad bk tp | C | M | plates at height | G T | romanian-deadlift, db-romanian-deadlift (hinge, **not** back work) | ? group |
| `barbell-row` (barbell) | horizontal pull | bk; rd bi br er | C | M S | – | G T | seated-cable-row, dumbbell-row | E |
| `pull-up` (bodyweight) | vertical pull | bk; bi br | C | M | **pull-up bar** | G L | lat-pulldown | D |
| `lat-pulldown` (cable) | vertical pull | bk; bi br | C | M | pulldown station | G | pull-up, seated-cable-row | E |
| `seated-cable-row` (cable) | horizontal pull | bk; rd bi br | C | M | low row station | G | dumbbell-row, barbell-row | P |
| `dumbbell-row` (dumbbell) | horizontal pull | bk; rd br bi | C | M | **bench or support** | G B | seated-cable-row, barbell-row | E |
| `dumbbell-pullover` (dumbbell) | shoulder extension | ch bk; tr | I | A | **bench** | – | cable-pullover | ? group |
| `cable-pullover` (cable) | shoulder extension | bk; ch tr | I | A | high pulley + bar or rope | – | none direct (lat-pulldown adds elbow flexion) | D |

**quads**

| ID (V1 type) | Pattern | Primary; secondary | J | Role | Needs beyond V1 type | Flags | Substitutes, best first | Basis |
|---|---|---|---|---|---|---|---|---|
| `back-squat` (barbell) | squat | qd gl; ad er | C | M | rack | T | front-squat, hack-squat, leg-press, goblet-squat | E |
| `front-squat` (barbell) | squat | qd; gl er | C | M | rack | T | back-squat, hack-squat, leg-press | P |
| `leg-press` (machine) | squat, supported | qd; gl ad | C | M | leg press | – | hack-squat, back-squat, goblet-squat | E |
| `hack-squat` (machine) | squat, supported | qd; gl | C | M | hack squat | – | leg-press, front-squat | P |
| `leg-extension` (machine) | knee extension | qd (incl. rectus femoris) | I | A | leg extension | – | none direct (squats miss some rectus femoris work) | E |
| `goblet-squat` (dumbbell) | squat | qd; gl er | C | M | – | G L | bodyweight-squat, leg-press | P |
| `bodyweight-squat` (bodyweight) | squat | qd; gl | C | S | – | L | goblet-squat | P |

**hamstrings**

| ID (V1 type) | Pattern | Primary; secondary | J | Role | Needs beyond V1 type | Flags | Substitutes, best first | Basis |
|---|---|---|---|---|---|---|---|---|
| `romanian-deadlift` (barbell) | hinge | hm gl; er | C | M S | – | G T | db-romanian-deadlift, stiff-leg-deadlift | P |
| `stiff-leg-deadlift` (barbell) | hinge | hm; gl er | C | M S | – | G T | romanian-deadlift, db-romanian-deadlift | E |
| `db-romanian-deadlift` (dumbbell) | hinge | hm gl; er | C | M S | – | G T L | romanian-deadlift, stiff-leg-deadlift | P |
| `lying-leg-curl` (machine) | knee flexion, hip extended | hm | I | A | lying curl | – | seated-leg-curl, hamstring-walkout | E |
| `seated-leg-curl` (machine) | knee flexion, hip flexed | hm | I | A | seated curl | – | lying-leg-curl, hamstring-walkout | E |
| `hamstring-walkout` (bodyweight) | bridge + knee flexion | hm; gl | C | A S | floor only | L | lying-leg-curl, seated-leg-curl | P |

**glutes**

| ID (V1 type) | Pattern | Primary; secondary | J | Role | Needs beyond V1 type | Flags | Substitutes, best first | Basis |
|---|---|---|---|---|---|---|---|---|
| `hip-thrust` (barbell) | hip extension | gl; hm qd | C | M S | **bench** + pad | – | glute-bridge, bodyweight-glute-bridge | E |
| `glute-bridge` (barbell) | hip extension, short range | gl; hm | C | S | pad | – | hip-thrust, bodyweight-glute-bridge | P |
| `bodyweight-glute-bridge` (bodyweight) | hip extension, short range | gl; hm | C | A | floor only | L | glute-bridge | P |
| `bulgarian-split-squat` (dumbbell) | split squat | qd gl; ad | C | M S | **bench or rear-foot support** | G B | goblet-squat, leg-press (quad side); hip-thrust (glute side) | ? group |
| `cable-kickback` (cable) | hip extension | gl; hm | I | A | low pulley + ankle cuff | B | bodyweight-glute-bridge, glute-bridge | D |

**side_delts**

| ID (V1 type) | Pattern | Primary; secondary | J | Role | Needs beyond V1 type | Flags | Substitutes, best first | Basis |
|---|---|---|---|---|---|---|---|---|
| `db-lateral-raise` (dumbbell) | abduction | sd; fd tp | I | A | – | – | cable-lateral-raise, machine-lateral-raise | E |
| `cable-lateral-raise` (cable) | abduction | sd; fd tp | I | A | low pulley + handle | B | db-lateral-raise, machine-lateral-raise | E |
| `machine-lateral-raise` (machine) | abduction | sd | I | A | lateral raise machine | – | db-lateral-raise, cable-lateral-raise | P |
| `upright-row` (barbell) | vertical pull to chest | sd tp; fd bi br | C | A S | – | G | db-lateral-raise, cable-lateral-raise | D |

**rear_delts**

| ID (V1 type) | Pattern | Primary; secondary | J | Role | Needs beyond V1 type | Flags | Substitutes, best first | Basis |
|---|---|---|---|---|---|---|---|---|
| `reverse-pec-deck` (machine) | horizontal abduction | rd; tp | I | A | reverse pec deck | – | cable-reverse-fly, db-reverse-fly | D |
| `face-pull` (cable) | high horizontal pull | rd tp; bi br | C | A | high pulley + rope | G | cable-reverse-fly, reverse-pec-deck | P |
| `db-reverse-fly` (dumbbell) | horizontal abduction | rd; tp er | I | A | – | T | reverse-pec-deck, cable-reverse-fly | D |
| `cable-reverse-fly` (cable) | horizontal abduction | rd; tp | I | A | **two pulleys** (bilateral version) | – | reverse-pec-deck, db-reverse-fly | D |

**front_delts**

| ID (V1 type) | Pattern | Primary; secondary | J | Role | Needs beyond V1 type | Flags | Substitutes, best first | Basis |
|---|---|---|---|---|---|---|---|---|
| `overhead-press` (barbell) | vertical press | fd; sd tr | C | M | rack preferred | T | db-shoulder-press, machine-shoulder-press | P |
| `db-shoulder-press` (dumbbell) | vertical press | fd; sd tr | C | M | bench only if seated | T if standing | machine-shoulder-press, overhead-press | D |
| `machine-shoulder-press` (machine) | vertical press | fd; sd tr | C | M | shoulder press machine | – | db-shoulder-press, overhead-press | P |
| `db-front-raise` (dumbbell) | shoulder flexion | fd; ch | I | A | – | – | cable-front-raise | E |
| `cable-front-raise` (cable) | shoulder flexion | fd; ch | I | A | low pulley | – | db-front-raise | P |

**biceps**

| ID (V1 type) | Pattern | Primary; secondary | J | Role | Needs beyond V1 type | Flags | Substitutes, best first | Basis |
|---|---|---|---|---|---|---|---|---|
| `barbell-curl` (barbell) | elbow flexion | bi br; fa | I | A | – | G | dumbbell-curl, cable-curl | D |
| `dumbbell-curl` (dumbbell) | elbow flexion | bi br; fa | I | A | – | G | barbell-curl, cable-curl | E |
| `incline-db-curl` (dumbbell) | elbow flexion, arm behind | bi br | I | A | **incline bench** | G | dumbbell-curl, cable-curl | E |
| `cable-curl` (cable) | elbow flexion | bi br; fa | I | A | low pulley + bar | G | dumbbell-curl, barbell-curl | D |
| `preacher-curl` (machine) | elbow flexion, arm in front | bi br | I | A | preacher machine (or **pad + free weight**) | G | cable-curl, dumbbell-curl | E |

**triceps**

| ID (V1 type) | Pattern | Primary; secondary | J | Role | Needs beyond V1 type | Flags | Substitutes, best first | Basis |
|---|---|---|---|---|---|---|---|---|
| `close-grip-bench` (barbell) | horizontal press | tr ch; fd | C | M S | **bench** + rack | – | dip, dumbbell-floor-press | D |
| `dip` (bodyweight) | vertical press-down | tr ch; fd | C | M S | **dip bars** | L | close-grip-bench | D |
| `triceps-pushdown` (cable) | elbow extension, arm down | tr | I | A | high pulley + bar or rope | – | overhead-triceps-ext, db-overhead-triceps-ext | E |
| `overhead-triceps-ext` (cable) | elbow extension, overhead | tr (long head) | I | A | pulley + rope | – | db-overhead-triceps-ext, triceps-pushdown | E |
| `db-overhead-triceps-ext` (dumbbell) | elbow extension, overhead | tr (long head) | I | A | – | – | overhead-triceps-ext, triceps-pushdown | P |
| `skullcrusher` (barbell) | elbow extension | tr (long head) | I | A | **bench**, EZ bar | – | overhead-triceps-ext, db-overhead-triceps-ext | E |

**calves**

| ID (V1 type) | Pattern | Primary; secondary | J | Role | Needs beyond V1 type | Flags | Substitutes, best first | Basis |
|---|---|---|---|---|---|---|---|---|
| `standing-calf-raise` (machine) | plantar flexion, knee straight | cv | I | A | standing calf machine | – | leg-press-calf-raise, db-calf-raise | E |
| `seated-calf-raise` (machine) | plantar flexion, knee bent | cv (soleus) | I | A | seated calf machine | – | none direct (straight-knee options shift emphasis) | E |
| `leg-press-calf-raise` (machine) | plantar flexion, knee straight | cv | I | A | leg press | – | standing-calf-raise, db-calf-raise | E |
| `db-calf-raise` (dumbbell) | plantar flexion, knee straight | cv | I | A | step for full range | G L | standing-calf-raise, bodyweight-calf-raise | P |
| `bodyweight-calf-raise` (bodyweight) | plantar flexion, knee straight | cv | I | A | step for full range | L | db-calf-raise | P |

**abs**

| ID (V1 type) | Pattern | Primary; secondary | J | Role | Needs beyond V1 type | Flags | Substitutes, best first | Basis |
|---|---|---|---|---|---|---|---|---|
| `cable-crunch` (cable) | trunk flexion | ab | I | A | high pulley + rope | – | machine-crunch | P |
| `machine-crunch` (machine) | trunk flexion | ab | I | A | crunch machine | – | cable-crunch | P |
| `hanging-leg-raise` (bodyweight) | hip flexion + trunk control | ab, hip flexors | C | A | **pull-up bar** | G L | cable-crunch, machine-crunch (more direct) | ? target |
| `ab-wheel` (bodyweight) | anti-extension | ab; bk | C | A | **ab wheel** | T L | cable-crunch, machine-crunch (different pattern) | P |

**traps**

| ID (V1 type) | Pattern | Primary; secondary | J | Role | Needs beyond V1 type | Flags | Substitutes, best first | Basis |
|---|---|---|---|---|---|---|---|---|
| `barbell-shrug` (barbell) | scapular elevation | tp; fa | I | A | – | G | dumbbell-shrug, machine-shrug | P |
| `dumbbell-shrug` (dumbbell) | scapular elevation | tp; fa | I | A | – | G | barbell-shrug, cable-shrug | P |
| `cable-shrug` (cable) | scapular elevation | tp; fa | I | A | low pulley + bar | G | dumbbell-shrug, machine-shrug | P |
| `machine-shrug` (machine) | scapular elevation | tp; fa | I | A | shrug machine | G | dumbbell-shrug, cable-shrug | P |

**forearms**

| ID (V1 type) | Pattern | Primary; secondary | J | Role | Needs beyond V1 type | Flags | Substitutes, best first | Basis |
|---|---|---|---|---|---|---|---|---|
| `wrist-curl` (barbell) | wrist flexion | fa (flexors) | I | A | – | G | none direct | P |
| `reverse-wrist-curl` (barbell) | wrist extension | fa (extensors) | I | A | – | G | reverse-curl (partial) | P |
| `hammer-curl` (dumbbell) | elbow flexion, neutral grip | br bi; fa | I | A | – | G | reverse-curl, dumbbell-curl | ? group |
| `reverse-curl` (barbell) | elbow flexion, palms down | br bi; fa | I | A | – | G | hammer-curl | P |

Derive muscle conflicts from the primary and secondary columns, not from extra flags. A curl before a pulldown conflicts because both use bi and br.

## 3. Uncertain classifications and counterexamples

| Item | V1 says | What the sources say | Recommendation |
|---|---|---|---|
| `dumbbell-pullover` | Back | ExRx targets the [chest](https://exrx.net/WeightExercises/PectoralSternal/DBPullover). A barbell pullover produced more chest than lat activity in [8 men](https://pubmed.ncbi.nlm.nih.gov/21975179/), and a [2026 review](https://pubmed.ncbi.nlm.nih.gov/42647355/) reads the evidence the same way | Never use it as the only back exercise. Keep it selectable |
| `bulgarian-split-squat` | Glutes | ExRx targets the [quads](https://exrx.net/WeightExercises/Quadriceps/DBSingleLegSplitSquat). It produced more vastus lateralis activity than the hip thrust in [20 women](https://pubmed.ncbi.nlm.nih.gov/33900255/) | Tag both. Let the planner use it for either |
| `deadlift` | Back | ExRx files it under [spinal erectors](https://exrx.net/WeightExercises/ErectorSpinae/BBDeadlift.html), with glutes, hamstrings and quads working | Hinge pattern. Do not count it as a row or pulldown |
| `hammer-curl` | Forearms | ExRx targets the [brachioradialis](https://exrx.net/WeightExercises/Brachioradialis/DBHammerCurl). [One EMG study](https://pubmed.ncbi.nlm.nih.gov/36976950/) found more brachioradialis activity with palms up | Counts as an elbow flexor exercise next to curls. Leave its split unresolved |
| `hanging-leg-raise` | Abs | ExRx targets the [hip flexors](https://exrx.net/WeightExercises/HipFlexors/BWHangingLegRaise), abs stabilise | Do not treat as equal to a crunch |
| `preacher-curl` | Machine | Also done with a pad and free weight. ExRx lists the [brachialis](https://exrx.net/WeightExercises/Brachialis/DBPreacherCurl) as target | Store which setup the user has |

**Counterexamples that rule out simple formulas**

- **"A pull is a fraction of a curl."** Rows grew the elbow flexors about half as much as curls in [10 untrained men](https://pubmed.ncbi.nlm.nih.gov/31268995/). Pulldowns matched curls in [29 untrained men](https://pubmed.ncbi.nlm.nih.gov/26446291/). There is no single conversion.
- **"Focus muscles need isolation work."** Adding arm isolation showed no clear extra benefit in [untrained](https://pubmed.ncbi.nlm.nih.gov/23537028/) or [trained](https://pubmed.ncbi.nlm.nih.gov/26244600/) men. Both trials were short, and neither shows that isolation is useless.
- **"Bench covers the triceps."** Bench alone favoured the lateral head. Lying extensions favoured the [long head](https://pubmed.ncbi.nlm.nih.gov/32149887/).
- **"Squats cover all of the legs."** Ten weeks of squats did not grow the [rectus femoris or hamstrings](https://pubmed.ncbi.nlm.nih.gov/31230110/). Yet rectus femoris did grow with lunges and leg press in [8 women](https://pubmed.ncbi.nlm.nih.gov/41316621/). Another trial suggests [leg extension and leg press favour different quad regions](https://doi.org/10.1007/s42978-024-00299-4) (summary read, not the paper).
- **"Same muscle means same job."** Standing calf raises grew the [gastrocnemius far more than seated](https://pubmed.ncbi.nlm.nih.gov/38156065/). Seated leg curls beat [lying](https://pubmed.ncbi.nlm.nih.gov/33009197/), and overhead extensions beat [arms-down](https://pubmed.ncbi.nlm.nih.gov/35819335/). Incline and preacher curls favoured [different regions](https://pubmed.ncbi.nlm.nih.gov/39809454/).
- **"Different equipment means a worse substitute."** Dumbbell and cable [lateral raises](https://pubmed.ncbi.nlm.nih.gov/40692697/) grew the side delts similarly. A meta-analysis found no clear growth difference between [free weights and machines](https://pubmed.ncbi.nlm.nih.gov/37582807/). Push-ups matched load-matched [bench press](https://pubmed.ncbi.nlm.nih.gov/29541130/) in a small trial.
- **"More variety is better."** A review supports [some planned variation](https://pubmed.ncbi.nlm.nih.gov/35438660/) and warns against redundant or excessive rotation. A later 10-week trial found [similar results](https://pubmed.ncbi.nlm.nih.gov/39388663/) from fixed and varied exercises.
- **"More muscle activity means more growth."** Not a [validated prediction](https://pubmed.ncbi.nlm.nih.gov/35006527/). In [one trial](https://pubmed.ncbi.nlm.nih.gov/37877099/) the hip thrust had higher glute activity than the squat but similar glute growth. EMG here informs tags only.

**Support for the two demand flags**
- **T:** the bent-over row produced the largest spine load of [three rows tested](https://pubmed.ncbi.nlm.nih.gov/19197209/) in seven men. That does not show it is harmful or how long fatigue lasts.
- **G:** straps allowed more deadlift reps and preserved grip in [10 women](https://pubmed.ncbi.nlm.nih.gov/37729509/). Straps can remove the conflict, so treat G as a question, not a ban.

## 4. Gaps

| Gap | Affects | Proposal |
|---|---|---|
| Row without a bench | E | Add `db-bent-over-row`: two dumbbells, standing hinge, flag T. ACE describes it for [beginners](https://www.acefitness.org/resources/everyone/blog/5241/4-upper-body-movements-for-beginners/). Its floor alternative, the [renegade row](https://www.acefitness.org/resources/everyone/exercise-library/355/renegade-row/), is rated advanced |
| Cable quad exercise | H | Add `cable-squat` ([ExRx](https://exrx.net/WeightExercises/Quadriceps/CBSquat)): low pulley plus handles or belt. Loading may run out for stronger lifters |
| Cable compound press | H | Consider `cable-chest-press` ([ExRx](https://exrx.net/WeightExercises/PectoralSternal/CBStandingChestPress)). The listed version needs two pulleys |
| Cable hamstring exercise | H | Consider `cable-leg-curl` ([ExRx](https://exrx.net/WeightExercises/Hamstrings/CBBentOverLegCurl)): needs an ankle cuff |
| Single-pulley fly | H | Add a one-arm version as its own ID. Do not relabel `cable-fly` |

Add the first two. The others depend on real demand. A materially different setup needs its own ID, because load and rep history is compared by ID.

## 5. Minimal schema

Keep `library.ts` unchanged and add a tag table keyed by ID.

```ts
type Joint = "compound" | "single";
type Role = "main" | "support" | "accessory";
type Flag = "grip" | "trunk" | "load_ceiling";
type Setup =
  | "bench" | "incline_bench" | "rack" | "pullup_bar" | "dip_bars"
  | "ab_wheel" | "two_pulleys" | "ankle_cuff" | `machine:${string}`;

interface MovementTag {
  pattern: string;          // "vertical_pull", "hinge"
  primary: string[];        // may be finer than Muscle, e.g. "brachialis"
  secondary: string[];
  joint: Joint;
  roles: Role[];            // allowed defaults, not a rank
  needs: Setup[][];         // any one inner list is enough; [] = V1 type is enough
  flags: Flag[];
  substitutes: { id: string; keeps: "pattern" | "muscle" }[];
  basis: "study" | "directory" | "provisional" | "contested";
}
// Added to Profile, optional so older plans still load:
setup?: Partial<Record<Setup, boolean>>;  // missing = not asked
```

One-sided work already exists as `isUnilateral`, so B needs no new field. Leave out stimulus scores, fatigue numbers and set conversions.

**Compatibility risks found in the code**
1. **Do not change `muscleGroup` on an existing ID.** History looks it up live. [`storage.ts`](../../src/storage.ts) rejects a session with feedback for a muscle its exercises no longer train, so moving `bulgarian-split-squat` to quads could make an old backup unreadable.
2. **Do not rename or delete IDs.** Restore rejects unknown exercises. For the same reason, a plan using a new ID will not restore in an older app version.
3. **`setup` must be added to the restore checks.** Unknown profile fields are rejected today.

## 6. Selection and ordering rules (proposed policy)

**Filter, in this order**
1. Keep locked slots. If a lock breaks a rule, warn instead of replacing it.
2. Remove excluded IDs. Offer "avoid similar movements too" as a separate choice.
3. Check `type`, then `needs`. If the setup is known to be missing, remove the exercise. If it was never asked, prefer one with no unknown needs. If none exists, show it as "needs a bench, confirm".
4. Require the target muscle as primary. A secondary match never fills a direct slot silently.
5. For beginners, prefer options outside V1's `SKILLED` list when one exists.
6. If nothing is left, report the shortfall and what would fix it. Never swap in another muscle.

**Order the session**
1. Honour the user's explicit order.
2. Open with an M exercise, for the focus muscle if one fits.
3. Place accessories after compounds that use the same muscle as a secondary.
4. Avoid consecutive G or consecutive T exercises when another order costs nothing.

Earlier lifts gain more strength, while a meta-analysis found [no clear growth difference by order](https://pubmed.ncbi.nlm.nih.gov/32077380/). So rule 3 protects performance and the user's expectations. It is not a growth claim, and choosing curls first is a legitimate exception.

**Tie breaks, first difference wins**

| Order | Prefer | Counterexample to watch |
|---|---|---|
| 1 | The user's pick or an exercise with usable history | History with unresolved discomfort should not win |
| 2 | A pattern the week lacks for that muscle | Two similar presses are fine if the user wants bench practice |
| 3 | Fewer conflicts with later slots | Do not drop the only suitable row to protect a curl |
| 4 | Room to add load | A beginner may do better with a push-up than a heavy unfamiliar lift |
| 5 | Less setup and time | Two exercises on one machine may still be redundant |
| 6 | Fixed library order | Only to keep results repeatable. Never show it as a reason |

**Substitution:** keep the pattern first, then the muscle. Recheck time, role and conflicts. Start with a blank load, since history does not transfer. If only the muscle matches, say so: "Trains quads, but without the squat pattern."

## 7. Substitution test matrix

These are proposed acceptance checks. None has been run against new code.

| # | Situation | Expected | Must not |
|---|---|---|---|
| S1 | E, as listed: no bench or bar | Every slot passes `needs`. Chest uses `dumbbell-floor-press` or `push-up` | Any of the ten hidden-setup IDs |
| S2 | E, back, current library | Shortfall: "No back exercise fits your equipment", with options | Count a pullover or curl as back work |
| S3 | E, back, after adding `db-bent-over-row` | Uses it, and avoids placing it next to `db-romanian-deadlift` when possible (both T) | Assume a chair can replace a bench |
| S4 | E at 3 or 4 days | Still no `pull-up` or `dip`. V1 selects `pull-up` at 3 days and both at 4 | Treat Bodyweight as owning a bar |
| S5 | E, setup never asked | Prefers floor and standing options, asks once about a bench | Block the plan or assume yes |
| S6 | H, current library | States quads 0 of 12 beside the plan name and offers a fix | Present it as a finished chest and quads plan |
| S7 | H, with `cable-squat` and setup confirmed | Both focus muscles each day. Squat × 2 and fly × 3 is 19 min by V1's timing: 4 of 12 quad and 6 of 15 chest sets a week, with both shortfalls shown | Exceed 20 min, or add sets to look complete |
| S8 | H, single pulley only | Removes `cable-fly` and `cable-reverse-fly`. Chest becomes a shortfall unless a one-arm fly exists | Quietly turn a bilateral ID into one-arm work |
| S9 | B, upper day | Pulldown or row before curls. Same sets, same time | Lose biceps sets |
| S10 | User moves curls first | Order is kept, with one note about pulling | Reorder it again on the next edit |
| S11 | F, excludes `barbell-bench-press` | Never appears. Other presses stay unless "similar movements" is chosen | Treat `close-grip-bench` as excluded without asking |
| S12 | Swap `back-squat`, no rack | `hack-squat` or `leg-press`, else `goblet-squat` with a loading note | `leg-extension` without saying the pattern changed |
| S13 | Swap `lat-pulldown`, no pull-up bar | `seated-cable-row`, noted as a different pull | `pull-up`, or `cable-pullover` as equal |
| S14 | Swap `seated-calf-raise` | Offers a straight-knee raise and says the emphasis shifts | Call it equivalent |
| S15 | `deadlift` added by the user | Shown as a hinge with G and T. Row or pulldown need stays open | Count it as meeting the week's pulling work |
| S16 | Old backup with `bulgarian-split-squat` and glute feedback | Restores unchanged | Fail after tagging |
| S17 | All options removed by exclusions | Clear shortfall and a choice | Crash, or use an excluded exercise |
| S18 | Same profile twice | Identical plan | Depend on object or list order |

## 8. Limits

- Most trials were small, short and in untrained young adults. They inform tags, not individual prescriptions.
- P rows are my judgment. A qualified coach should review them, starting with section 3 and the roles.
- Role and flag tags are unvalidated. In particular, no source here says how much one exercise reduces performance in a later one.
- Setup varies by gym. The table describes common versions, and the user's answer should win.
- Tests can prove setup, exclusion, time and restore behaviour. Whether substitutions feel sensible, or loads suit a lifter, needs real use.

## 9. Independent checks for the reviewer

**Case E, production replay.** The beginner profile generated 34 minutes on each day. Six of 21 sets explicitly call for an incline bench (press and curl); three more are pullovers, which use a bench under this report's standard-variant assumption. The latter is not true of every possible variant. V1 cannot ask which variant is available. Removing all ten conditional IDs via `excluded` produced the back shortfall. With only the existing one-arm row restored to that pool (suitable support confirmed), V1 scheduled all eight default muscle groups across two 35-minute sessions. It put the row immediately before a dumbbell Romanian deadlift: review grip demand even if the row is supported.

An isolated swap is not necessarily feasible. Substituting floor press, one-arm dumbbell row and standing curls for the three problem exercises at the same sets took the first session from 34 to 40 minutes under `dayMinutes`. Two row pairs instead of three still took 36. Two row pairs **and** two lateral raise sets fit at 34. This is a diagnostic, not permission to silently remove sets. Offer a redistribution or an explicit trade-off. When no support is confirmed, a new standing row must use its own setup and timing, not silently reuse the unilateral ID.

**Case H, production replay.** Two identical six-set fly days, with no quad work, were named “Chest + quads focus”. Differentiate requested focus from delivered focus and label this a partial plan. Ask whether a dual pulley is actually available before counting the bilateral fly. S7's 19 minutes is a projection assuming a three-minute compound squat set. The unmodified planner doesn't know that ID and defaults unknown movements to two minutes. A new ID needs explicit timing coverage before use.

**Resolve with [05](05-workload.md) before implementation.** Separate the single historical `muscleGroup` used for direct sets and feedback from anatomical roles, secondary training exposure, and possible performance limiters. A tag with multiple prime movers must not award several direct sets for one logged set. Provisional tags cannot silently change progression. `needs` must represent real alternatives (e.g. preacher machine **or** pad plus compatible free weight), not require the old equipment type as well as an alternate setup. Distinguish missing equipment from not yet asked. Don't use catalog coverage as a goal: a rarely selected exercise may be the best fallback, not a reason to rotate lifts.

**Additional primary evidence:** [Kinoshita et al., 2026](https://pubmed.ncbi.nlm.nih.gov/41630124/), a 12-week within-person trial in 17 untrained adults, found similar whole-quadriceps changes but greater rectus femoris growth with knee extension than leg press. This supports explaining how a substitute differs, not declaring one exercise universally better.
