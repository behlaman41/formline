import type { Exercise } from "../model";

/* How each lift looks to someone who forgot its name. The cue is shown. The
   words after it are only searched. What a lift trains and needs is not
   repeated here, because the library and the movement data say it already. */

type Id = Exercise["id"];
const LIFTS: Record<Id, [cue: string, also?: string]> = {
  // Chest
  "barbell-bench-press": [
    "Lie flat and push a bar up from your chest",
    "bench back lower down arm",
  ],
  "incline-barbell-press": [
    "Lie on a sloped bench and push a bar up",
    "back upper lower down chest arm",
  ],
  "incline-dumbbell-press": [
    "Lie on a sloped bench and push two dumbbells up",
    "back upper lower down chest arm",
  ],
  "dumbbell-bench-press": [
    "Lie flat and push two dumbbells up from your chest",
    "bench back lower down arm",
  ],
  "machine-chest-press": [
    "Sit and push the handles away from your chest",
    "forward front back pad arm",
  ],
  "dumbbell-floor-press": [
    "Lie on the floor and push two dumbbells up",
    "flat back lower down chest arm",
  ],
  "push-up": [
    "Hands on the floor, push your whole body up",
    "prone chest toe lower down straight arm",
  ],
  "cable-fly": [
    "Stand between two cables and bring your hands together",
    "arm front chest handle pull push",
  ],
  "pec-deck": [
    "Back against the pad, bring your arms together",
    "sit front chest handle elbow push away",
  ],

  // Back
  deadlift: [
    "Lift a bar from the floor until you stand tall",
    "pull up leg back straight lower down",
  ],
  "barbell-row": [
    "Lean forward and pull a bar to your belly",
    "bend stand up back",
  ],
  "pull-up": [
    "Hang from a bar and pull your chin above it",
    "body up lift arm",
  ],
  "lat-pulldown": [
    "Sit and pull a bar down to your chest",
    "overhead wide knee pad arm top",
  ],
  "seated-cable-row": [
    "Sit and pull a cable to your belly",
    "handle foot low back forward arm",
  ],
  "dumbbell-row": [
    "Lean on a bench and pull one dumbbell to your hip",
    "arm knee side up elbow back",
  ],
  "dumbbell-pullover": [
    "Lie on a bench, lower one dumbbell behind your head",
    "overhead straight arm chest pull back up",
  ],
  "cable-pullover": [
    "Stand and sweep a cable down with straight arms",
    "bar rope handle pull overhead front hip leg",
  ],

  // Legs
  "back-squat": [
    "Squat with a bar on your upper back",
    "shoulder behind neck down up stand leg",
  ],
  "front-squat": [
    "Squat with a bar on the front of your shoulders",
    "chest elbow high down up stand leg",
  ],
  "leg-press": [
    "Sit and push a platform away with your feet",
    "lean back leg plate sled up",
  ],
  "hack-squat": [
    "Squat with your back against a sloped pad",
    "shoulder platform sled foot down up stand leg",
  ],
  "goblet-squat": [
    "Squat while you hold one dumbbell at your chest",
    "front down up stand leg",
  ],
  "bodyweight-squat": [
    "Squat down and stand up without weights",
    "body leg front arm",
  ],
  "leg-extension": [
    "Sit and straighten your knees against a pad",
    "kick leg shin foot up front push",
  ],
  "romanian-deadlift": [
    "Push your hips back and lower a bar down your legs",
    "lean stand knee bend straight shin slide",
  ],
  "stiff-leg-deadlift": [
    "Lower a bar toward your feet with straight legs",
    "lean stand hinge hip back knee down floor",
  ],
  "db-romanian-deadlift": [
    "Push your hips back and lower two dumbbells",
    "lean stand knee bend straight leg shin down",
  ],
  "lying-leg-curl": [
    "Lie face down and curl a pad up with your heels",
    "belly leg foot knee bend hip",
  ],
  "seated-leg-curl": [
    "Sit and pull a pad down with your heels",
    "leg foot knee bend under back curl",
  ],
  "hamstring-walkout": [
    "Hold a bridge and walk your heels out",
    "lie floor back hip foot away",
  ],
  "hip-thrust": [
    "Back on a bench, push a bar up with your hips",
    "shoulder upper lift lap knee bend",
  ],
  "glute-bridge": [
    "Lie on the floor and push a bar up with your hips",
    "back lift lap knee bend",
  ],
  "bodyweight-glute-bridge": [
    "Lie on the floor and lift your hips",
    "back push up knee bend without body",
  ],
  "bulgarian-split-squat": [
    "Squat on one leg, with your rear foot on a bench",
    "behind back down up front knee",
  ],
  "cable-kickback": [
    "Strap a cable to your ankle and kick one leg back",
    "foot behind stand straight pull",
  ],
  "standing-calf-raise": [
    "Stand under shoulder pads and rise onto your toes",
    "heel foot up",
  ],
  "seated-calf-raise": [
    "Sit with pads on your knees and raise your heels",
    "toe foot up leg",
  ],
  "leg-press-calf-raise": [
    "Push a leg press platform with just your toes",
    "sit heel foot straight ankle",
  ],
  "db-calf-raise": [
    "Hold dumbbells and rise onto your toes",
    "stand heel foot up",
  ],
  "bodyweight-calf-raise": [
    "Rise onto your toes without weights",
    "stand heel foot up step body",
  ],

  // Shoulders
  "db-lateral-raise": [
    "Raise two dumbbells out to your sides",
    "arm stand straight up shoulder",
  ],
  "cable-lateral-raise": [
    "Raise one arm to your side against a low cable",
    "handle stand straight up shoulder",
  ],
  "machine-lateral-raise": [
    "Push the pads out to your sides with your arms",
    "sit elbow up shoulder",
  ],
  "upright-row": [
    "Pull a bar straight up to your chest",
    "stand chin elbow high shoulder front",
  ],
  "reverse-pec-deck": [
    "Face the pad and open your arms",
    "chest sit back behind straight handle pull push",
  ],
  "face-pull": [
    "Pull a rope toward your face",
    "head elbow high stand open eye",
  ],
  "db-reverse-fly": [
    "Lean forward and open your arms with dumbbells",
    "side back behind up floor",
  ],
  "cable-reverse-fly": [
    "Stand between two cables and open your arms",
    "cross back behind straight pull",
  ],
  "overhead-press": ["Stand and push a bar overhead", "up straight arm lower"],
  "db-shoulder-press": [
    "Push two dumbbells overhead",
    "sit stand up straight arm lower ear",
  ],
  "machine-shoulder-press": [
    "Sit and push the handles overhead",
    "up straight arm back pad",
  ],
  "db-front-raise": [
    "Raise dumbbells in front of you to shoulder height",
    "straight arm stand up",
  ],
  "cable-front-raise": [
    "Raise a low cable in front of you to shoulder height",
    "straight arm stand up bar rope handle",
  ],

  // Arms
  "barbell-curl": [
    "Stand and curl a bar with your palms up",
    "bend elbow arm shoulder",
  ],
  "dumbbell-curl": [
    "Curl two dumbbells with your palms up",
    "stand sit bend elbow arm shoulder",
  ],
  "incline-db-curl": [
    "Lie back on a sloped bench and curl two dumbbells",
    "sit hang behind bend elbow arm up",
  ],
  "cable-curl": [
    "Stand and curl a low cable with your palms up",
    "bar handle bend elbow arm",
  ],
  "preacher-curl": [
    "Rest your arms on a sloped pad and curl up",
    "sit lean front bench elbow upper bend bar handle",
  ],
  "hammer-curl": [
    "Curl two dumbbells with your palms facing each other",
    "stand bend elbow arm thumb up",
  ],
  "reverse-curl": [
    "Curl a bar with your palms down",
    "stand bend elbow arm up",
  ],
  "wrist-curl": [
    "Rest your arms and curl a bar up with your wrists",
    "palm bend sit bench knee leg",
  ],
  "reverse-wrist-curl": [
    "Palms down, raise a bar with your wrists",
    "bend up sit bench knee leg rest arm",
  ],
  "close-grip-bench": [
    "Lie flat and push a bar up with a narrow grip",
    "bench elbow chest lower down arm",
  ],
  dip: [
    "Hold two bars, lower your body and push up",
    "between down bend elbow arm lean",
  ],
  "triceps-pushdown": [
    "Push a cable down until your arms are straight",
    "stand rope bar elbow bend",
  ],
  "overhead-triceps-ext": [
    "Straighten your arms overhead with a cable",
    "rope behind head elbow bend push up stand",
  ],
  "db-overhead-triceps-ext": [
    "Lower one dumbbell behind your head and push it up",
    "overhead straight arm elbow bend sit stand",
  ],
  skullcrusher: [
    "Lie flat and lower a bar to your forehead",
    "bench elbow bend straight arm push up head face",
  ],

  // Trunk and traps
  "cable-crunch": [
    "Kneel and curl down with a rope",
    "pull elbow head bend belly floor",
  ],
  "machine-crunch": [
    "Sit and curl your chest toward your knees",
    "bend down forward pad handle belly push",
  ],
  "hanging-leg-raise": [
    "Hang from a bar and raise your legs",
    "knee up foot belly straight",
  ],
  "ab-wheel": [
    "Kneel and roll a wheel away from you",
    "floor front forward straight arm body back",
  ],
  "barbell-shrug": [
    "Hold a bar and lift your shoulders to your ears",
    "stand up neck",
  ],
  "dumbbell-shrug": [
    "Hold dumbbells and lift your shoulders to your ears",
    "stand up neck",
  ],
  "cable-shrug": [
    "Hold a low cable and lift your shoulders to your ears",
    "stand up neck bar handle",
  ],
  "machine-shrug": [
    "Hold the handles and lift your shoulders to your ears",
    "stand up neck",
  ],
};

/** What the lift looks like, in a few words. */
export const cueOf = (id: Id): string => LIFTS[id][0];
/** What else someone can say of it. */
export const alsoOf = (id: Id): string => LIFTS[id][1] ?? "";

/** Said in several words, or meaning something else together than apart. */
const PHRASES: [RegExp, string][] = [
  [/ (the|that|this|some) (one|thing|exercise|lift|move|movement) /g, " "],
  [/ (one|exercise|lift|move) (where|when|that|with) /g, " "],
  [/ (fac\w+|look\w+) away /g, " outward "],
  [/ (fac\w+|chest|belly|stomach) down /g, " prone "],
  [/ palms? (fac\w+ )?(each other|in|inward|together) /g, " neutral "],
  [/ palms? fac\w+ /g, " palm "],
  [/ (on|onto) (my |your |the )?knees /g, " kneel "],
  [/ (push\w*|send\w*) (my |your |the )?hips back /g, " hinge hip back "],
  [/ (over|above) (my |your |the )?head /g, " overhead "],
  [/ (lean|bend|bent|bending|hinge|hinging)( \w+)? (forward|over) /g, " lean "],
  [/ (hand|hands|grip) (close|closer) together /g, " narrow "],
  [/ close (grip|hands) /g, " narrow "],
  [/ (no|without) (any )?(weight|weights|equipment) /g, " without "],
];

/** Different words for the same thing. The first of a line stands for all. */
const SAME = `
face facing faces faced
open opening opens apart spread spreading
together close closing join squeeze squeezing hug hugging
narrow
lie lying lies laying lay laid
sit sitting sits seated sat
stand standing stands stood
lean leaning leans leant
bend bending bends bent
hinge hinging
kneel kneeling kneels
hang hanging hangs
push pushing pushes press pressing presses
pull pulling pulls
lift lifting lifts raise raising raises rise rising
lower lowering lowers
curl curling curls
kick kicking kicks
roll rolling rolls
hold holding holds
rest resting rests
straight straighten straightening straightens extend extending
sloped slope sloping slanted slant angled incline inclined
arm arms hand hands
foot feet
belly stomach waist tummy navel
shoulder shoulders delt delts
hip hips
body myself yourself
leg legs thigh thighs
head forehead
toe toes tiptoe tiptoes
elbow elbows
one single
away outward
`;
const canonical = new Map(
  SAME.trim()
    .split("\n")
    .flatMap((line) => {
      const forms = line.split(" ");
      return forms.map((form): [string, string] => [form, forms[0]!]);
    }),
);
/** They say nothing about which lift it is. */
const FILLER = new Set(
  "a an the and or then i im my me you your it its this that these those where when while which with is are am be of at in on onto to toward towards from for into by as like so until just both two pair each do doing done move moving bring bringing go going get use using height level whole out over above against across around m s re ve weight weights".split(
    " ",
  ),
);

/** True of so many lifts that they do not help to tell one. */
export const VAGUE: ReadonlySet<string> = new Set(
  "up down low high front back".split(" "),
);

const spaced = (text: string) =>
  ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;

/** A description without its filler, and in the words that are used here. */
export function gist(text: string): string {
  let said = spaced(text);
  for (const [phrase, means] of PHRASES) said = said.replace(phrase, means);
  return said
    .split(" ")
    .filter((word) => word && !FILLER.has(word))
    .map((word) => canonical.get(word) ?? word)
    .join(" ");
}

/** Whether a word that is still being typed can become one of these. */
export const becomes = (start: string, words: ReadonlySet<string>): boolean =>
  [...words, ...FILLER].some((word) => word.startsWith(start)) ||
  [...canonical].some(
    ([form, word]) => form.startsWith(start) && words.has(word),
  );
