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

| Game | What you do | Body tracked |
| --- | --- | --- |
| **Boxing** | Punch, guard, and dodge in a best-of-three duel. | Upper body — arms and torso |
| **Reps** | Race through exercises; the loser chooses the next move and takes a handicap. | Full body — arms, torso, and legs |
| **just DANNCEE** | Follow the 3D dance guide through a recorded routine. | Full body — arms, torso, and legs |
| **Rhythm** | Strike the prompted move as it reaches the hit line. | Upper body — arms and torso |
| **Saber** | Swing to strike and cross your arms to guard in a knockout duel. | Upper body — arms and torso |
| **Platformer** | Run in place, crouch under bars, and jump over blocks. | Legs and torso |
| **Runner** | One player runs and dodges while the other punches to place hazards. | Full body — runner moves and saboteur punches |
| **Spells** | Trace a shape with one hand, then pause to cast it. | Upper body — hands and arms |
| **Freeze** | Move to calibrate, then stay still; the first to move loses. | Full body |
| **Pose** | Match a ghost pose and hold it steady for points. | Full body — arms, torso, and legs |
| **Keys** | Map body movements to keys and steer miniature runners. | Full body — lean, jump, squat, and punch |

*Body coverage describes the pose-tracking areas each mode reads; it is not a measure of workout intensity.*

## Games

### Boxing — Fist Fight

A best-of-three boxing duel. Throw punches, guard against incoming hits, and lean to dodge. Solo practice lets one player spar against a target.

**Body:** Upper body, including arms and torso.

### Reps — Rep Rival

Choose an exercise and race to complete repetitions. Squats, jumping jacks, high knees, air punches, and lunges are available. The loser picks the next move and gets a handicap.

**Body:** Full body, with movement from arms, torso, and legs.

### just DANNCEE

Pick a routine during camera setup and follow the 3D dancer. Solo scores your match; duo scores when both players match their guide. Routines keep their original timing and do not bundle music.

**Body:** Full body.

### Rhythm

Follow the beat lane and perform each prompted strike when it reaches the hit line. Accurate timing builds the score.

**Body:** Upper body, especially arms and torso.

### Saber

A two-player knockout duel: swing your wrists to strike and cross your arms to guard.

**Body:** Upper body, especially arms and torso.

### Platformer

Clear a side-scrolling course by running in place, crouching under bars, and jumping over blocks.

**Body:** Legs and torso.

### Runner

An asymmetric duel. Player 1 steers, jumps, and dodges through the course; Player 2 punches to place obstacles. Pickups add a few arcade twists.

**Body:** Full body for the runner, with upper-body punches for the saboteur.

### Spells

Trace a shape with one hand and pause to cast. Different shapes trigger different attacks or defenses.

**Body:** Upper body, using hand and arm movement.

### Freeze

Move naturally while the game learns your baseline, then hold still. The first player whose movement breaks the freeze loses.

**Body:** Full body.

### Pose

Copy the on-screen pose and hold it. Closer, steadier matches score more.

**Body:** Full body.

### Keys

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

Turn on **Solo test** on the mode screen or open `/?solo=1`. Solo uses the full camera frame and requires only P1's thumbs-up. P2 sends no movement or gesture inputs, and solo rounds leave Patch Notes unchanged. Webcam access requires localhost or HTTPS.

## Built with

- Vite, TypeScript, and Canvas 2D
- MediaPipe pose and gesture tracking
- Local webcam play
- Patch Notes with a local fallback and optional relay

Run `npm test` for the pose and game-mode checks, and `npm run build` for a production build.
