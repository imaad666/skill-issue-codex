/** A low-resolution canvas is the pixel grid; CSS scales it without smoothing. */
export class DitherWave {
  private static readonly BAYER = [
    0, 8, 2, 10,
    12, 4, 14, 6,
    3, 11, 1, 9,
    15, 7, 13, 5,
  ];
  private static readonly reduced = "(prefers-reduced-motion: reduce)";
  private static readonly attached = new WeakSet<HTMLElement>();

  static attach(root: HTMLElement): void {
    if (DitherWave.attached.has(root)) return;
    DitherWave.attached.add(root);
    let pending = false;
    let replaying = false;
    root.addEventListener("click", (event) => {
      const target = event.target instanceof Element
        ? event.target.closest<HTMLElement>("button, [data-dither-tap]")
        : null;
      if (!target || !root.contains(target) || target.matches(":disabled, [aria-disabled=true], [data-no-dither]") || replaying) return;
      if (pending) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if (matchMedia(DitherWave.reduced).matches) return;

      // Keep the camera request inside the original user gesture.
      if (target.matches("[data-act=camera]")) {
        void DitherWave.play(target);
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      pending = true;
      void DitherWave.play(target).finally(() => {
        pending = false;
        if (!root.contains(target) || target.matches(":disabled, [aria-disabled=true]")) return;
        replaying = true;
        try {
          target.click();
        } finally {
          replaying = false;
        }
      });
    }, true);
  }

  static async play(el: HTMLElement, opts: { duration?: number; color?: [number, number, number] } = {}): Promise<void> {
    const motion = matchMedia(DitherWave.reduced);
    if (motion.matches) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(rect.width / 3);
    canvas.height = Math.ceil(rect.height / 3);
    canvas.className = "tap-dither";
    canvas.setAttribute("aria-hidden", "true");
    canvas.style.width = `${rect.width}px`;
    canvas.style.height = `${rect.height}px`;
    canvas.style.borderRadius = getComputedStyle(el).borderRadius;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { width, height } = canvas;
    const pixels = ctx.createImageData(width, height);
    const positions = new Float32Array(width * height);
    const color = opts.color ?? (el.matches(".btn--danger") ? [255, 91, 66] : [184, 255, 53]);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        positions[i] = (x / width) * 0.83 + (y / height) * 0.17 +
          (DitherWave.BAYER[(y & 3) * 4 + (x & 3)]! - 7.5) * 0.014;
        pixels.data.set(color, i * 4);
      }
    }

    document.body.append(canvas);
    const started = performance.now();
    const duration = opts.duration ?? 560;
    let frameId = 0;
    let timer = 0;
    try {
      await new Promise<void>((resolve) => {
        timer = window.setTimeout(resolve, duration);
        const frame = (now: number): void => {
          const t = (now - started) / duration;
          if (t >= 1 || motion.matches || !el.isConnected) return resolve();
          const current = el.getBoundingClientRect();
          canvas.style.left = `${current.left}px`;
          canvas.style.top = `${current.top}px`;
          const wave = t * 1.48 - 0.24;
          for (let i = 0; i < positions.length; i++) {
            const distance = wave - positions[i]!;
            pixels.data[i * 4 + 3] = distance < 0 || distance > 0.36
              ? 0 : distance < 0.115 ? 215 : Math.floor(145 * (0.36 - distance) / 0.245);
          }
          ctx.putImageData(pixels, 0, 0);
          frameId = requestAnimationFrame(frame);
        };
        frameId = requestAnimationFrame(frame);
      });
    } finally {
      cancelAnimationFrame(frameId);
      clearTimeout(timer);
      canvas.remove();
    }
  }
}
