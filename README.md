# SKILL ISSUE

## About

SKILL ISSUE is a webcam fitness arcade for two players. Compete or cooperate in movement-based games, then watch **Patch Notes** change the rules after each round.

## Hackathon

Built for the Codex Community Hackathon Kochi — Fitness Edition, at TinkerSpace Kochi.

## What’s inside

- Vite, TypeScript, and Canvas 2D
- Webcam pose tracking with MediaPipe
- Eleven movement-based game modes
- Patch Notes, a roast commentator, and an optional local patch service

## Play locally

Run `npm install` and `npm run dev`, then open the localhost URL. Choose a mode, select **Enable camera**, and allow webcam access. Stand far enough back that both players' heads and feet are visible. Player 1 takes the left screen and Player 2 takes the right. Both hold a thumbs-up until their ready meters fill. Video stays on the device.

Webcam access requires localhost or HTTPS. For a developer-only preview, open `?debug=1`, choose a mode, and select **Start debug feed**.

Run `npm test` for pose and calibration regressions and `npm run build` for the production bundle.
