// The deliberately terrible 2001 homepage. It is drawn on a canvas instead of
// built from HTML so that the very same pixels can be printed onto the cubes.

type Rect = { x: number; y: number; w: number; h: number };
type Draw = (ctx: CanvasRenderingContext2D, t: number) => void;
/** A blinking or scrolling part of the page, with its position in device pixels. */
type Live = { x: number; y: number; tile: CanvasRenderingContext2D; draw: Draw };

/** Kept in main memory: these canvases are read back and uploaded, never composited. */
const surface = (canvas: HTMLCanvasElement) =>
  canvas.getContext("2d", { alpha: false, willReadFrequently: true }) as CanvasRenderingContext2D;

// The font only holds the characters used in this file. New ones need a new subset.
const COMIC = `"Comic Relief", "Comic Sans MS", "Chalkboard SE", cursive`;
const TIMES = `"Times New Roman", Times, serif`;
const RAINBOW = ["#ff0000", "#ff9900", "#ffff00", "#00ff00", "#00ffff", "#3366ff", "#ff00ff"];

export class OldPage {
  readonly canvas = document.createElement("canvas");
  /** Regions that blink or scroll; everything else is drawn once. */
  private readonly live: Live[] = [];
  /** The button everybody should click. */
  button: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private readonly ctx: CanvasRenderingContext2D;
  private width = 1;
  private height = 1;
  private dpr = 1;

  constructor() {
    this.ctx = surface(this.canvas);
  }

  layout(width: number, height: number, dpr: number) {
    this.width = width;
    this.height = height;
    this.dpr = dpr;
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.live.length = 0;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.paint(this.ctx);
    this.tick(0);
  }

  /** Redraws the moving parts and reports each of them, so only they have to be uploaded again. */
  tick(t: number, changed?: (tile: HTMLCanvasElement, x: number, y: number) => void) {
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (const { x, y, tile, draw } of this.live) {
      tile.save();
      draw(tile, t);
      tile.restore();
      this.ctx.drawImage(tile.canvas, x, y);
      changed?.(tile.canvas, x, y);
    }
  }

  /** The colour under a screen position, for the "that's your colour now" moment. */
  pixel(x: number, y: number): [number, number, number] {
    const px = Math.min(this.canvas.width - 1, Math.max(0, Math.round(x * this.dpr)));
    const py = Math.min(this.canvas.height - 1, Math.max(0, Math.round(y * this.dpr)));
    const [r, g, b] = this.ctx.getImageData(px, py, 1, 1).data;
    return [r, g, b];
  }

  // --- drawing ---------------------------------------------------------------

  private paint(ctx: CanvasRenderingContext2D) {
    const { width: W, height: H } = this;
    this.stars(ctx, W, H);
    const narrow = W < 680;
    const design = narrow ? { w: 390, h: 760 } : { w: 1000, h: 806 };
    const k = Math.min(narrow ? 1.4 : 1.45, (W - (narrow ? 0 : 24)) / design.w, (H - 8) / design.h);
    const ox = (W - design.w * k) / 2;
    const oy = Math.max(4, (H - design.h * k) / 2);
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(k, k);
    // Regions are registered in design units and rendered in device pixels.
    const scale = k * this.dpr;
    const region = (r: Rect, draw: Draw) => {
      const left = (ox + r.x * k) * this.dpr;
      const top = (oy + r.y * k) * this.dpr;
      const x = Math.round(left);
      const y = Math.round(top);
      const canvas = document.createElement("canvas");
      canvas.width = Math.min(this.canvas.width - x, Math.round(left + r.w * scale) - x);
      canvas.height = Math.min(this.canvas.height - y, Math.round(top + r.h * scale) - y);
      const tile = surface(canvas);
      tile.scale(canvas.width / r.w, canvas.height / r.h);
      this.live.push({ x, y, tile, draw });
    };
    const button = narrow ? this.narrow(ctx, region) : this.wide(ctx, region);
    ctx.restore();
    this.button = { x: ox + button.x * k, y: oy + button.y * k, w: button.w * k, h: button.h * k };
  }

  private stars(ctx: CanvasRenderingContext2D, W: number, H: number) {
    const tile = document.createElement("canvas");
    tile.width = tile.height = 128;
    const c = tile.getContext("2d") as CanvasRenderingContext2D;
    c.fillStyle = "#000066";
    c.fillRect(0, 0, 128, 128);
    const dots: Array<[number, number, number, string]> = [
      [12, 18, 2, "#ffffff"], [44, 7, 1, "#ffff99"], [71, 30, 2, "#99ffff"], [103, 14, 1, "#ffffff"],
      [28, 52, 1, "#ff99ff"], [58, 66, 3, "#ffffff"], [92, 58, 1, "#ffffff"], [118, 77, 2, "#ffff66"],
      [16, 92, 2, "#99ffff"], [40, 110, 1, "#ffffff"], [77, 98, 1, "#ffffff"], [104, 116, 2, "#ff99ff"],
    ];
    for (const [x, y, s, color] of dots) {
      c.fillStyle = color;
      c.fillRect(x, y, s, s);
      if (s > 2) {
        c.fillRect(x - 3, y + 1, 9, 1);
        c.fillRect(x + 1, y - 3, 1, 9);
      }
    }
    ctx.fillStyle = ctx.createPattern(tile, "repeat") as CanvasPattern;
    ctx.fillRect(0, 0, W, H);
  }

  private bevel(ctx: CanvasRenderingContext2D, r: Rect, depth: number, fill: string, light = "#ffffff", dark = "#555555") {
    const { x, y, w, h } = r;
    ctx.fillStyle = dark;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = light;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w - depth, y + depth);
    ctx.lineTo(x + depth, y + h - depth);
    ctx.lineTo(x, y + h);
    ctx.fill();
    ctx.fillStyle = fill;
    ctx.fillRect(x + depth, y + depth, w - depth * 2, h - depth * 2);
  }

  private text(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, font: string, fill: string, align: CanvasTextAlign = "center") {
    ctx.font = font;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = fill;
    ctx.fillText(value, x, y);
  }

  /** WordArt: a wavy rainbow with an extruded shadow. Peak design. */
  private wordArt(ctx: CanvasRenderingContext2D, value: string, cx: number, cy: number, size: number, wave: number) {
    ctx.save();
    ctx.font = `700 ${size}px ${COMIC}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const chars = Array.from(value);
    const widths = chars.map((ch) => ctx.measureText(ch).width);
    const total = widths.reduce((sum, w) => sum + w, 0);
    const place = (draw: (ch: string, x: number, y: number) => void) => {
      let x = cx - total / 2;
      chars.forEach((ch, i) => {
        const p = (x + widths[i] / 2 - (cx - total / 2)) / total;
        ctx.save();
        ctx.translate(x + widths[i] / 2, cy + Math.sin(p * Math.PI * 2) * wave);
        ctx.rotate(Math.cos(p * Math.PI * 2) * wave * 0.008);
        draw(ch, -widths[i] / 2, 0);
        ctx.restore();
        x += widths[i];
      });
    };
    for (let d = Math.round(size * 0.12); d > 0; d -= 1) {
      ctx.fillStyle = d > size * 0.09 ? "#1a0033" : "#7a1fa2";
      place((ch, x, y) => ctx.fillText(ch, x + d, y + d));
    }
    ctx.lineJoin = "round";
    ctx.lineWidth = size * 0.09;
    ctx.strokeStyle = "#ffffff";
    place((ch, x, y) => ctx.strokeText(ch, x, y));
    const gradient = ctx.createLinearGradient(0, -size * 0.45, 0, size * 0.45);
    gradient.addColorStop(0, "#ffff00");
    gradient.addColorStop(0.42, "#ff8a00");
    gradient.addColorStop(0.62, "#ff0055");
    gradient.addColorStop(1, "#b300ff");
    ctx.fillStyle = gradient;
    place((ch, x, y) => ctx.fillText(ch, x, y));
    ctx.restore();
  }

  private rainbow(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    const gradient = ctx.createLinearGradient(x, 0, x + w, 0);
    RAINBOW.forEach((color, i) => gradient.addColorStop(i / (RAINBOW.length - 1), color));
    ctx.fillStyle = gradient;
    ctx.fillRect(x, y, w, h);
  }

  private barricade(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    ctx.save();
    ctx.fillStyle = "#c0c0c0";
    ctx.fillRect(x + w * 0.12, y, 5, h * 1.9);
    ctx.fillRect(x + w * 0.88 - 5, y, 5, h * 1.9);
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.fillStyle = "#ffcc00";
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = "#000000";
    for (let i = -h; i < w + h; i += h * 1.15) {
      ctx.beginPath();
      ctx.moveTo(x + i, y + h);
      ctx.lineTo(x + i + h * 0.58, y + h);
      ctx.lineTo(x + i + h * 1.58, y);
      ctx.lineTo(x + i + h, y);
      ctx.fill();
    }
    ctx.restore();
  }

  private counter(ctx: CanvasRenderingContext2D, cx: number, y: number) {
    this.text(ctx, "VISITORS", cx, y, `700 13px ${COMIC}`, "#ffffff");
    Array.from("000042").forEach((digit, i) => {
      const x = cx - 57 + i * 19;
      this.bevel(ctx, { x, y: y + 13, w: 18, h: 26 }, 2, "#111111", "#888888", "#333333");
      this.text(ctx, digit, x + 9, y + 27, `700 19px "Courier New", monospace`, "#ff3300");
    });
  }

  private badge(ctx: CanvasRenderingContext2D, x: number, y: number, top: string, bottom: string, fill: string, ink: string) {
    this.bevel(ctx, { x, y, w: 104, h: 36 }, 2, fill, "#ffffff", "#333333");
    this.text(ctx, top, x + 52, y + 13, `700 11px ${TIMES}`, ink);
    this.text(ctx, bottom, x + 52, y + 25, `700 11px ${TIMES}`, ink);
  }

  private marquee(ctx: CanvasRenderingContext2D, w: number, h: number, t: number, size: number) {
    const message = "WELCOME TO MY AWESOME PORTFOLIO!!!   ★   BEST VIEWED IN NETSCAPE NAVIGATOR 4.0 AT 800x600   ★   PLEASE DO NOT CLICK ANYTHING   ★   ";
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, w, h);
    ctx.font = `700 ${size}px ${TIMES}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#00ff00";
    const length = ctx.measureText(message).width;
    for (let x = -((t * 85) % length); x < w; x += length) ctx.fillText(message, x, h / 2 + 1);
  }

  private bigButton(ctx: CanvasRenderingContext2D, w: number, h: number, t: number) {
    const lit = Math.floor(t * 2.4) % 2 === 0;
    this.bevel(ctx, { x: 0, y: 0, w, h }, 5, lit ? "#00cc00" : "#ff00cc", lit ? "#aaffaa" : "#ffaaee", lit ? "#005500" : "#660055");
    this.text(ctx, "CLICK HERE!!!", w / 2 + 1.5, h / 2 + 2.5, `700 ${h * 0.44}px ${COMIC}`, "#000000");
    this.text(ctx, "CLICK HERE!!!", w / 2, h / 2 + 1, `700 ${h * 0.44}px ${COMIC}`, "#ffff00");
  }

  private burst(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, label: string) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.25);
    ctx.beginPath();
    for (let i = 0; i < 24; i += 1) {
      const a = (i / 24) * Math.PI * 2;
      const d = i % 2 ? r * 0.68 : r;
      ctx.lineTo(Math.cos(a) * d, Math.sin(a) * d);
    }
    ctx.closePath();
    ctx.fillStyle = "#ff0000";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#ffff00";
    ctx.stroke();
    this.text(ctx, label, 0, 1, `700 ${r * 0.5}px ${COMIC}`, "#ffff00");
    ctx.restore();
  }

  private skills(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, row: number, size: number) {
    const rows = [
      ["My Skills", "HTML, React, Java, Python"],
      ["Status", "● ONLINE"],
      ["E-Mail", "vc@deflow.at"],
    ];
    this.bevel(ctx, { x: x - 4, y: y - 4, w: w + 8, h: row * 3 + 12 }, 3, "#808080", "#ffffff", "#444444");
    rows.forEach(([name, value], i) => {
      const top = y + i * (row + 1);
      const split = Math.round(w * 0.32);
      ctx.fillStyle = "#ffff00";
      ctx.fillRect(x, top, split - 1, row);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(x + split, top, w - split, row);
      this.text(ctx, name, x + 10, top + row / 2 + 1, `700 ${size}px ${COMIC}`, "#000000", "left");
      this.text(ctx, value, x + split + 10, top + row / 2 + 1, `700 ${size}px ${COMIC}`, i === 1 ? "#008800" : "#000099", "left");
    });
  }

  private wide(ctx: CanvasRenderingContext2D, region: (r: Rect, draw: Draw) => void) {
    this.wordArt(ctx, "Florian's Homepage", 500, 66, 84, 11);

    // Marquee
    this.bevel(ctx, { x: 60, y: 140, w: 880, h: 40 }, 4, "#000000", "#dddddd", "#666666");
    region({ x: 64, y: 144, w: 872, h: 32 }, (c, t) => this.marquee(c, 872, 32, t, 20));

    // Table layout, obviously
    this.bevel(ctx, { x: 60, y: 196, w: 880, h: 552 }, 6, "#c0c0c0", "#ffffff", "#4d4d4d");
    ctx.fillStyle = "#008080";
    ctx.fillRect(70, 206, 196, 532);
    ctx.fillStyle = "#0000aa";
    ctx.fillRect(272, 206, 658, 532);

    this.text(ctx, "~ MENU ~", 168, 230, `700 20px ${COMIC}`, "#ffff00");
    ["HOME", "ABOUT ME", "MY PROJECTZ", "GUESTBOOK", "WEBRING >>"].forEach((label, i) => {
      const y = 250 + i * 42;
      this.bevel(ctx, { x: 86, y, w: 164, h: 34 }, 3, "#c0c0c0", "#ffffff", "#666666");
      this.text(ctx, label, 168, y + 18, `700 14px ${COMIC}`, "#0000ee");
      const w = ctx.measureText(label).width;
      ctx.fillRect(168 - w / 2, y + 26, w, 1.5);
    });
    this.counter(ctx, 168, 484);
    this.badge(ctx, 116, 540, "BEST VIEWED IN", "800x600", "#000000", "#00ff00");
    this.badge(ctx, 116, 582, "MADE WITH", "NOTEPAD", "#ffffcc", "#990000");
    this.badge(ctx, 116, 624, "100%", "TABLES", "#ff66cc", "#000066");
    this.badge(ctx, 116, 666, "NO", "COOKIES!!", "#ffcc00", "#000000");

    this.barricade(ctx, 296, 226, 118, 20);
    this.barricade(ctx, 788, 226, 118, 20);
    region({ x: 424, y: 214, w: 354, h: 44 }, (c, t) => {
      c.fillStyle = "#0000aa";
      c.fillRect(0, 0, 354, 44);
      if (Math.floor(t * 1.7) % 2 === 0) this.text(c, "UNDER CONSTRUCTION!", 177, 23, `700 25px ${COMIC}`, "#ff3333");
    });

    this.text(ctx, "Hi!!! I'm Florian!!!", 604, 309, `700 54px ${COMIC}`, "#ff00ff");
    this.text(ctx, "Hi!!! I'm Florian!!!", 601, 306, `700 54px ${COMIC}`, "#00ffff");
    this.rainbow(ctx, 306, 346, 590, 34);
    this.text(ctx, "Web Developer • Programmer • AI Engineer", 601, 364, `700 19px ${COMIC}`, "#000000");

    this.text(ctx, "I make SUPER COOL Android apps and websites!! Click", 601, 408, `700 18px ${COMIC}`, "#ffff66");
    this.text(ctx, "around and don't forget to sign my guestbook :)", 601, 433, `700 18px ${COMIC}`, "#ffff66");
    this.skills(ctx, 356, 464, 490, 34, 17);

    const button = { x: 446, y: 600, w: 310, h: 74 };
    region(button, (c, t) => this.bigButton(c, button.w, button.h, t));
    this.burst(ctx, 806, 634, 42, "NEW!");
    this.text(ctx, "~ now playing: sandstorm.mid ~", 601, 708, `italic 700 16px ${TIMES}`, "#ffffff");

    this.text(ctx, "© 2001 FLORIAN • MADE WITH MICROSOFT FRONTPAGE", 500, 776, `700 14px ${TIMES}`, "#00ff00");
    return button;
  }

  private narrow(ctx: CanvasRenderingContext2D, region: (r: Rect, draw: Draw) => void) {
    this.wordArt(ctx, "Florian's", 195, 44, 58, 6);
    this.wordArt(ctx, "Homepage", 195, 108, 58, 6);

    this.bevel(ctx, { x: 10, y: 154, w: 370, h: 34 }, 3, "#000000", "#dddddd", "#666666");
    region({ x: 13, y: 157, w: 364, h: 28 }, (c, t) => this.marquee(c, 364, 28, t, 17));

    this.bevel(ctx, { x: 10, y: 198, w: 370, h: 432 }, 5, "#0000aa", "#ffffff", "#4d4d4d");
    this.barricade(ctx, 26, 216, 58, 15);
    this.barricade(ctx, 306, 216, 58, 15);
    region({ x: 90, y: 206, w: 210, h: 36 }, (c, t) => {
      c.fillStyle = "#0000aa";
      c.fillRect(0, 0, 210, 36);
      if (Math.floor(t * 1.7) % 2 === 0) this.text(c, "UNDER CONSTRUCTION!", 105, 19, `700 15.5px ${COMIC}`, "#ff3333");
    });
    this.text(ctx, "Hi!!! I'm Florian!!!", 197, 276, `700 35px ${COMIC}`, "#ff00ff");
    this.text(ctx, "Hi!!! I'm Florian!!!", 195, 274, `700 35px ${COMIC}`, "#00ffff");
    this.rainbow(ctx, 26, 304, 338, 26);
    this.text(ctx, "Web Developer • Programmer • AI", 195, 318, `700 14px ${COMIC}`, "#000000");
    ["I make SUPER COOL Android apps and", "websites!! Click around and don't", "forget to sign my guestbook :)"].forEach((line, i) =>
      this.text(ctx, line, 195, 352 + i * 21, `700 15px ${COMIC}`, "#ffff66"),
    );
    this.skills(ctx, 32, 420, 326, 28, 14);
    const button = { x: 72, y: 532, w: 246, h: 62 };
    region(button, (c, t) => this.bigButton(c, button.w, button.h, t));
    this.burst(ctx, 342, 562, 30, "NEW!");
    this.text(ctx, "~ now playing: sandstorm.mid ~", 195, 611, `italic 700 13px ${TIMES}`, "#ffffff");

    this.counter(ctx, 195, 650);
    this.badge(ctx, 24, 700, "BEST VIEWED IN", "800x600", "#000000", "#00ff00");
    this.badge(ctx, 143, 700, "100%", "TABLES", "#ff66cc", "#000066");
    this.badge(ctx, 262, 700, "NO", "COOKIES!!", "#ffcc00", "#000000");
    return button;
  }
}
