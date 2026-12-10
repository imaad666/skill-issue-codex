<p align="center">
  <img src="docs/codex-community-hackathon-kochi.png" alt="Codex Community Hackathon Kochi" width="320" />
</p>

<p align="center">
  <img src="docs/skill-issue-wordmark.png" alt="SKILL ISSUE" width="720" />
</p>

<p align="center">
  note from Imaad - "a powerpacked catalogue to keep you moving, grooving, fuming and working on fine tuning that body of yours. I just hope you have a buddy to play with, because that's the only requirement."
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
| <img src="src/assets/modes/runner.svg" width="40" alt="" /> | **Runner** | One player runs and dodges while the other punches to place hazards. | Full body — runner moves and saboteur punches |
| <img src="src/assets/modes/spells.svg" width="40" alt="" /> | **Spells** | Trace a shape with one hand, then pause to cast it. | Upper body — hands and arms |
| <img src="src/assets/modes/freeze.svg" width="40" alt="" /> | **Freeze** | Move to calibrate, then stay still; the first to move loses. | Full body |
| <img src="src/assets/modes/pose.svg" width="40" alt="" /> | **Pose** | Match a ghost pose and hold it steady for points. | Full body — arms, torso, and legs |
| <img src="src/assets/modes/keys.svg" width="40" alt="" /> | **Keys** | Map body movements to keys and steer miniature runners. | Full body — lean, jump, squat, and punch |

*Body coverage describes the pose-tracking areas each mode reads; it is not a measure of workout intensity.*

## Games

### <img src="src/assets/modes/fist-fight.svg" width="32" alt="" /> Boxing — Fist Fight

A best-of-three boxing duel. Throw punches, guard against incoming hits, and lean to dodge. Solo practice lets one player spar against a target.

**Body:** Upper body, including arms and torso.

### <img src="src/assets/modes/rep-rival.svg" width="32" alt="" /> Reps — Rep Rival

Choose an exercise and race to complete repetitions. In solo, the lineup shows all five 15-second sets: squats, jumping jacks, high knees, air punches, and lunges. In duo, the loser picks the next move and gets a handicap.

**Body:** Full body, with movement from arms, torso, and legs.

### <img src="src/assets/modes/just-dance.svg" width="32" alt="" /> JUST DANCE

Pick a routine during camera setup and follow the 3D dancer. Both players follow the same guide and get separate match meters, judgments, and scores. Routines keep their original timing and do not bundle music.

**Body:** Full body.

### <img src="src/assets/modes/rhythm.svg" width="32" alt="" /> Rhythm

Follow the beat lane, with one cue per second. Finish the move as it reaches your hit line: cross your forearms to block, drive your fist up for an uppercut, or sweep it across your chest for a hook.

**Body:** Upper body, especially arms and torso.

### <img src="src/assets/modes/saber.svg" width="32" alt="" /> Saber

A two-player knockout duel: sweep your hand to strike and cross your arms to guard. In solo, target HP, hits, and total damage show whether your swings landed.

To use a phone as P1's saber, open `/?saber-marker=1` on the phone using the game's deployed URL or your computer's LAN address (not `localhost` on the phone). Enable **P1 phone tracking** in the game. Turn up screen brightness, face the magenta screen toward the webcam, and keep your wrist visible. The webcam follows the marker; no phone sensors or pairing are required.

**Body:** Upper body, especially arms and torso.

### <img src="src/assets/modes/platformer.svg" width="32" alt="" /> Platformer

Clear a side-scrolling course by running in place, crouching under bars, and jumping over blocks.

**Body:** Legs and torso.

### <img src="src/assets/modes/runner.svg" width="32" alt="" /> Runner

An asymmetric duel. Player 1 steers, jumps, and dodges through the course; Player 2 punches to place obstacles. Pickups add a few arcade twists.

**Body:** Full body for the runner, with upper-body punches for the saboteur.

### <img src="src/assets/modes/spells.svg" width="32" alt="" /> Spells

Trace a shape with one hand and pause to cast. Start with Bolt: draw a wide straight line, then hold still for a moment. The game reports whether the spell cast or tracking lost your hand. If your wrist keeps disappearing, face a light.

**Body:** Upper body, using hand and arm movement.

### <img src="src/assets/modes/freeze.svg" width="32" alt="" /> Freeze

Move naturally while the game learns your baseline, then hold still. The first player whose movement breaks the freeze loses.

**Body:** Full body.

### <img src="src/assets/modes/pose.svg" width="32" alt="" /> Pose

Copy the on-screen pose and hold it. Closer, steadier matches score more.

**Body:** Full body.

### <img src="src/assets/modes/keys.svg" width="32" alt="" /> Keys

Perform movements to press mapped keys and control the miniature runners. Lean, jump, squat, and punch to play.

**Body:** Full body.

## About

SKILL ISSUE is a local webcam fitness arcade for two players. Compete or cooperate across 11 movement-based games. After a two-player round, Patch Notes can change the rules for the next one.

## Codex Community Hackathon

Built for the **Codex Community Hackathon — Kochi Fitness Edition** at TinkerSpace Kochi.

## Play locally

Install dependencies and start the Vite development server:

```sh
npm install
npm run dev
```

Open the localhost URL, choose a game, enable the camera, and allow webcam access. Stand back so the camera can see the movement the selected game needs. Video stays on this device.

The game starts automatically after all active players stay in frame for five continuous seconds. Turn on **Solo test** on the mode screen or open `/?solo=1` to use the full camera frame and track only P1. Solo rounds leave Patch Notes unchanged. Webcam access requires localhost or HTTPS.

## Built with

- Vite, TypeScript, and Canvas 2D
- MediaPipe pose tracking
- Local webcam play
- Patch Notes with a local fallback and optional relay

Run `npm test` for the pose and game-mode checks, and `npm run build` for a production build.
