// Patchwork Derby parts: eight slots, each part rolls its own stats inside a range when it's made, so a "Bike Wheel" can be a
// great one or a busted one. Stats add up across the creature. Legs are a front leg and a back leg, each with its own stride,
// so a long leg on one end and a short one on the other makes a lurching, wobbly runner.
// stats: spd top speed, acc getting going, grip mud and ice, jump hurdles, swim water, climb hills, stam stamina, bal balance, wt weight

const SLOTS = ["front", "back", "body", "neck", "head", "tail", "gear", "shoes"];
const STATS = ["spd", "acc", "grip", "jump", "swim", "climb", "stam", "bal", "wt"];
const GRADES = ["Busted", "Wonky", "Fine", "Grand", "Legendary"];
const GRADE_AT = [0.25, 0.45, 0.65, 0.85];
const PRICE_X = [0.7, 1, 1.3, 1.9, 2.8];

// "spd 2 5, grip 1 3" -> { spd: [2, 5], grip: [1, 3] }
const st = (s) => Object.fromEntries(s.split(",").map((x) => x.trim().split(/\s+/)).filter((x) => x[0]).map(([k, a, b]) => [k, [+a, +(b === undefined ? a : b)]]));
// legs: len 1-5, gait step | roll | hop | slither | rock | waddle, foot false when shoes can't go on
const leg = (id, name, a, cost, s, q, len, gait = "step", foot = true) => ({ id, name, a, cost, s: st(s), q, len, gait, foot });
const P = (id, name, a, cost, s, q) => ({ id, name, a, cost, s: st(s), q });

const LEGS = [
    leg("nag", "Old Nag Leg", "horse", 6, "spd 1 2.5, acc 1 2, grip 1 2, jump 0.5 1.5, climb 1 2, bal 1 2", "creaky", 3),
    leg("race", "Racehorse Leg", "horse", 22, "spd 3 4.5, acc 2 3.5, grip 1.5 2.5, jump 1.5 2.5, climb 1.5 2.5, bal 1.5 2.5, stam 0.5 1.5", null, 4),
    leg("pony", "Pony Leg", "horse", 12, "spd 1.5 3, acc 2.5 3.5, grip 2 3, jump 1 2, climb 2 3, bal 2.5 3.5", null, 2),
    leg("bow", "Bow Leg", "horse", 14, "spd 1.5 3, acc 1.5 2.5, grip 2 3, bal 3.5 5", "bow", 3, "waddle"),
    leg("arc", "Half-Circle Leg", "junk", 18, "spd 2 3.5, acc 1 2, climb 3.5 5, bal 2 3", "rocker", 3, "rock", false),
    leg("chicken", "Chicken Leg", "chicken", 14, "spd 2 3.5, acc 3.5 5, bal 0.5 1.5, jump 1 2", "panic", 2),
    leg("pogo", "Pogo Spring", "junk", 20, "spd 2 3, acc 1 2, jump 4.5 6.5, grip 0 1, bal 0.5 1.5", "boing", 4, "hop", false),
    leg("wheel", "Bike Wheel", "junk", 26, "spd 4.5 6.5, acc 1.5 2.5, grip 0 1, climb 0 1, bal 1 2", "wheel", 3, "roll", false),
    leg("tread", "Tank Tread", "junk", 28, "spd 1 2, acc 1 2, grip 4.5 6, climb 4 5, bal 4.5 5.5, wt 1.5 2.5", "tread", 2, "roll", false),
    leg("frog", "Frog Leg", "frog", 16, "spd 2 3, acc 2 3, jump 3.5 5, swim 3 4", "hop", 3, "hop"),
    leg("flipper", "Duck Flipper", "duck", 12, "spd 1 2, acc 1.5 2.5, swim 4.5 6, grip 1 1.5, bal 1.5 2.5", null, 1, "waddle", false),
    leg("stilt", "Wooden Stilt", "junk", 15, "spd 3 4.5, acc 0.5 1.5, jump 1.5 2.5, bal 0 1", "tall", 5, "step", false),
    leg("cart", "Shopping-Cart Wheel", "junk", 13, "spd 3 4.5, acc 2 3, grip 0.5 1.5, bal 1 2", "veer", 1, "roll", false),
    leg("cheetah", "Cheetah Leg", "cat", 30, "spd 4.5 6, acc 3.5 5, grip 2 3, jump 1.5 2.5, stam 0 0.5", "sprinter", 4),
    leg("camel", "Camel Leg", "camel", 18, "spd 2 3, acc 1 2, grip 2 3, stam 3.5 5, bal 2 3", null, 5),
    leg("goat", "Goat Leg", "goat", 17, "spd 1.5 2.5, acc 2 3, grip 3 4, jump 2 3, climb 4.5 6, bal 2.5 3.5", null, 2),
    leg("tentacle", "Octopus Tentacle", "octopus", 19, "spd 1 2.5, acc 1.5 2.5, grip 3.5 4.5, swim 3.5 4.5, bal 2.5 3.5", "squish", 3, "slither", false),
    leg("skate", "Roller Skate Leg", "junk", 21, "spd 3.5 5, acc 2 3, grip 0 0.5, bal 0.5 1.5", "skate", 3, "roll", false),
    leg("peg", "Peg Leg", "junk", 7, "spd 1 2, acc 1 2, bal 1.5 2.5, climb 0.5 1.5", "clonk", 3, "step", false),
    leg("spider", "Spider Legs", "spider", 23, "spd 2 3, acc 2.5 3.5, grip 4 5, climb 3.5 4.5, bal 3.5 4.5", "skitter", 2, "skitter", false),
    leg("ostrich", "Ostrich Leg", "ostrich", 25, "spd 4 5.5, acc 3 4, jump 2 3, bal 1.5 2.5, stam 1.5 2.5", null, 5),
    leg("roo", "Kangaroo Leg", "kangaroo", 24, "spd 3 4, acc 2.5 3.5, jump 4.5 6, bal 1.5 2.5", "bound", 4, "hop"),
    leg("chair", "Antique Chair Leg", "junk", 5, "spd 0.5 1.5, acc 0.5 1, bal 3.5 4.5", "antique", 2, "step", false),
    leg("elephant", "Elephant Leg", "elephant", 20, "spd 1.5 2.5, acc 0.5 1.5, grip 2.5 3.5, stam 2.5 3.5, bal 4.5 5.5, wt 2.5 3.5", "stomp", 3),
    leg("noodle", "Pool Noodle", "junk", 6, "spd 1 2, acc 1 2, swim 2.5 3.5, bal 0 1", "floppy", 4, "slither", false),
    leg("deer", "Deer Leg", "deer", 21, "spd 3 4, acc 3 4, jump 3 4, bal 1.5 2.5", "skittish", 4),
    leg("gecko", "Gecko Leg", "lizard", 18, "spd 2.5 3.5, acc 3 4, grip 3.5 4.5, climb 3 4", null, 2, "skitter"),
    leg("crab", "Crab Claw Leg", "crab", 15, "spd 1.5 2.5, acc 2 3, grip 3 4, swim 2 3, bal 3 4", "sideways", 2, "skitter", false),
    leg("unicycle", "Unicycle", "junk", 19, "spd 3.5 5, acc 2 3, bal 0 0.5, grip 1 2", "unicycle", 4, "roll", false),
    leg("bunny", "Bunny Leg", "rabbit", 16, "spd 2.5 3.5, acc 3.5 4.5, jump 3 4, stam 0.5 1", "hop", 2, "hop"),
    leg("mech", "Robot Leg", "robot", 34, "spd 3.5 5, acc 2.5 3.5, grip 2.5 3.5, climb 2.5 3.5, bal 3 4, wt 1.5 2.5", "glitch", 4, "step", false),
    leg("bone", "Skeleton Leg", "skeleton", 11, "spd 2.5 3.5, acc 2.5 3.5, bal 0.5 1.5, wt -1 -0.5", "rattle", 4),
];

const PARTS = {
    front: LEGS,
    back: LEGS,
    body: [
        P("nag", "Old Nag Body", "horse", 6, "stam 0.5 1.5, bal 1 2, wt 1.5 2.5", "saggy"),
        P("race", "Racehorse Body", "horse", 24, "spd 0.5 1.5, stam 2.5 3.5, bal 1.5 2.5, wt 1.5 2"),
        P("barrel", "Barrel", "junk", 14, "spd -1 -0.5, stam 1.5 2.5, bal 4 5, wt 3.5 4.5, swim 1 2"),
        P("sausage", "Sausage-Dog Body", "dog", 16, "spd 1 2, acc 0.5 1, bal 0.5 1.5, wt 1.5 2", "long"),
        P("shell", "Snail Shell", "snail", 15, "spd -2 -1, bal 4 5, wt 3.5 4.5, stam 2 3", "shell"),
        P("balloon", "Balloon Body", "junk", 17, "jump 2.5 3.5, bal 0.5 1, wt -3 -2", "float"),
        P("cow", "Cow Body", "cow", 9, "stam 2.5 3.5, bal 2.5 3.5, wt 2.5 3.5"),
        P("pig", "Pig Body", "pig", 11, "stam 1.5 2.5, grip 1 2, bal 2 3, wt 2.5 3", "mudlark"),
        P("seal", "Seal Body", "seal", 16, "spd -1 0, swim 4 5, bal 1.5 2.5, wt 2 3"),
        P("cheetah", "Cheetah Body", "cat", 28, "spd 1.5 2.5, acc 1.5 2.5, stam 0 1, bal 2 3, wt 1 1.5"),
        P("tub", "Bathtub", "junk", 13, "swim 3.5 4.5, bal 2.5 3.5, wt 3 4", "boat"),
        P("bin", "Trash Can", "junk", 7, "bal 2 3, wt 2 3, stam 0.5 1.5", "rattle"),
        P("hump", "Camel Hump", "camel", 19, "stam 4.5 6, bal 2 3, wt 2 3"),
        P("armadillo", "Armadillo Body", "armadillo", 18, "bal 3 4, wt 2 3, stam 1 2", "roll"),
        P("sloth", "Sloth Body", "sloth", 8, "spd -2 -1, acc -1 -0.5, stam 5 6.5, bal 3 4"),
        P("dragon", "Dragon Body", "dragon", 42, "spd 1.5 2.5, stam 2.5 3.5, jump 1.5 2.5, bal 2 3, wt 2.5 3.5", "fire"),
        P("sofa", "Two-Seat Sofa", "junk", 9, "stam 1.5 2.5, bal 4 5, wt 4 5", "comfy"),
        P("bread", "Loaf of Bread", "junk", 5, "wt 0.5 1, bal 1 2", "soggy"),
        P("robot", "Robot Chassis", "robot", 36, "spd 1 2, acc 1 2, stam 2 3, bal 2.5 3.5, wt 2.5 3.5", "glitch"),
        P("wolf", "Wolf Body", "dog", 22, "spd 1 2, acc 1 2, stam 2 3, bal 2 3, wt 1.5 2"),
        P("gator", "Gator Body", "lizard", 20, "swim 3 4, bal 3 4, wt 3 3.5, stam 1 2"),
    ],
    neck: [
        P("nag", "Old Nag Neck", "horse", 4, "bal 0.5 1"),
        P("race", "Racehorse Neck", "horse", 14, "spd 0.5 1, bal 1 1.5"),
        P("giraffe", "Giraffe Neck", "giraffe", 18, "bal -0.5 0.5, spd 0 0.5", "reach"),
        P("swan", "Swan Neck", "duck", 12, "swim 1.5 2.5, bal 1 2", "graceful"),
        P("spring", "Spring Neck", "junk", 11, "jump 1.5 2.5, bal -1 -0.5", "bobble"),
        P("stub", "Stubby Neck", "pig", 6, "bal 1.5 2.5, wt 0.5 1"),
        P("snake", "Snake Neck", "snake", 15, "bal 1 2, grip 0.5 1", "corner"),
        P("periscope", "Periscope", "junk", 16, "bal 0.5 1", "lookout"),
        P("ostrich", "Ostrich Neck", "ostrich", 15, "spd 0.5 1.5, bal 0.5 1"),
        P("hose", "Garden Hose", "junk", 5, "bal 0 0.5, swim 0.5 1", "floppy"),
        P("slinky", "Slinky", "junk", 9, "jump 2 3, bal -1.5 -0.5", "bobble"),
        P("turtle", "Turtle Neck", "turtle", 10, "bal 2 3, swim 1 2", "tuck"),
        P("accordion", "Accordion", "junk", 13, "jump 1 2, stam 0.5 1", "honk"),
    ],
    head: [
        P("nag", "Old Nag Head", "horse", 4, "acc 0 0.5", "dozy"),
        P("horse", "Racehorse Head", "horse", 14, "acc 1 1.5, bal 0.5 1"),
        P("donkey", "Donkey Head", "donkey", 9, "stam 1.5 2.5, bal 1 1.5", "stubborn"),
        P("goldfish", "Goldfish Bowl", "fish", 8, "swim 2 3", "forgetful"),
        P("owl", "Owl Head", "owl", 17, "bal 1 2", "lookout"),
        P("dog", "Dog Head", "dog", 12, "acc 1.5 2.5", "squirrel"),
        P("cat", "Cat Head", "cat", 13, "bal 2 3", "nap"),
        P("shark", "Shark Head", "fish", 18, "swim 2.5 3.5, acc 0.5 1", "frenzy"),
        P("rooster", "Rooster Head", "chicken", 11, "acc 1 1.5", "early"),
        P("bull", "Bull Head", "cow", 16, "acc 1 1.5, wt 0.5 1", "charge"),
        P("duck", "Duck Head", "duck", 8, "swim 1 2", "quack"),
        P("unicorn", "Unicorn Head", "horse", 40, "spd 1 1.5, acc 1 1.5, bal 1 1.5", "sparkle"),
        P("bucket", "Bucket", "junk", 3, "bal -1 -0.5, wt 0.5 1", "blind"),
        P("sheep", "Sheep Head", "sheep", 10, "bal 1 1.5", "follow"),
        P("frog", "Frog Head", "frog", 11, "swim 1 1.5, jump 0.5 1", "tongue"),
        P("lion", "Lion Head", "cat", 22, "acc 1 2, spd 0.5 1", "roar"),
        P("robot", "Robot Head", "robot", 24, "bal 1 2, acc 0.5 1", "autopilot"),
        P("skull", "Skull", "skeleton", 9, "wt -0.5 0", "spooky"),
        P("pumpkin", "Pumpkin", "junk", 6, "wt 0.5 1", "spooky"),
        P("dragon", "Dragon Head", "dragon", 30, "acc 1 1.5, stam 0.5 1", "fire"),
    ],
    tail: [
        P("nag", "Old Nag Tail", "horse", 3, "bal 0.5 1"),
        P("horse", "Racehorse Tail", "horse", 10, "bal 1 1.5, spd 0 0.5"),
        P("prop", "Propeller", "junk", 24, "wt 0.5 1", "propeller"),
        P("rocket", "Rocket", "junk", 26, "wt 0.5 1", "rocket"),
        P("roo", "Kangaroo Tail", "kangaroo", 15, "bal 2 3, jump 0.5 1.5", "getup"),
        P("peacock", "Peacock Fan", "bird", 14, "spd -1 -0.5", "showy"),
        P("rudder", "Ship's Rudder", "junk", 12, "bal 1 2", "corner"),
        P("fish", "Fish Tail", "fish", 14, "swim 3 4"),
        P("beaver", "Beaver Tail", "beaver", 13, "swim 2 3, bal 1 1.5", "slap"),
        P("lizard", "Lizard Tail", "lizard", 12, "bal 1 2", "drop"),
        P("squirrel", "Squirrel Tail", "squirrel", 11, "bal 2 3, jump 1 1.5"),
        P("cat", "Cat Tail", "cat", 12, "bal 2.5 3.5"),
        P("motor", "Outboard Motor", "junk", 22, "wt 1 1.5", "outboard"),
        P("pig", "Curly Pig Tail", "pig", 4, "bal 0 0.5", "lucky"),
        P("dragon", "Dragon Tail", "dragon", 32, "bal 1.5 2.5", "fire"),
        P("scorpion", "Scorpion Tail", "bug", 18, "bal 1 1.5", "sting"),
        P("broom", "Broom", "junk", 9, "bal 1 1.5", "sweep"),
        P("fan", "Desk Fan", "junk", 10, "wt 0.5 1", "breeze"),
    ],
    gear: [
        P("none", "Bare Back", "horse", 0, ""),
        P("saddle", "Saddle", "horse", 6, "bal 1 2"),
        P("wings", "Feathered Wings", "bird", 28, "jump 2 3, wt -0.5 0", "glide"),
        P("monkey", "Jockey Monkey", "monkey", 20, "stam -1 -0.5", "whip"),
        P("sail", "Sail", "junk", 15, "wt 0.5 1", "sail"),
        P("anvil", "Anvil", "junk", 8, "spd -1 -0.5, bal 3 4, wt 3.5 4.5"),
        P("umbrella", "Umbrella", "junk", 9, "jump 1 1.5", "umbrella"),
        P("jetpack", "Jetpack", "junk", 30, "wt 1 1.5", "jetpack"),
        P("snacks", "Snack Backpack", "junk", 12, "stam 2.5 3.5, wt 0.5 1"),
        P("hive", "Beehive", "bug", 10, "", "bees"),
        P("wrap", "Bubble Wrap", "junk", 9, "wt 0 0.5", "padded"),
        P("duck", "Rubber Duck", "duck", 7, "swim 1.5 2.5"),
        P("disco", "Disco Ball", "junk", 11, "wt 0.5 1", "showy"),
        P("chute", "Parachute", "junk", 14, "bal 1 1.5", "chute"),
        P("magnet", "Giant Magnet", "junk", 16, "wt 1 1.5", "magnet"),
        P("radio", "Boombox", "junk", 12, "wt 0.5 1", "boombox"),
        P("ghost", "Ghost Rider", "ghost", 18, "wt -1 -0.5", "spooky"),
        P("balloons", "Bunch of Balloons", "junk", 13, "jump 2 3, wt -1.5 -1", "float"),
    ],
    shoes: [
        P("none", "Bare Hooves", "horse", 0, ""),
        P("shoe", "Horseshoes", "horse", 8, "grip 1 2"),
        P("cleats", "Cleats", "junk", 14, "grip 2.5 3.5, acc 0.5 1"),
        P("sneakers", "Sneakers", "junk", 16, "acc 1.5 2.5, spd 0.5 1"),
        P("snowshoe", "Snowshoes", "junk", 13, "grip 2 3", "snowshoe"),
        P("flipflop", "Flip-Flops", "junk", 6, "spd 0.5 1.5, bal -1.5 -1"),
        P("lucky", "Lucky Horseshoes", "horse", 18, "grip 1 1.5", "lucky"),
        P("iceskate", "Ice Skates", "junk", 15, "spd 0.5 1", "iceskate"),
        P("boots", "Hiking Boots", "junk", 12, "stam 1 2, climb 1 2, wt 0.5 1"),
        P("slippers", "Fluffy Slippers", "junk", 4, "bal 0.5 1", "comfy"),
        P("springs", "Spring Heels", "junk", 15, "jump 2 3, bal -0.5 0"),
        P("lead", "Lead Boots", "junk", 9, "spd -1 -0.5, bal 2.5 3.5, wt 2.5 3.5"),
        P("flippers", "Swim Fins", "duck", 10, "swim 2.5 3.5, spd -0.5 0"),
        P("heels", "High Heels", "junk", 11, "spd 1 1.5, bal -2 -1.5", "strut"),
        P("rocketboots", "Rocket Boots", "junk", 27, "spd 0.5 1", "jetpack"),
    ],
};

// what each quirk does, for the phone and TV. The race sim reads the ids.
const QUIRKS = {
    creaky: "Creaky: now and then it seizes up for a moment",
    bow: "Bow-legged: wobbles, but hardly ever falls",
    rocker: "Rocker: rolls in surges, great up hills",
    panic: "Panicky: bolts when passed, and might trip doing it",
    boing: "Boing: clears every hurdle with a boost, sinks in mud",
    wheel: "Wheel: flies on flat and downhill, hopeless in mud and water",
    tread: "Tread: slow, but nothing slows it down much",
    hop: "Hopper: goes in bounces, good over hurdles",
    tall: "Tall: big stride, falls over a lot",
    veer: "Veers: keeps pulling off to one side",
    sprinter: "Sprinter: tires out twice as fast",
    squish: "Squishy: falls only cost half the time",
    skate: "Skates: fast on ice instead of slipping",
    clonk: "Clonk: cheap and honest",
    skitter: "Skitter: barely notices rough ground",
    bound: "Bounder: hurdles give it a burst",
    antique: "Antique: sturdy, slow, and somehow charming",
    stomp: "Stomp: can't be bumped or scared",
    floppy: "Floppy: wobbles everywhere, floats fine",
    skittish: "Skittish: jumps at shadows, then bolts",
    sideways: "Sideways: scuttles fine on curves, odd on flats",
    unicycle: "Unicycle: fast and tippy, very tippy",
    glitch: "Glitchy: now and then reboots, now and then overclocks",
    rattle: "Rattly: loose bits, light and loud",
    saggy: "Saggy: tires near the end",
    long: "Long: big stride, hates curves",
    shell: "Shell: falls cost almost nothing",
    float: "Floaty: sails over hurdles, wind blows it about, can pop",
    mudlark: "Mudlark: loves mud",
    boat: "Boat: faster in water than out",
    roll: "Roll-up: curls into a ball downhill",
    fire: "Fire: a burst of flame speed once a race",
    comfy: "Comfy: hard to rattle, easy to doze",
    soggy: "Soggy: water makes it worse",
    reach: "Long reach: wins photo finishes by a nose",
    graceful: "Graceful: smooth on curves and water",
    bobble: "Bobble: bouncy, a bit tippy",
    corner: "Cornering: faster round curves",
    lookout: "Lookout: sees hazards coming, fewer stumbles",
    tuck: "Tuck: pulls in and shrugs off falls",
    honk: "Honk: scares whoever is just ahead, once a race",
    dozy: "Dozy: slow out of the gate",
    stubborn: "Stubborn: sometimes just stops",
    forgetful: "Forgetful: sometimes forgets which way the finish is",
    squirrel: "Squirrel!: sometimes stops to look at something",
    nap: "Nap: might still be asleep at the start",
    frenzy: "Frenzy: much faster in water",
    early: "Early bird: jumps the start a little",
    charge: "Charge: faster when behind",
    quack: "Quack: a happy little splash bonus",
    sparkle: "Sparkle: a little better at everything",
    blind: "Can't see: more stumbles",
    follow: "Follower: speeds up to keep up with the leader",
    tongue: "Tongue: snaps up flies for little boosts",
    roar: "Roar: scares the runner ahead at the start",
    autopilot: "Autopilot: steady speed, never panics",
    spooky: "Spooky: rattles whoever passes it",
    propeller: "Propeller: speeds up the longer it runs on flat ground",
    rocket: "Rocket: one huge boost a race, might explode",
    getup: "Get-up tail: back on its feet fast",
    showy: "Showy: slower, but the crowd pays extra coins",
    slap: "Slap: a push off the water",
    drop: "Drop tail: once a race, ignores a fall",
    outboard: "Outboard: huge in water, dead weight on land",
    lucky: "Lucky: once a race, a fall that never happened",
    sting: "Sting: pokes whoever passes it",
    sweep: "Sweep: clears the track, a bit better in mud",
    breeze: "Breeze: a small push on flat ground",
    glide: "Glide: clean hurdles and faster downhill",
    whip: "Whip: bursts of speed, tires sooner",
    sail: "Sail: flies in the wind, drags otherwise",
    umbrella: "Umbrella: floats down hills, catches headwind",
    jetpack: "Jetpack: two small boosts a race",
    bees: "Bees: random bursts of terrified speed",
    padded: "Padded: falls cost half",
    chute: "Parachute: never falls downhill",
    magnet: "Magnet: pulled along behind other runners",
    boombox: "Boombox: everyone near it speeds up, itself most",
    snowshoe: "Snowshoes: mud and ice barely slow it",
    iceskate: "Ice skates: fast on ice",
    strut: "Strut: fast on flat, wobbly elsewhere",
};

// creature traits: born with 2 or 3 (a new creature rolls them), a few are earned, lessons in the shop teach or cure them
const TRAITS = {
    showoff: { name: "Show-off", good: 1, text: "Faster while leading" },
    underdog: { name: "Underdog", good: 1, text: "Faster while in last" },
    lazy: { name: "Lazy", good: 0, text: "Eases off when well ahead" },
    nervous: { name: "Nervous", good: 0, text: "Slow start, falls more" },
    quickstart: { name: "Quick Starter", good: 1, text: "Shoots off the line" },
    closer: { name: "Closer", good: 1, text: "Strong finish" },
    frontrunner: { name: "Front-runner", good: 1, text: "Fast early, fades late" },
    mudder: { name: "Mudder", good: 1, text: "Mud barely slows it" },
    mountain: { name: "Mountain Born", good: 1, text: "Better uphill" },
    waterbaby: { name: "Water Baby", good: 1, text: "Better in water" },
    hydrophobe: { name: "Hates Water", good: 0, text: "Much worse in water" },
    clumsy: { name: "Clumsy", good: 0, text: "Falls more" },
    surefoot: { name: "Sure-footed", good: 1, text: "Falls less" },
    jumper: { name: "Born Jumper", good: 1, text: "Clears more hurdles" },
    scaredy: { name: "Scaredy-cat", good: 0, text: "Freezes when someone falls nearby" },
    bumper: { name: "Bumper", good: 1, text: "Shoves past, the other runner stumbles" },
    drafter: { name: "Slipstreamer", good: 1, text: "Faster right behind someone" },
    crowd: { name: "Crowd Pleaser", good: 1, text: "+4 coins every race" },
    greedy: { name: "Gold Digger", good: 1, text: "Prize money +20%" },
    stubborn: { name: "Stubborn", good: 0, text: "Stops now and then" },
    hyper: { name: "Hyper", good: 1, text: "Random bursts of speed" },
    sleepy: { name: "Sleepy", good: 0, text: "Might nap through the start" },
    lucky: { name: "Lucky", good: 1, text: "Once a race, a fall that never happened" },
    jinxed: { name: "Jinxed", good: 0, text: "One stumble every race, guaranteed" },
    lungs: { name: "Iron Lungs", good: 1, text: "Tires half as fast" },
    fragile: { name: "Fragile", good: 0, text: "Falls cost double" },
    rubber: { name: "Rubbery", good: 1, text: "Falls cost half" },
    bigbones: { name: "Big-boned", good: 1, text: "Wind can't push it" },
    icy: { name: "Icy Veins", good: 1, text: "Steady on ice" },
    cutter: { name: "Corner Cutter", good: 1, text: "Faster round curves" },
    demon: { name: "Downhill Demon", good: 1, text: "Faster downhill" },
    grudge: { name: "Grudge", good: 1, text: "Faster while last race's winner is ahead" },
    copycat: { name: "Copycat", good: 1, text: "Matches the leader's pace when close" },
    drama: { name: "Drama Queen", good: 1, text: "Every fall earns 2 coins of sympathy" },
    moody: { name: "Moody", good: 1, text: "Great day or bad day, decided at the gate" },
    heart: { name: "Big Heart", good: 1, text: "Finds more when close to the lead at the end" },
    spoiled: { name: "Spoiled", good: 0, text: "Only tries if you trained it this round" },
    snacky: { name: "Snack-driven", good: 1, text: "Faster if you rested this round" },
    gearhead: { name: "Gearhead", good: 1, text: "Faster for every junk part" },
    oldtimer: { name: "Old-timer", good: 0, text: "Slower, but never tires" },
    loud: { name: "Loudmouth", good: 1, text: "Scares the runner ahead, once a race" },
    calm: { name: "Unflappable", good: 1, text: "Can't be scared or bumped" },
    homebody: { name: "Home Turf", good: 1, text: "Faster on its favourite kind of track" },
    picky: { name: "Picky", good: 0, text: "Slower on its least favourite track" },
    zoomies: { name: "Zoomies", good: 1, text: "Wild, wobbly bursts" },
    stage: { name: "Stage Fright", good: 0, text: "Slower in the final" },
    clutch: { name: "Clutch", good: 1, text: "Faster in the final" },
    confident: { name: "Confident", good: 1, earned: 1, text: "Won last time out: a bit faster. Gone after finishing last" },
    shaken: { name: "Shaken", good: 0, earned: 1, text: "Fell three times in one race: falls more. Training fixes it" },
    veteran: { name: "Veteran", good: 1, earned: 1, text: "Raced five times: falls less" },
};
const BORN = Object.keys(TRAITS).filter((t) => !TRAITS[t].earned);
const GOOD = BORN.filter((t) => TRAITS[t].good);
const BAD = BORN.filter((t) => !TRAITS[t].good);
const THEMES = ["mud", "hill", "hurdle", "water", "ice", "wind", "curve", "down"];

const pick = (rng, a) => a[Math.floor(rng() * a.length)];
const def = (slot, id) => PARTS[slot].find((p) => p.id === id);

// a fresh part: lvl nudges the rolls up (0 = anything, 1 = the best), every stat rolls on its own
// legs that bend: each one rolls how many joints it has. 0 is a stiff stick that clonks along, 3 folds every which way
const JOINTED = ["nag", "race", "pony", "chicken", "frog", "flipper", "cheetah", "camel", "goat", "ostrich", "roo", "deer", "gecko", "crab", "bunny", "mech", "bone", "skate"];
// legs, tails and necks come in sizes: mostly about normal, some stubby, some extra long
const SIZED = ["front", "back", "tail", "neck"];
const rollSize = (rng) => { const r = rng(); return Math.round((r < 0.15 ? 0.65 + rng() * 0.2 : r < 0.85 ? 0.9 + rng() * 0.25 : 1.2 + rng() * 0.3) * 100) / 100; };
const rollJoints = (rng) => { const r = rng(); return r < 0.2 ? 0 : r < 0.7 ? 1 : r < 0.95 ? 2 : 3; };

// a fresh part: lvl nudges the rolls up (0 = anything, 1 = the best), every stat rolls on its own
function makePart(rng, slot, id, lvl = 0.5, uid = 0) {
    const d = def(slot, id);
    const r = {};
    for (const k of Object.keys(d.s)) r[k] = Math.max(0, Math.min(1, lvl - 0.25 + rng() * 0.5 + (rng() - 0.5) * 0.3));
    const p = { uid, slot, id, r, q: Math.max(0, Math.min(1, lvl - 0.2 + rng() * 0.4)) };
    if ((slot === "front" || slot === "back") && JOINTED.includes(id)) p.j = rollJoints(rng);
    if (SIZED.includes(slot)) p.z = rollSize(rng);
    return p;
}
const avgRoll = (p) => { const v = Object.values(p.r); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : p.q; };
const gradeOf = (p) => GRADE_AT.filter((g) => avgRoll(p) >= g).length;
const valueOf = (p, k) => { const d = def(p.slot, p.id).s[k]; return d ? d[0] + (d[1] - d[0]) * p.r[k] : 0; };
const priceOf = (p) => Math.max(2, Math.round(def(p.slot, p.id).cost * PRICE_X[gradeOf(p)]));
// training lifts every roll 40% of the way to the top
const train = (p) => { for (const k of Object.keys(p.r)) p.r[k] += (1 - p.r[k]) * 0.4; p.q += (1 - p.q) * 0.4; };

// the creature's total stats, legs counted at full weight (each leg is half the runner)
function totals(build) {
    const t = Object.fromEntries(STATS.map((k) => [k, 0]));
    for (const slot of SLOTS) {
        const p = build[slot];
        if (!p) continue;
        if (slot === "shoes" && !(def("front", build.front.id).foot || def("back", build.back.id).foot)) continue;
        for (const k of STATS) t[k] += valueOf(p, k);
    }
    return t;
}

// what the phone and TV get for a part
function show(p) {
    const d = def(p.slot, p.id);
    const out = { uid: p.uid, slot: p.slot, id: p.id, name: d.name, a: d.a, grade: gradeOf(p), price: priceOf(p), q: d.q || null, qt: d.q ? QUIRKS[d.q] : null, qs: Math.round(p.q * 100), s: {}, r: Object.fromEntries(Object.entries(p.r).map(([k, v]) => [k, Math.round(v * 100) / 100])) };
    for (const k of Object.keys(d.s)) out.s[k] = Math.round(valueOf(p, k) * 10) / 10;
    if (d.len) Object.assign(out, { len: d.len, gait: d.gait, foot: d.foot });
    if (p.j !== undefined) out.j = p.j;
    if (p.z !== undefined) out.z = p.z;
    return out;
}

module.exports = { JOINTED, SLOTS, STATS, GRADES, PARTS, LEGS, QUIRKS, TRAITS, BORN, GOOD, BAD, THEMES, pick, def, makePart, avgRoll, gradeOf, valueOf, priceOf, train, totals, show };
