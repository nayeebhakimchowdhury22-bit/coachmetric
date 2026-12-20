// Written how-to for exercises that have no steps of their own (the 1,500-exercise catalogue ships names,
// equipment and muscles but no instructions). Each exercise is matched to a movement family by its name, then
// to its category if the name says nothing; the family supplies the steps and cues, and the equipment adds a
// set-up line. The page says these are written for the type of movement, so nobody mistakes them for a
// per-exercise script. An exercise's own instructions or cues always win.

export type HowTo = { family: string; steps: string[]; cues: string[] }
type Family = { id: string; label: string; test: RegExp; steps: string[]; cues: string[] }

const F = (id: string, label: string, test: RegExp, steps: string[], cues: string[]): Family => ({ id, label, test, steps, cues })

// Order matters: the first family whose pattern matches the name is used, so specific movements come before
// the general ones they contain ("Romanian deadlift" before "deadlift", "leg press" before "press").
const FAMILIES: Family[] = [
  // Stretching, mobility and recovery first: "hamstring stretch" is a stretch, not a hamstring exercise.
  F('roll', 'foam rolling', /\b(smr|foam roll|foam roller|lacrosse ball|massage)\b/, [
    'Place the roller or ball under the muscle named in the exercise and support your weight with your hands or feet.',
    'Roll slowly along the muscle, about 2 to 3 cm per second.',
    'When you find a tender spot, pause there and breathe out slowly for 20 to 30 seconds.',
    'Cover the whole muscle for 30 to 90 seconds, then move to the other side if there is one.',
  ], ['Keep it to a firm, tolerable pressure, never sharp pain.', 'Stay off joints and bones.', 'Breathe slowly; relax into the pressure.']),
  F('stretch', 'stretch', /\b(stretch|stretches|pose|yoga|mobility|mobilisation|mobilization|opener|circles?|swings? \(leg|cat cow|child'?s|world'?s greatest)\b/, [
    'Get into the starting position shown in the name and stand or sit tall.',
    'Move slowly into the stretch until you feel gentle tension in the target muscle.',
    'Hold for 20 to 40 seconds (or move in and out of it slowly for dynamic versions), breathing steadily.',
    'Ease out of the position just as slowly and repeat on the other side.',
  ], ['Tension, not pain: back off if it pinches or tingles.', 'Keep breathing; don’t hold your breath.', 'Keep your spine long rather than collapsing into the position.']),

  // Olympic lifts and power.
  F('snatch', 'snatch', /\bsnatch/, [
    'Stand with feet hip-width apart, take a wide grip on the bar (or one hand on the dumbbell or kettlebell) with your back flat and chest up.',
    'Push the floor away and lift the weight close to your body to mid-thigh.',
    'Drive hard through your legs and hips, shrug and pull yourself under the weight.',
    'Catch it overhead with locked arms in a quarter or full squat, then stand up tall.',
    'Lower the weight under control back to the start.',
  ], ['Keep the weight close to your body all the way up.', 'Finish the leg drive before you pull with your arms.', 'Practise with a light load or an empty bar first.']),
  F('clean', 'clean', /\bclean(s)?\b(?! and jerk)|\bclean\b/, [
    'Stand with feet hip-width apart, grip just outside your legs, back flat and shoulders slightly in front of the bar or weight.',
    'Lift the weight to mid-thigh by pushing through your legs, keeping your back angle fixed.',
    'Jump explosively: extend your hips, knees and ankles and shrug.',
    'Pull yourself under and catch the weight on the front of your shoulders with elbows high.',
    'Stand up fully, then lower the weight under control.',
  ], ['Weight stays close to your body.', 'Fast elbows in the catch.', 'Land with flat feet, knees out.']),
  F('jerk', 'jerk or push press', /\b(jerk|push press|thruster)s?\b/, [
    'Start with the weight on the front of your shoulders, elbows slightly forward, feet hip-width apart.',
    'Dip a few centimetres by bending your knees, keeping your torso upright.',
    'Drive up hard through your legs and use that drive to press the weight overhead.',
    'Lock your arms out with the weight over the middle of your feet, then lower it back to your shoulders.',
  ], ['Dip straight down, not forward.', 'Head through the window at the top.', 'Squeeze your glutes and brace so your lower back doesn’t arch.']),
  F('swing', 'kettlebell swing', /\bswings?\b/, [
    'Stand with the kettlebell a short step in front of you, feet a little wider than hips.',
    'Hinge at the hips, grip the handle and hike it back between your legs.',
    'Snap your hips forward to float the bell to chest height, arms relaxed.',
    'Let it fall back, hinge again as it passes between your legs, and repeat.',
  ], ['It’s a hip hinge, not a squat or a front raise.', 'Stand tall and squeeze your glutes at the top.', 'Keep your back flat throughout.']),

  // Lower-body hinges.
  F('rdl', 'Romanian or stiff-leg deadlift', /\b(romanian|rdl|stiff[ -]?leg(ged)?|straight[ -]?leg(ged)? dead|single[ -]leg dead|one[ -]leg dead)/, [
    'Stand tall holding the weight in front of your thighs, feet hip-width apart, knees softly bent.',
    'Push your hips back and let the weight slide down your legs, keeping your back flat.',
    'Lower until you feel a strong stretch in your hamstrings, usually just below the knee.',
    'Drive your hips forward to stand back up, squeezing your glutes at the top.',
  ], ['Hips go back, not down.', 'Keep the weight close to your legs.', 'Neck in line with your spine; look at the floor a little ahead.']),
  F('good-morning', 'good morning', /\bgood mornings?\b|\bpull[ -]?throughs?\b/, [
    'Rest the bar or band across your upper back, feet hip-width apart, knees softly bent.',
    'Brace your stomach and push your hips back, letting your chest tip forward.',
    'Lower until your torso is nearly parallel to the floor or you feel a strong hamstring stretch.',
    'Drive your hips forward to stand tall.',
  ], ['Back stays flat the whole time.', 'Start light: this loads the lower back.', 'Knees stay soft but don’t bend further.']),
  F('deadlift', 'deadlift', /\b(deadlift|dead lift|rack pull|trap bar|hex bar)/, [
    'Stand with the bar over the middle of your feet, feet hip-width apart (wider for sumo).',
    'Hinge down and grip the bar just outside your legs (inside for sumo), shins touching the bar.',
    'Flatten your back, lift your chest and take the slack out of the bar.',
    'Push the floor away and stand up, keeping the bar against your legs.',
    'Lock out with hips and knees straight, then lower the bar the same way.',
  ], ['Brace your stomach before every rep.', 'Bar stays in contact with your legs.', 'Hips and shoulders rise together.']),
  F('kickback-glute', 'glute kickback', /\b(donkey kicks?|glute kick ?backs?|cable kick ?backs?|hip extension)/, [
    'Get on all fours (or stand facing the cable with the strap on your ankle), stomach braced.',
    'Push one leg back and up by squeezing your glute, keeping the knee bent or straight as the exercise names.',
    'Stop when your thigh is in line with your body; don’t arch your lower back.',
    'Lower slowly and finish all reps before switching legs.',
  ], ['Move from the hip, not the lower back.', 'Squeeze your glute at the top.', 'Keep your hips square to the floor.']),
  F('getup', 'Turkish get-up', /\b(turkish get[ -]?ups?|get[ -]?ups?)\b/, [
    'Lie on your back holding the weight straight up over your shoulder, same-side knee bent.',
    'Roll onto the opposite elbow, then hand, keeping your eyes on the weight.',
    'Lift your hips, sweep your straight leg under you to a kneeling lunge, then stand up.',
    'Reverse each step slowly to return to the floor, then switch sides.',
  ], ['Arm locked and vertical the whole time.', 'Eyes on the weight.', 'Learn it with no weight or a shoe on your fist first.']),
  F('hang', 'hang', /\b(dead hang|hangs?|hanging hold|scapular pull)\b/, [
    'Grip the bar with your hands about shoulder-width apart and hang with straight arms.',
    'Pull your shoulders gently down away from your ears and brace your stomach.',
    'Hold for the set time, breathing steadily, with your legs still.',
    'Step down onto a box rather than dropping.',
  ], ['Shoulders active, not shrugged.', 'Legs still; no swinging.', 'Build up the time gradually.']),
  F('hip-thrust', 'hip thrust or glute bridge', /\b(hip thrust|glute bridge|bridges?|hip lift|hip raise|frog pump|glute raise)/, [
    'Lie on your back (or with your upper back on a bench for a hip thrust), knees bent, feet flat and hip-width apart.',
    'Place the weight across your hips if you are using one.',
    'Push through your heels and lift your hips until your body is straight from shoulders to knees.',
    'Squeeze your glutes for a second at the top, then lower under control.',
  ], ['Chin tucked, ribs down: don’t arch your lower back.', 'Shins vertical at the top.', 'Push through your heels.']),
  F('back-ext', 'back extension', /\b(back extension|hyperextension|reverse hyper|superman|bird dog|prone (y|t|w)\b)/, [
    'Set up face down on the bench or floor with your hips supported and legs fixed (or flat on the floor).',
    'Start with your body in a straight line and arms crossed or by your head.',
    'Lift your chest (or legs) by squeezing your glutes and back muscles, to a straight line or a little above.',
    'Pause briefly, then lower slowly.',
  ], ['Lead with your glutes, not by cranking your lower back.', 'Keep your neck long.', 'Control the way down.']),
  F('calf', 'calf raise', /\bcalf|calves|heel raise|toe raise|tibialis/, [
    'Stand with the balls of your feet on a step or plate, heels free, holding support if you need it.',
    'Lower your heels slowly until you feel a stretch in your calves.',
    'Rise up as high as you can onto your toes.',
    'Pause at the top, then lower slowly.',
  ], ['Full range: deep stretch, full rise.', 'Pause at the top and bottom; don’t bounce.', 'Knees stay straight (bent for seated versions).']),

  // Squats and single-leg work.
  F('leg-press', 'leg press', /\b(leg press|hack squat|pendulum squat|sled press)/, [
    'Sit in the machine with your back flat against the pad and feet shoulder-width on the platform.',
    'Release the safety catches and press the platform until your legs are straight but not locked.',
    'Lower the weight by bending your knees towards your chest as far as you can keep your lower back on the pad.',
    'Push through your whole foot to press it back up.',
  ], ['Knees follow your toes.', 'Lower back stays on the pad.', 'Don’t lock your knees at the top.']),
  F('split-squat', 'split squat or lunge', /\b(lunges?|split squats?|bulgarian|step[ -]?ups?|step[ -]?downs?|step[ -]?overs?|curtsy|walking lunge|reverse lunge)/, [
    'Stand tall, holding any weight at your sides, on your shoulders or in front of your chest.',
    'Step into a split stance (or onto the box for a step-up) with your feet hip-width apart side to side.',
    'Lower straight down until your back knee is just above the floor, or drive up onto the box through your front foot.',
    'Push through the whole front foot to stand back up, then repeat or switch legs.',
  ], ['Front knee tracks over your toes.', 'Keep your torso tall and your stomach braced.', 'Most of the work comes from the front leg.']),
  F('pistol', 'single-leg squat', /\b(pistol|single[ -]leg squat|one[ -]leg squat|skater squat|shrimp squat)/, [
    'Stand on one leg with the other leg held off the floor in front of or behind you.',
    'Reach your arms forward for balance and sit back and down on the standing leg.',
    'Go as low as you can while keeping your heel down and your knee over your toes.',
    'Push through the whole foot to stand back up. Use a box or support to make it easier.',
  ], ['Knee tracks over the middle of your foot.', 'Move slowly on the way down.', 'Use a box behind you to control depth.']),

  // Conditioning and athletic.
  F('burpee', 'burpee', /\bburpees?\b|sprawl/, [
    'Stand tall, then squat down and place your hands on the floor.',
    'Jump or step your feet back into a plank.',
    'Lower your chest to the floor if your version includes a push-up, then push back up.',
    'Jump or step your feet back to your hands and jump up with your arms overhead.',
  ], ['Land softly.', 'Keep your hips in line in the plank.', 'Step instead of jumping to make it easier.']),
  F('squat', 'squat', /\bsquats?\b|\bgoblet\b|\bwall sit/, [
    'Stand with feet about shoulder-width apart, toes turned out slightly, holding any weight on your back, in front or at your sides.',
    'Brace your stomach and break at the hips and knees together.',
    'Sit down between your heels until your thighs are at least parallel to the floor, or as deep as you can keep good form.',
    'Push through your whole foot to stand back up tall.',
  ], ['Knees push out over your toes.', 'Chest up, back flat.', 'Keep your heels on the floor.']),

  // Isolation for legs.
  F('leg-ext', 'leg extension', /\b(leg|knee|quad) extensions?\b/, [
    'Sit on the machine with your back against the pad and the roller just above your ankles; line your knee up with the pivot.',
    'Hold the handles and straighten your legs until they are almost straight.',
    'Squeeze your thighs for a second at the top.',
    'Lower slowly to the start.',
  ], ['Don’t swing the weight up.', 'Control the lowering.', 'Keep your hips on the seat.']),
  F('leg-curl', 'leg curl', /\b(leg curls?|hamstring curls?|nordic|glute[ -]ham|slider curls?|ball curls?)/, [
    'Set up on the machine (or on your back with heels on the ball or sliders) with the pad just above your heels.',
    'Curl your heels towards your glutes by bending your knees.',
    'Squeeze your hamstrings for a second at the end.',
    'Straighten your legs slowly back to the start.',
  ], ['Keep your hips still; don’t let them lift.', 'Slow on the way back.', 'Point your toes up towards your shins.']),
  F('abduct', 'hip abduction or adduction', /\b(abduction|adduction|abductor|adductor|clamshell|clam shell|side[ -]lying leg|fire hydrant|monster walk|lateral band walk|band walk|copenhagen)/, [
    'Get into position: seated in the machine, lying on your side, or standing with the band around your legs.',
    'Move your leg (or legs) out to the side for abduction, or squeeze them in for adduction.',
    'Pause briefly at the end of the movement.',
    'Return slowly to the start.',
  ], ['Keep your pelvis still; don’t roll back.', 'Slow and controlled beats heavy.', 'Feel it in the side or inside of your hips.']),

  // Pressing.
  F('bench', 'bench or chest press', /\b(bench press|chest press|floor press|neck press|(incline|decline)\b.*\bpress|svend|close[ -]grip.*\bpress|guillotine|board press)/, [
    'Lie on the bench with your eyes under the bar (or dumbbells at your chest), feet flat on the floor.',
    'Squeeze your shoulder blades together and down, and keep a small arch in your upper back.',
    'Lower the weight with control to your mid-chest, elbows at about 45 degrees from your body.',
    'Press it back up until your arms are straight, over your shoulders.',
  ], ['Shoulder blades stay pinned back.', 'Feet planted, glutes on the bench.', 'Wrists stacked over your elbows.']),
  F('ohp', 'overhead press', /\b(overhead press|shoulder press|military press|arnold|landmine press|z press|seated press|standing press|press overhead|bradford)/, [
    'Hold the weight at shoulder height, hands just outside your shoulders, stomach braced.',
    'Press the weight straight up, moving your head back slightly to let it pass.',
    'Lock out overhead with the weight over the middle of your feet.',
    'Lower it under control to your shoulders.',
  ], ['Squeeze your glutes so your lower back doesn’t arch.', 'Forearms vertical.', 'Finish with your biceps by your ears.']),
  F('pushup', 'push-up', /\b(push[ -]?ups?|press[ -]?ups?|pushups?)\b/, [
    'Place your hands slightly wider than your shoulders and step back into a plank, body straight from head to heels.',
    'Lower your chest towards the floor, elbows about 45 degrees from your body.',
    'Go until your chest is just above the floor.',
    'Push the floor away to straighten your arms.',
  ], ['Body moves as one piece; hips don’t sag.', 'Stomach and glutes braced.', 'Make it easier with your hands on a bench.']),
  F('dip', 'dip', /(?<!hip )\bdips?\b/, [
    'Support yourself on the bars (or the bench behind you) with straight arms and shoulders down.',
    'Bend your elbows and lower yourself until your upper arms are about parallel to the floor.',
    'Lean forward slightly for more chest, stay upright for more triceps.',
    'Press back up to straight arms.',
  ], ['Keep your shoulders away from your ears.', 'Stop before your shoulders feel strained.', 'Control the way down.']),
  F('face-pull', 'face pull or rear-delt raise', /\b(face pulls?|rear delt|reverse fly|reverse flye|band pull[ -]apart|pull[ -]aparts?)/, [
    'Hold the rope, handles, band or dumbbells at shoulder height with arms straight in front of you (or hinge forward for dumbbells).',
    'Pull your hands apart and back, leading with your elbows, until they are level with your shoulders.',
    'Squeeze your shoulder blades together and rotate your hands back.',
    'Return slowly to the start.',
  ], ['Light weight, strict form.', 'Elbows high.', 'Don’t shrug.']),
  F('fly', 'chest fly', /\b(fly|flys|flye|flyes|butterfly|pec deck|cable crossovers?)\b/, [
    'Hold the handles or dumbbells with your arms out wide and elbows slightly bent.',
    'Bring your hands together in a wide arc in front of your chest, as if hugging a tree.',
    'Squeeze your chest at the end of the movement.',
    'Open your arms slowly back out until you feel a stretch across your chest.',
  ], ['Keep the same slight bend in your elbows.', 'Move at the shoulder, not the elbow.', 'Don’t let the weights drop behind your body.']),

  // Pulling.
  F('pulldown', 'lat pulldown', /\b(pull[ -]?downs?|lat pull)/, [
    'Sit with your thighs under the pad and grip the bar a little wider than your shoulders.',
    'Lean back slightly and lift your chest.',
    'Pull the bar to your upper chest by driving your elbows down towards your ribs.',
    'Let the bar rise slowly until your arms are straight.',
  ], ['Pull with your elbows, not your hands.', 'Don’t swing your body.', 'Shoulders down, away from your ears.']),
  F('pullup', 'pull-up or chin-up', /\b(pull[ -]?ups?|chin[ -]?ups?|chins|mixed grip chin|muscle[ -]?ups?|inverted row|australian|bodyweight row|trx row|ring row)/, [
    'Hang from the bar (or set up under the bar or straps) with arms straight and your stomach braced.',
    'Pull your shoulder blades down and back to start the movement.',
    'Pull until your chin passes the bar, or your chest reaches the bar or handles.',
    'Lower yourself all the way under control.',
  ], ['No swinging: keep your legs still.', 'Full range: straight arms at the bottom.', 'Use a band or keep your feet on the floor to make it easier.']),
  F('pullover', 'pullover', /\bpullovers?\b|straight[ -]arm pull/, [
    'Lie across a bench (or stand at the cable) holding the weight above your chest with arms nearly straight.',
    'Lower it back over your head in an arc until you feel a stretch in your lats.',
    'Pull it back over your chest using your lats.',
    'Keep the same slight bend in your elbows throughout.',
  ], ['Ribs down; don’t arch.', 'Move at the shoulders only.', 'Control the stretch.']),
  F('upright-row', 'upright row', /\bupright rows?\b|\bhigh pulls?\b/, [
    'Stand holding the weight in front of your thighs, hands about shoulder-width apart.',
    'Lift it up your body by raising your elbows out to the sides.',
    'Stop when your elbows reach shoulder height.',
    'Lower slowly.',
  ], ['Elbows lead and stay above your hands.', 'Stop at shoulder height if your shoulders feel pinched.', 'Keep the weight close.']),
  F('row', 'row', /\brows?\b|\browing\b/, [
    'Set up supported: hinged forward with a flat back, chest on a pad, or seated at the cable or machine.',
    'Start with arms straight and your shoulders slightly forward.',
    'Pull the weight towards your lower ribs, driving your elbows back.',
    'Squeeze your shoulder blades together, then lower slowly to straight arms.',
  ], ['Back stays flat; torso still.', 'Lead with your elbows.', 'Don’t shrug towards your ears.']),
  F('shrug', 'shrug', /\bshrugs?\b/, [
    'Stand tall holding the weight at your sides or in front of your thighs, arms straight.',
    'Lift your shoulders straight up towards your ears.',
    'Hold for a second at the top.',
    'Lower slowly to a full stretch.',
  ], ['Straight up and down; don’t roll.', 'Arms stay straight.', 'Pause at the top.']),

  // Arms and shoulders, isolation.
  F('wrist', 'wrist exercise', /\b(wrist|forearm|grip trainer|reverse curl|finger)/, [
    'Rest your forearms on your thighs or a bench with your wrists just past the edge.',
    'Let the weight roll down to your fingers or lower your hand slowly.',
    'Curl your wrist up as far as you can.',
    'Lower slowly and repeat.',
  ], ['Only your wrist moves.', 'Light weight and a full range.', 'Slow on the way down.']),
  F('triceps', 'triceps extension', /\b(triceps?|skull ?crushers?|push[ -]?downs?|kickbacks?|french press|tate press|jm press|overhead extension)/, [
    'Hold the weight, rope or bar with your upper arms fixed: by your sides for pushdowns and kickbacks, overhead for extensions.',
    'Straighten your elbows fully, keeping your upper arms still.',
    'Squeeze the back of your arms at the end.',
    'Bend your elbows slowly back to the start.',
  ], ['Only your forearms move.', 'Elbows stay tucked in.', 'Full lockout every rep.']),
  F('curl', 'biceps curl', /\bcurls?\b|\bchin[ -]curl|preacher|hammer/, [
    'Stand or sit tall holding the weight with arms straight and elbows by your sides.',
    'Curl the weight up by bending your elbows, keeping your upper arms still.',
    'Squeeze your biceps at the top.',
    'Lower slowly until your arms are straight again.',
  ], ['Elbows stay pinned to your sides.', 'No swinging from your back.', 'Slow lowering, full range.']),
  F('leg-raise', 'leg or knee raise', /\b(leg raises?|knee raises?|pull[ -]?ins?|leg tucks?|knees to|toes to bar|toe touches|v[ -]?ups?|flutter|scissor kicks?|pilates scissors|tuck[ -]?ins?|jack ?knife|reverse crunch)/, [
    'Lie on your back (or hang from the bar or sit on the edge of a bench) with your legs straight or bent.',
    'Brace your stomach and press your lower back towards the floor.',
    'Lift your legs or knees up by curling your pelvis towards your ribs.',
    'Lower slowly without letting your lower back arch or your body swing.',
  ], ['Move from your stomach, not momentum.', 'Lower back stays down.', 'Bend your knees to make it easier.']),
  F('lat-raise', 'lateral or front raise', /\b(lateral raise|side raise|side laterals?|scaption|front raise|y raise|lu raise|plate raise|raises?)\b/, [
    'Stand tall holding the weights by your sides (or in front of your thighs for front raises), elbows slightly bent.',
    'Raise your arms out to the side, or forwards, to shoulder height.',
    'Pause briefly at the top.',
    'Lower slowly to the start.',
  ], ['Lead with your elbows, not your hands.', 'Stop at shoulder height.', 'No swinging; use a lighter weight if you have to.']),

  // Core.
  F('side-plank', 'side plank', /\bside plank|copenhagen plank/, [
    'Lie on your side with your elbow under your shoulder and your legs straight and stacked.',
    'Lift your hips so your body forms a straight line from head to feet.',
    'Hold the position (or lower and lift for reps), breathing steadily.',
    'Lower with control and switch sides.',
  ], ['Hips stay high; don’t let them sag.', 'Shoulder stacked over elbow.', 'Squeeze your glutes.']),
  F('plank', 'plank', /\b(plank|hollow|l[ -]sit|hold|bear crawl|bear|dead bug|deadbug|stir the pot)/, [
    'Set up on your forearms or hands with your body in a straight line from head to heels (or on your back for hollow holds and dead bugs).',
    'Brace your stomach as if about to be poked, and squeeze your glutes.',
    'Hold the position, or move your arms or legs slowly as the exercise names, without letting your lower back move.',
    'Breathe steadily throughout and stop when your form slips.',
  ], ['Ribs down, hips level.', 'Quality over time: stop before your back sags.', 'Keep breathing.']),
  F('rollout', 'ab rollout', /\b(rollouts?|roll[ -]outs?|ab wheel|ab roller|body saw|stability ball pike|pike)/, [
    'Kneel (or set up in a plank) holding the wheel, bar or ball under your shoulders.',
    'Brace your stomach and squeeze your glutes.',
    'Roll forward slowly as far as you can without your lower back arching.',
    'Pull back to the start using your stomach muscles.',
  ], ['Lower back stays rounded slightly, never arched.', 'Short range first; go further as you get stronger.', 'Exhale on the way back.']),
  F('rotation', 'rotation or anti-rotation', /\b(twists?|rotations?|rotational|woodchops?|wood chops?|chops?|side bends?|pallof|windmill|oblique|landmine 180|rainbows?)/, [
    'Set up tall (standing, kneeling or seated) holding the handle, ball or weight in front of your chest.',
    'Brace your stomach and turn your shoulders and the weight to one side (or, for a Pallof press, resist the pull and press straight out).',
    'Control the movement and return to the middle.',
    'Repeat to the other side, or finish all reps on one side then switch.',
  ], ['Turn from your upper back and hips together.', 'Keep your hips square for anti-rotation work.', 'Slow and controlled beats fast.']),
  F('crunch', 'crunch or sit-up', /\b(crunch|crunches|sit[ -]?ups?|situps?|heel touch(ers|es)?|elbow to knee|ab |abs |cable crunch|roll[ -]?up|teaser|hundred)/, [
    'Lie on your back with knees bent and feet flat (or kneel at the cable), hands by your head or across your chest.',
    'Brace and curl your ribs towards your hips, lifting your shoulders off the floor.',
    'Pause and squeeze your stomach at the top.',
    'Lower slowly back down.',
  ], ['Curl your spine; don’t pull on your neck.', 'Exhale as you curl up.', 'Slow on the way down.']),
  F('climber', 'mountain climber', /\bmountain climbers?\b|climbers?\b/, [
    'Start in a high plank with your hands under your shoulders.',
    'Drive one knee towards your chest, then switch legs quickly.',
    'Keep alternating at a steady rhythm.',
    'Keep your hips level and your stomach braced.',
  ], ['Shoulders stay over your hands.', 'Hips don’t bounce up.', 'Breathe steadily.']),
  F('rope-skip', 'skipping', /\b(jump rope|skipping|skip|double unders?|single unders?)\b/, [
    'Hold the handles at hip height with the rope behind your heels.',
    'Turn the rope with your wrists, not your arms.',
    'Jump just high enough for the rope to pass, landing on the balls of your feet.',
    'Keep a steady rhythm for the set time or count.',
  ], ['Small, quick jumps.', 'Elbows close to your sides.', 'Look straight ahead.']),
  F('jump', 'jump or plyometric', /\b(jumps?|jumping|hops?|bounds?|bounding|plyo|box jump|tuck jump|skater|depth|broad|pogo|split jump|jacks)\b/, [
    'Stand with feet hip-width apart in an athletic stance, arms ready to swing.',
    'Dip quickly into a quarter squat and swing your arms back.',
    'Jump explosively in the direction the exercise names, swinging your arms through.',
    'Land softly on the balls of your feet with your knees bent and over your toes, then reset or go straight into the next rep.',
  ], ['Quiet landings mean good control.', 'Knees stay in line with your toes on landing.', 'Rest fully between sets: quality over fatigue.']),
  F('throw', 'medicine ball throw or slam', /\b(throws?|slams?|toss|chest pass|wall balls?|pass)\b/, [
    'Stand in an athletic stance holding the ball at your chest or overhead.',
    'Load by bending your hips and knees (or rotating away for side throws).',
    'Drive through your legs and hips and throw or slam the ball as hard as you can.',
    'Catch it or pick it up, reset your stance and repeat.',
  ], ['Power comes from your legs and hips.', 'Use a ball that doesn’t bounce for slams.', 'Check the area is clear before throwing.']),
  F('rope', 'battle rope', /\b(battle rope|battling ropes?|rope waves?|waves|rope slams?)\b/, [
    'Hold an end of the rope in each hand, standing in a half squat with your chest up.',
    'Move your arms as the exercise names (alternating waves, double waves, slams or circles).',
    'Keep the waves travelling all the way to the anchor.',
    'Work for the set time, keeping your stance and breathing steady.',
  ], ['Stay low; power comes from your legs and core.', 'Keep the rhythm even.', 'Relax your grip slightly.']),
  F('carry', 'loaded carry', /\b(carry|carries|farmer|suitcase|waiter|yoke|walk with)\b/, [
    'Pick up the weight with a flat back, as you would for a deadlift.',
    'Stand tall with your shoulders down and stomach braced.',
    'Walk with short, controlled steps for the set distance or time.',
    'Put the weight down the same way you picked it up.',
  ], ['Stand tall; don’t lean.', 'Grip hard.', 'Short, quick steps.']),
  F('sled', 'sled push or drag', /\b(sled|prowler|tyre|tire|drag|flip|sledgehammer)/, [
    'Set up in a strong position: hands on the handles with your body leaning in for a push, or straps and handles set for a drag or flip.',
    'Brace your stomach and keep your back flat.',
    'Drive through your legs with powerful steps (or, for a tyre flip, lift with your legs and push it over).',
    'Keep going for the set distance, then reset.',
  ], ['Drive with your legs, not your back.', 'Keep your back flat.', 'Start lighter than you think.']),
  F('punch', 'punching or combat drill', /\b(punch|punches|jab|uppercut|heavy bag|bag|shadow ?box(ing)?|roundhouse|front kick|knee strikes?|elbow strikes?)\b/, [
    'Stand in your fighting stance: feet shoulder-width, lead foot forward, hands up by your chin.',
    'Throw the strike the exercise names, turning through your hips and feet.',
    'Return your hand or leg straight back to your guard.',
    'Keep moving lightly on the balls of your feet between strikes.',
  ], ['Hands back to guard every time.', 'Power comes from your hips.', 'Breathe out with each strike.']),
  F('sprint', 'sprint or agility drill', /\b(sprints?|run|running|shuffle|shuttle|agility|ladder|cones?|drill|carioca|criss cross|high knees|butt kicks|backpedal|a[ -]skip|b[ -]skip)/, [
    'Warm up fully and mark out the distance or set up the cones or ladder.',
    'Start in an athletic stance, weight on the balls of your feet.',
    'Move as the drill names, as fast as you can while staying in control.',
    'Walk back or rest fully between reps so every rep is quality.',
  ], ['Drive your arms.', 'Stay on the balls of your feet.', 'Quality over quantity: stop when you slow down.']),
  F('walk', 'walking or crawling', /\b(walk|walks|walking|crawl|crawls|crawling|march|inchworm)\b/, [
    'Set up in the position the exercise names, stomach braced.',
    'Move with slow, deliberate steps (or hand and foot movements for crawls).',
    'Keep your hips level and your back flat throughout.',
    'Cover the set distance or time, then rest.',
  ], ['Slow and controlled.', 'Opposite hand and foot move together for crawls.', 'Keep breathing.']),
  F('balance', 'balance exercise', /\b(balance|single[ -]leg stand|stork|bosu|wobble)/, [
    'Stand on one leg (or on the balance surface) next to something you can hold if you need it.',
    'Find your balance with a soft knee and your stomach braced.',
    'Hold, or move as the exercise names, keeping your hips level.',
    'Switch sides after the set time or reps.',
  ], ['Fix your eyes on a point ahead.', 'Soft knee, not locked.', 'Hold support at first and let go as you improve.']),
  F('press-generic', 'press', /\bpress(es)?\b/, [
    'Set up in a stable position with the weight at the start point, stomach braced.',
    'Press the weight away from your body until your arms are straight.',
    'Pause briefly without locking your elbows hard.',
    'Lower it under control to the start.',
  ], ['Keep your wrists stacked over your elbows.', 'Don’t let your lower back arch.', 'Control the way down.']),
  F('neck', 'neck exercise', /\bneck\b/, [
    'Sit or stand tall with your shoulders relaxed and down.',
    'Move your head slowly in the direction the exercise names, or press it gently into your hand or the band for resistance.',
    'Work through a small, comfortable range and hold briefly at the end.',
    'Return slowly to the middle and repeat for the set.',
  ], ['Small, slow movements only.', 'Stop at once if you feel dizziness, tingling or pain down an arm.', 'Keep your jaw and shoulders relaxed.']),
  F('extension-generic', 'extension', /\bextensions?\b/, [
    'Set up with the joint you’re training lined up with the machine pivot or fixed in place.',
    'Straighten the joint fully against the resistance.',
    'Squeeze for a second at the end.',
    'Return slowly to the start.',
  ], ['Only the working joint moves.', 'No swinging.', 'Slow lowering.']),
]

// When the name says nothing about the movement, the category gives sensible general guidance.
const BY_CATEGORY: Record<string, Family> = {
  mobility: FAMILIES.find((f) => f.id === 'stretch')!,
  yoga: FAMILIES.find((f) => f.id === 'stretch')!,
  pilates: F('pilates', 'Pilates exercise', /$^/, [
    'Lie on the mat (or set up as the exercise names) with your spine in a neutral position.',
    'Breathe in to prepare, then breathe out and draw your belly button gently towards your spine.',
    'Move slowly and with control through the movement the exercise names.',
    'Return to the start on a breath and repeat for the set.',
  ], ['Move slowly and precisely.', 'Keep your neck and shoulders relaxed.', 'Coordinate each movement with your breath.']),
  core: FAMILIES.find((f) => f.id === 'plank')!,
  plyometrics: FAMILIES.find((f) => f.id === 'jump')!,
  'speed & agility': FAMILIES.find((f) => f.id === 'sprint')!,
  cardio: F('cardio', 'cardio exercise', /$^/, [
    'Warm up for 3 to 5 minutes at an easy pace.',
    'Work at the pace or effort your coach has set, keeping good posture.',
    'Keep a steady rhythm and breathe steadily.',
    'Cool down for a few minutes at an easy pace at the end.',
  ], ['You should be able to say a few words at a moderate effort.', 'Stay tall; don’t hunch.', 'Ease off if you feel dizzy or unwell.']),
  balance: FAMILIES.find((f) => f.id === 'balance')!,
  'combat conditioning': FAMILIES.find((f) => f.id === 'punch')!,
  strongman: FAMILIES.find((f) => f.id === 'carry')!,
}

const GENERAL = F('general', 'strength exercise', /$^/, [
  'Set up in the start position the exercise names, with your feet planted and your stomach braced.',
  'Move the weight through the full range you can control, breathing out as you work.',
  'Pause briefly at the hardest point.',
  'Return slowly to the start and repeat for the set.',
], ['Control the weight; no swinging.', 'Full range you can own.', 'Stop the set when your form slips.'])

// One set-up line for the equipment, so the general steps still start in the right place.
const SETUP: [RegExp, string][] = [
  [/smith/, 'Set the bar on the Smith machine at the right height and check the safety stops before you start.'],
  [/cable|pulley/, 'Set the pulley to the height the exercise needs and clip on the right handle before you start.'],
  [/machine|leverage|pec deck/, 'Adjust the seat and pads so the joint you are training lines up with the machine’s pivot.'],
  [/barbell|ez bar|ez-bar|trap bar|hex bar/, 'Load the bar evenly and put collars on both ends.'],
  [/dumbbell/, 'Choose dumbbells you can control for every rep of the set.'],
  [/kettlebell/, 'Choose a kettlebell you can control for every rep, and clear the space around you.'],
  [/band/, 'Check the band for nicks or tears and anchor it securely at the height the exercise needs.'],
  [/trx|suspension/, 'Anchor the straps securely and adjust them to the length the exercise needs.'],
  [/landmine/, 'Put one end of the bar in the landmine (or a secure corner) and load the other end.'],
  [/box|bench|step/, 'Check the box or bench is stable and won’t slide before you start.'],
  [/ball|bosu/, 'Check the ball is pumped up properly and the floor around you is clear.'],
  [/partner/, 'Agree the movement and a stop signal with your partner before you start.'],
  [/sandbag/, 'Check the sandbag is sealed and the handles are secure.'],
]

export function howTo(x: { name: string; equipment?: string | null; equipment_detail?: string | null; category?: string | null }): HowTo {
  const name = ` ${x.name.toLowerCase().replace(/[()\/,]/g, ' ')} `
  const fam = FAMILIES.find((f) => f.test.test(name)) ?? BY_CATEGORY[(x.category ?? '').toLowerCase()] ?? GENERAL
  const gear = `${x.equipment_detail ?? ''} ${x.equipment ?? ''} ${x.name}`.toLowerCase()
  const setup = /bodyweight|none/.test((x.equipment ?? '').toLowerCase()) ? null : SETUP.find(([re]) => re.test(gear))?.[1] ?? null
  const steps = setup && !['stretch', 'roll', 'neck', 'cardio', 'sprint', 'rope-skip', 'punch'].includes(fam.id) ? [setup, ...fam.steps] : fam.steps
  return { family: fam.label, steps, cues: fam.cues }
}

export const HOWTO_FAMILIES = FAMILIES.map((f) => f.id)
