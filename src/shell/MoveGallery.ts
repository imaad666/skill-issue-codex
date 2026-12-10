import type { ModeId } from "../modes/Mode";
import { Keys } from "../modes/Keys";
import { Pose } from "../modes/Pose";
import { PoseTargetGuide } from "../modes/PoseTargetGuide";
import { ExerciseDemo, ExerciseMenu, RepRival } from "../modes/RepRival";
import { Spells } from "../modes/Spells";

type GalleryMode = "reps" | "pose" | "keys" | "spells";
type Preview = { label: string; draw: (ctx: CanvasRenderingContext2D) => void };

export class MoveGallery {
  private static readonly TITLES: Record<GalleryMode, string> = {
    reps: "Exercise library", pose: "Pose library", keys: "Gesture library", spells: "Spell library",
  };

  static supports(mode: ModeId | null): mode is GalleryMode {
    return mode !== null && Object.hasOwn(this.TITLES, mode);
  }

  private static previews(mode: GalleryMode): Preview[] {
    switch (mode) {
      case "reps":
        return ExerciseMenu.ALL.map(({ id, label }) => ({
          label, draw: (ctx) => ExerciseDemo.draw(ctx, id, 0, 0, ctx.canvas.width, ctx.canvas.height, true),
        }));
      case "pose":
        return Pose.MOVES.map((target) => ({ label: target.label, draw: (ctx) => PoseTargetGuide.drawPreview(ctx, target) }));
      case "keys":
        return Keys.GESTURES.map(({ key, label }) => ({ label, draw: (ctx) => Keys.drawPreview(ctx, key) }));
      case "spells":
        return Spells.previewMoves().map(({ gesture, label }) => ({ label, draw: (ctx) => Spells.drawPreview(ctx, gesture) }));
    }
  }

  static markup(mode: GalleryMode, circuit = false): string {
    return `
      <section class="move-gallery" data-move-gallery="${mode}" aria-label="Move previews">
        <header class="move-gallery__header">
          <h3>${circuit ? "Circuit lineup" : this.TITLES[mode]}</h3>
          <div class="move-gallery__nav">
            <button class="btn" data-move-prev data-no-dither type="button" aria-controls="move-gallery-track" aria-disabled="true" aria-label="Previous move">Prev</button>
            <button class="btn" data-move-next data-no-dither type="button" aria-controls="move-gallery-track" aria-label="Next move">Next</button>
          </div>
        </header>
        <ol class="move-gallery__track" id="move-gallery-track" tabindex="0" aria-label="Move visuals">
          ${this.previews(mode).map(({ label }) => `<li class="move-gallery__item"${mode === "reps" ? ` data-exercise="${label}"` : ""}>
            <figure>
              <canvas width="240" height="188" aria-hidden="true"></canvas>
              <figcaption>${label}${circuit ? ` <small>${RepRival.SET_MS / 1000}s</small>` : ""}</figcaption>
            </figure>
          </li>`).join("")}
        </ol>
      </section>`;
  }

  static mount(root: HTMLElement): () => void {
    const gallery = root.querySelector<HTMLElement>("[data-move-gallery]");
    if (!gallery) return () => {};
    const track = gallery.querySelector<HTMLOListElement>(".move-gallery__track")!;
    const prev = gallery.querySelector<HTMLButtonElement>("[data-move-prev]")!;
    const next = gallery.querySelector<HTMLButtonElement>("[data-move-next]")!;
    const previews = this.previews(gallery.dataset.moveGallery as GalleryMode);
    track.querySelectorAll("canvas").forEach((canvas, i) => {
      const ctx = canvas.getContext("2d");
      if (ctx) previews[i]?.draw(ctx);
    });

    const sync = () => {
      prev.setAttribute("aria-disabled", String(track.scrollLeft <= 1));
      next.setAttribute("aria-disabled", String(track.scrollLeft >= track.scrollWidth - track.clientWidth - 1));
    };
    const move = (direction: -1 | 1) => {
      const first = track.children[0] as HTMLElement;
      const second = track.children[1] as HTMLElement;
      track.scrollBy({
        left: direction * (second.offsetLeft - first.offsetLeft),
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
      sync();
    };
    prev.addEventListener("click", () => move(-1));
    next.addEventListener("click", () => move(1));
    track.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      move(event.key === "ArrowLeft" ? -1 : 1);
    });
    track.addEventListener("scroll", sync, { passive: true });
    const resize = new ResizeObserver(sync);
    resize.observe(track);
    sync();
    return () => resize.disconnect();
  }
}
