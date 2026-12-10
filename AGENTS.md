# SKILL ISSUE — agent rules

- Brand string lives in `src/brand.ts` only.
- Prefer **classes with static functions** over piles of module-level helpers.
- Modes implement `src/modes/Mode.ts`. One file per mode. Modes consume features/events — never raw landmarks.
- Patch Notes must validate RuleCards with `RuleCardSchema` before apply; reject → cached/local fallback.
- OpenAI keys only on the relay (`OPENAI_API_KEY`). Never commit secrets.
- Reuse real mechanics from inspiration repos; strip their names, logos, colours, and credits from the UI.
- Keep third-party LICENSE text only in `THIRD_PARTY_LICENSES.md`.
- Webcam via getUserMedia is the normal path. Synthetic/debug feed only with `?debug=1`.
- Use one PoseLandmarker per active player (`numPoses: 1` each), vendored under `public/models/`. Start after all active players are tracked continuously for five seconds.
- Keep commits small and readable.
