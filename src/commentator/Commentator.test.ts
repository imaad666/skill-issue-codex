import assert from "node:assert/strict";
import { test } from "node:test";
import { Commentator } from "./Commentator";
import { RoastAudio } from "./RoastAudio";
import { RoastClips, type RoastClip } from "./RoastClips";

test("the commentator applies one cooldown across both players and still calls results", () => {
  const calls: RoastClip[] = [];
  const commentator = new Commentator({
    prepare() {}, play(clip) { calls.push(clip); }, speak() {}, stopPlayers() {}, stopAll() {},
  });
  commentator.beginMatch();
  commentator.feedback({ player: "p1", kind: "boxing-hit" });
  commentator.feedback({ player: "p2", kind: "boxing-hit" });
  assert.deepEqual(calls.map(({ player }) => player), ["p1"]);
  assert.match(commentator.getLine(), /Player one/);
  commentator.matchEnd("p2");
  assert.match(calls.at(-1)!.id, /result\/p2$/);
});

test("speech, gameplay clips and results share one voice with no queue", (t) => {
  class Source {
    onended?: () => void;
    start() {}
    stop() {}
    connect(node: unknown) { return node; }
    disconnect() {}
  }
  const sources: Source[] = [];
  const gain = { gain: { value: 1 }, connect() {}, disconnect() {} };
  let now = 0;
  const audio = new RoastAudio(() => now);
  class Utterance {
    onend?: () => void;
    onerror?: () => void;
  }
  const utterances: Utterance[] = [];
  let cancellations = 0;
  const speech = {
    speak: (utterance: Utterance) => utterances.push(utterance),
    cancel: () => { cancellations++; },
    speaking: false,
    pending: false,
  };
  for (const [key, value] of Object.entries({ window: { speechSynthesis: speech }, SpeechSynthesisUtterance: Utterance })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  Object.assign(audio, {
    context: {
      state: "running",
      destination: {},
      createGain: () => gain,
      createBufferSource: () => {
        const source = new Source();
        sources.push(source);
        return source;
      },
    },
    sprite: {},
  });
  const p1 = RoastClips.forFeedback({ player: "p1", kind: "boxing-hit" }, "english");
  const p2 = RoastClips.forFeedback({ player: "p2", kind: "boxing-hit" }, "english");
  const result = RoastClips.forResult("p2", "english");
  audio.speak("First roast");
  audio.speak("Do not queue");
  audio.play(p2);
  assert.equal(utterances.length, 1);
  assert.equal(sources.length, 0);
  audio.stopPlayers();
  assert.equal(cancellations, 1);
  audio.play(result);
  assert.equal(sources.length, 0);
  now += 600;
  audio.play(p1);
  utterances[0]!.onerror?.(); // Late cancellation event cannot unlock the recorded clip.
  audio.speak("Do not interrupt recorded voice");
  audio.play(result);
  assert.equal(utterances.length, 1);
  assert.equal(sources.length, 1);
  sources[0]!.onended?.();
  audio.play(result);
  assert.equal(sources.length, 1);
  now += 600;
  audio.play(result);
  audio.stopPlayers();
  audio.play(p2);
  assert.equal(sources.length, 2);
  sources[1]!.onended?.();
  now += 600;
  speech.pending = true;
  audio.play(p2);
  assert.equal(sources.length, 2);
  speech.pending = false;
  audio.play(p2);
  assert.equal(sources.length, 3);
});
