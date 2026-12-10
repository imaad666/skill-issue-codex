import type { ModeId } from "../modes/Mode";
import { Pose } from "../modes/Pose";
import { PoseTargetGuide } from "../modes/PoseTargetGuide";
import { ExerciseDemo, ExerciseMenu, RepRival } from "../modes/RepRival";

export class MoveGallery {
  static supports(mode: ModeId | null): mode is "reps" | "pose" {
    return mode === "reps" || mode === "pose";
  }

  static markup(mode: "reps" | "pose", circuit = false): string {
    const names = mode === "reps" ? ExerciseMenu.ALL.map(({ label }) => label) : Pose.MOVES.map(({ label }) => label);
    return `
      <section class="move-gallery" data-move-gallery="${mode}" aria-label="Move previews">
        <header class="move-gallery__header">
          <h3>${circuit ? "Circuit lineup" : mode === "reps" ? "Exercise library" : "Pose library"}</h3>
          <div class="move-gallery__nav">
            <button class="btn" data-move-prev data-no-dither type="button" aria-controls="move-gallery-track" aria-disabled="true" aria-label="Previous move">Prev</button>
            <button class="btn" data-move-next data-no-dither type="button" aria-controls="move-gallery-track" aria-label="Next move">Next</button>
          </div>
        </header>
        <ol class="move-gallery__track" id="move-gallery-track" tabindex="0" aria-label="Move visuals">
          ${names.map((name) => `<li class="move-gallery__item"${mode === "reps" ? ` data-exercise="${name}"` : ""}>
            <figure>
              <canvas width="240" height="188" aria-hidden="true"></canvas>
              <figcaption>${name}${circuit ? ` <small>${RepRival.SET_MS / 1000}s</small>` : ""}</figcaption>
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
    track.querySelectorAll("canvas").forEach((canvas, i) => {
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      if (gallery.dataset.moveGallery === "reps") {
        ExerciseDemo.draw(ctx, ExerciseMenu.ALL[i]!.id, 0, 0, canvas.width, canvas.height, true);
      } else {
        PoseTargetGuide.drawPreview(ctx, Pose.MOVES[i]!);
      }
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
