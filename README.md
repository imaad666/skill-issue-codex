<p align="center">
  <img src="docs/codex-community-hackathon-kochi.png" alt="Codex Community Hackathon Kochi" width="320" />
</p>

<p align="center">
  <img src="docs/skill-issue-wordmark.png" alt="SKILL ISSUE" width="720" />
</p>

<p align="center">
  note from Imaad - "a powerpacked catalogue to keep you moving, grooving, fuming and working on fine tuning that body of yours. I just hope you have a buddy to play with, because that's the only requirement."
</p>

<p align="center">
  <img src="docs/screenshots/dance-2.webp" alt="JUST DANCE in a two-player round, with a 3D dancer and both players' camera feeds" width="960" />
</p>

<p align="center">
  <a href="#game-roster">Browse games</a> · <a href="#games">See them in action</a> · <a href="#play-locally">Play locally</a>
</p>

## Game roster

| Glyph | Game | What you do | Body tracked |
| --- | --- | --- | --- |
| <img src="src/assets/modes/fist-fight.svg" width="40" alt="" /> | **Boxing** | Punch, guard, and dodge in a best-of-three duel. | Upper body — arms and torso |
| <img src="src/assets/modes/rep-rival.svg" width="40" alt="" /> | **Reps** | Race through exercises; the loser chooses the next move and takes a handicap. | Full body — arms, torso, and legs |
| <img src="src/assets/modes/just-dance.svg" width="40" alt="" /> | **JUST DANCE** | Follow the 3D dance guide through a recorded routine. | Full body — arms, torso, and legs |
| <img src="src/assets/modes/rhythm.svg" width="40" alt="" /> | **Rhythm** | Strike the prompted move as it reaches the hit line. | Upper body — arms and torso |
| <img src="src/assets/modes/saber.svg" width="40" alt="" /> | **Saber** | Swing to strike and cross your arms to guard in a knockout duel. | Upper body — arms and torso |
| <img src="src/assets/modes/platformer.svg" width="40" alt="" /> | **Platformer** | Run in place, crouch under bars, and jump over blocks. | Legs and torso |
| <img src="src/assets/modes/runner.svg" width="40" alt="" /> | **Runner** | One player runs and dodges while the other punches to grab pickups or place hazards. | Full body — runner moves and saboteur punches |
| <img src="src/assets/modes/freeze.svg" width="40" alt="" /> | **Freeze** | Move to calibrate, then stay still; the first to move loses. | Full body |
| <img src="src/assets/modes/pose.svg" width="40" alt="" /> | **Pose** | Match a ghost pose and hold it steady for points. | Full body — arms, torso, and legs |

*Body coverage describes the pose-tracking areas each mode reads; it is not a measure of workout intensity.*

## Games

### <img src="src/assets/modes/fist-fight.svg" width="32" alt="" /> Boxing — Fist Fight

A best-of-three boxing duel. Throw punches, guard against incoming hits, and lean to dodge. Solo practice lets one player spar against a target.

**Body:** Upper body, including arms and torso.

![Boxing duel with both fighters, health bars, and move cues](docs/screenshots/boxing-2.webp)

<details>
  <summary>More Boxing screenshots</summary>
  <img src="docs/screenshots/boxing-1.webp" alt="Boxing round in progress" width="48%" />
  <img src="docs/screenshots/boxing-3.webp" alt="Boxing round-end banner" width="48%" />
  <img src="docs/screenshots/boxing-4.webp" alt="Boxing match results and Patch Notes" width="48%" />
</details>

### <img src="src/assets/modes/rep-rival.svg" width="32" alt="" /> Reps — Rep Rival

Choose an exercise and race to complete repetitions. In solo, the lineup shows all five 15-second sets: squats, jumping jacks, high knees, air punches, and lunges. In duo, the loser picks the next move and gets a handicap.

**Body:** Full body, with movement from arms, torso, and legs.

![Reps exercise lineup and live player tracking](docs/screenshots/reps-1.webp)

<details>
  <summary>See the rep race</summary>
  <img src="docs/screenshots/reps-2.webp" alt="Rep race with a central exercise demo and both players' counters" width="100%" />
</details>

### <img src="src/assets/modes/just-dance.svg" width="32" alt="" /> JUST DANCE

Pick a routine during camera setup and follow the 3D dancer. Both players follow the same guide and get separate match meters, judgments, and scores. Routines keep their original timing and do not bundle music.

**Body:** Full body.

![The animated JUST DANCE guide demonstrating a move mid-round](docs/screenshots/dance-1.webp)

<details>
  <summary>More JUST DANCE screenshots</summary>
  <img src="docs/screenshots/dance-3.webp" alt="The 3D dance guide in another pose" width="48%" />
  <img src="docs/screenshots/dance-4.webp" alt="JUST DANCE results with both players' scores" width="48%" />
</details>

### <img src="src/assets/modes/rhythm.svg" width="32" alt="" /> Rhythm

Follow the beat lane, with one cue per second. Finish the move as it reaches your hit line: cross your forearms to block, drive your fist up for an uppercut, or sweep it across your chest for a hook.

**Body:** Upper body, especially arms and torso.

![Two Rhythm lanes with move prompts approaching the hit line](docs/screenshots/rhythm-2.webp)

<details>
  <summary>More Rhythm screenshots</summary>
  <img src="docs/screenshots/rhythm-1.webp" alt="Rhythm's illustrated block, uppercut, and hook guide" width="48%" />
  <img src="docs/screenshots/rhythm-3.webp" alt="Rhythm cues advancing on each player's lane" width="48%" />
  <img src="docs/screenshots/rhythm-4.webp" alt="Rhythm match results and Patch Notes" width="48%" />
</details>

### <img src="src/assets/modes/saber.svg" width="32" alt="" /> Saber

A two-player knockout duel: sweep your hand to strike and cross your arms to guard. In solo, target HP, hits, and total damage show whether your swings landed.

To use a phone as P1's saber, open `/?saber-marker=1` on the phone using the game's deployed URL or your computer's LAN address (not `localhost` on the phone). Enable **P1 phone tracking** in the game. Turn up screen brightness, face the magenta screen toward the webcam, and keep your wrist visible. The webcam follows the marker; no phone sensors or pairing are required.

**Body:** Upper body, especially arms and torso.

![Saber duel with both fighters on screen and separate health bars](docs/screenshots/saber-2.webp)

<details>
  <summary>More Saber screenshots</summary>
  <img src="docs/screenshots/saber-1.webp" alt="Saber setup and illustrated controls" width="48%" />
  <img src="docs/screenshots/saber-3.webp" alt="Saber fighters mid-duel" width="48%" />
  <img src="docs/screenshots/saber-4.webp" alt="Saber match results and Patch Notes" width="48%" />
</details>

### <img src="src/assets/modes/platformer.svg" width="32" alt="" /> Platformer

Clear a side-scrolling course by running in place, crouching under bars, and jumping over blocks.

**Body:** Legs and torso.

### <img src="src/assets/modes/runner.svg" width="32" alt="" /> Runner

An asymmetric duel. Player 1 steers, jumps, and dodges through the course. Player 2 leans to aim and punches when a pickup passes the reticle to grab it for 50 points. Punching an empty lane places an obstacle; a hit is worth 30 points.

**Body:** Full body for the runner, with upper-body punches for the saboteur.

![Runner's three-lane course during a two-player round](docs/screenshots/runner-2.webp)

<details>
  <summary>More Runner screenshots</summary>
  <img src="docs/screenshots/runner-1.webp" alt="Runner setup and movement guide" width="48%" />
  <img src="docs/screenshots/runner-3.webp" alt="Runner course with hazards and pickups" width="48%" />
  <img src="docs/screenshots/runner-4.webp" alt="Runner course later in the round" width="48%" />
</details>

### <img src="src/assets/modes/freeze.svg" width="32" alt="" /> Freeze

Move naturally while the game learns your baseline, then hold still. The first player whose movement breaks the freeze loses.

**Body:** Full body.

![Freeze round getting ready with a movement meter for each player](docs/screenshots/freeze-2.webp)

<details>
  <summary>See the tracking lock</summary>
  <img src="docs/screenshots/freeze-1.webp" alt="Freeze calibration with the movement meter and tracking lock" width="100%" />
</details>

### <img src="src/assets/modes/pose.svg" width="32" alt="" /> Pose

Copy the on-screen pose and hold it. Closer, steadier matches score more.

**Body:** Full body.

![Pose gameplay showing the central target and each player's live silhouette](docs/screenshots/pose-3.webp)

<details>
  <summary>More Pose screenshots</summary>
  <img src="docs/screenshots/pose-1.webp" alt="Pose setup and preview library" width="48%" />
  <img src="docs/screenshots/pose-2.webp" alt="Both players match a target with arms out" width="48%" />
  <img src="docs/screenshots/pose-4.webp" alt="Both players match a low stance" width="48%" />
  <img src="docs/screenshots/pose-5.webp" alt="Pose match results and Patch Notes" width="48%" />
</details>

## About

SKILL ISSUE is a local webcam fitness arcade for two players. Compete or cooperate across 9 movement-based games. After a two-player round, Patch Notes can change the rules for the next one.

## Codex Community Hackathon

Built for the **Codex Community Hackathon — Kochi Fitness Edition** at TinkerSpace Kochi.

## Play locally

Install dependencies and start the Vite development server:

```sh
npm install
npm run dev
```

Open the localhost URL, choose a game, enable the camera, and allow webcam access. Stand back so the camera can see the movement the selected game needs. Video stays on this device.

![Two-player setup with camera previews and player profiles](docs/screenshots/player-setup.webp)

The game starts automatically after all active players stay in frame for five continuous seconds. The portrait previews follow each player. Turn on **Solo test** on the mode screen or open `/?solo=1` to track only P1 using the full camera frame for detection. Solo rounds leave Patch Notes unchanged. Webcam access requires localhost or HTTPS.

## Deploy on Vercel

Import the repository at [vercel.com/new](https://vercel.com/new), or run `npx vercel --prod` from the project root after signing in. The included configuration builds the Vite app into `dist`; no environment variables are required for webcam play or local Patch Notes.

Vercel provides the HTTPS URL required for camera access. Live OpenAI patches are optional and require a separate HTTPS relay; the static deployment does not run the local relay in `server/`.

## Built with

- Vite, TypeScript, and Canvas 2D
- MediaPipe pose tracking
- Local webcam play
- Patch Notes with a local fallback and optional relay

Run `npm test` for the pose and game-mode checks, and `npm run build` for a production build.
