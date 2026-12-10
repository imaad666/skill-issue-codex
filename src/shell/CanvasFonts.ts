/** Canvas font stacks matching CSS tokens (self-hosted Bungee / Space Grotesk). */
export class CanvasFonts {
  static readonly display = "Bungee, Space Grotesk, sans-serif";
  static readonly body = "Space Grotesk, sans-serif";

  static title(px: number): string {
    return `400 ${Math.round(px)}px ${CanvasFonts.display}`;
  }

  static label(px: number): string {
    return `600 ${Math.round(px)}px ${CanvasFonts.body}`;
  }

  static hud(px: number): string {
    return `500 ${Math.round(px)}px ${CanvasFonts.body}`;
  }
}
