import { colourOf, PIN_BODY, SYMBOLS, shareOf, type LabelRow, type PinRow, type PinTypeRow } from "./Maps";

// Draws a map as one picture, with its pins, their names and its labels, the
// way the app shows them. Everything is drawn here by the app's own code.

// What the map looks like now, as the canvas on screen has it.
export type MapScene = {
  // The map's picture, at full size.
  image: HTMLImageElement;
  // The map's own size, and the part of the screen it's shown in.
  map: { wide: number; tall: number };
  screen: { wide: number; tall: number };
  // Where the screen is on the map.
  view: { x: number; y: number; zoom: number };
  // Only the pins and labels being shown (hidden types and labels left out).
  pins: PinRow[];
  labels: LabelRow[];
  types: PinTypeRow[];
  // Pin names: never, only when zoomed in (as on screen), or always.
  hideNames: boolean;
  namesNow: boolean;
  // An element on the map's page, for its colours and font.
  host: HTMLElement;
};

export type ExportChoice = { whole: boolean; key: boolean; jpeg: boolean };

// Bigger pictures than this are made smaller, so the app doesn't run out of room.
const MAX_SIDE = 16384;
const MAX_AREA = 100_000_000;
// Pixels in the picture for each pixel of pins and names on screen, at least
// (more on a screen set to a larger scale).
const SHARP = 2;

// A colour as the page shows it (light or dark), for the canvas.
function shown(host: HTMLElement, css: string) {
  const probe = document.createElement("span");
  probe.style.color = css;
  host.appendChild(probe);
  const colour = getComputedStyle(probe).color;
  probe.remove();
  return colour;
}

function roundBox(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

export function drawMap(scene: MapScene, choice: ExportChoice): HTMLCanvasElement {
  const { map, screen, view, host } = scene;
  // The part of the map to draw, in the map's own pixels; "r" is how many of
  // the picture's pixels there are for each of the map's, and "c" how many
  // for each pixel of the screen (pins and names are a fixed size there).
  let x0 = 0;
  let y0 = 0;
  let w = map.wide;
  let h = map.tall;
  let r = 1;
  let c = 1;
  if (choice.whole) {
    const fit = Math.min((screen.wide * 0.95) / map.wide, (screen.tall * 0.95) / map.tall);
    c = Math.max(1, 1 / fit);
  } else {
    x0 = Math.max(0, view.x);
    y0 = Math.max(0, view.y);
    w = Math.min(map.wide, view.x + screen.wide / view.zoom) - x0;
    h = Math.min(map.tall, view.y + screen.tall / view.zoom) - y0;
    r = Math.max(1, view.zoom);
    c = r / view.zoom;
  }
  w = Math.max(1, w);
  h = Math.max(1, h);
  // Pin names and the key are drawn at least twice their size on screen, so
  // they stay sharp when the picture is viewed close up. A small map is made
  // bigger to allow for it.
  const sharp = SHARP * Math.max(1, window.devicePixelRatio || 1);
  if (c < sharp) {
    r *= sharp / c;
    c = sharp;
  }
  const shrink = Math.min(1, MAX_SIDE / (w * r), MAX_SIDE / (h * r), Math.sqrt(MAX_AREA / (w * r * h * r)));
  r *= shrink;
  c *= shrink;
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(w * r));
  out.height = Math.max(1, Math.round(h * r));
  const g = out.getContext("2d")!;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "high";
  // A JPEG can't be see-through: see-through parts of the map turn white.
  if (choice.jpeg) {
    g.fillStyle = "#fff";
    g.fillRect(0, 0, out.width, out.height);
  }
  g.drawImage(scene.image, x0, y0, w, h, 0, 0, out.width, out.height);

  const font = getComputedStyle(host).fontFamily;
  const bg = shown(host, "var(--bg)");
  const text = shown(host, "var(--text)");
  const colours = new Map<string, string>();
  const colourFor = (type?: PinTypeRow) => {
    const key = type?.colour ?? "";
    if (!colours.has(key)) colours.set(key, shown(host, colourOf(type?.colour ?? null)));
    return colours.get(key)!;
  };
  const at = (p: { x: number; y: number }) => ({ x: (p.x - x0) * r, y: (p.y - y0) * r });
  const typeOf = (p: PinRow) => scene.types.find((t) => t.id === p.type_id);

  // Labels: white with a black edge, like subtitles. Under the pins, as on screen.
  const longSide = Math.max(map.wide, map.tall);
  for (const l of scene.labels) {
    if (!l.text.trim()) continue;
    const size = longSide * shareOf(l.size) * r;
    const { x, y } = at(l);
    const lines = l.text.split("\n");
    g.save();
    g.translate(x, y);
    g.rotate((l.angle * Math.PI) / 180);
    g.font = `${l.italic ? "italic " : ""}${l.bold ? 700 : 400} ${size}px ${font}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineJoin = "round";
    g.strokeStyle = "#000";
    g.lineWidth = size * 0.12;
    g.shadowColor = "#000";
    g.shadowBlur = size * 0.12;
    lines.forEach((line, i) => g.strokeText(line, 0, (i - (lines.length - 1) / 2) * size * 1.15));
    g.shadowColor = "transparent";
    g.fillStyle = "#fff";
    lines.forEach((line, i) => g.fillText(line, 0, (i - (lines.length - 1) / 2) * size * 1.15));
    g.restore();
  }

  // A pin, its tip at (x, y), "k" times its size on screen.
  const body = new Path2D(PIN_BODY);
  function drawPin(x: number, y: number, k: number, type?: PinTypeRow, shadow = true) {
    const pin = colourFor(type);
    g.save();
    g.translate(x - 14 * k, y - 38 * k);
    g.scale(k, k);
    if (shadow) {
      g.shadowColor = "#0006";
      g.shadowBlur = 2 * k;
      g.shadowOffsetY = 1 * k;
    }
    g.fillStyle = pin;
    g.fill(body);
    g.shadowColor = "transparent";
    g.strokeStyle = bg;
    g.lineWidth = 1.5;
    g.stroke(body);
    g.fillStyle = bg;
    g.beginPath();
    g.arc(14, 14, type ? 9.5 : 4.5, 0, Math.PI * 2);
    g.fill();
    const sym = type && SYMBOLS.find((s) => s.name === type.symbol);
    if (sym) {
      const s = 14 / 24;
      g.translate(14 - 12 * s, 14 - 12 * s);
      g.scale(s, s);
      const path = new Path2D(sym.d);
      if (sym.lines) {
        g.strokeStyle = pin;
        g.lineWidth = 2.6;
        g.lineCap = "round";
        g.stroke(path);
      } else {
        g.fillStyle = pin;
        g.fill(path, sym.holes ? "evenodd" : "nonzero");
      }
    }
    g.restore();
  }

  // A name in its little box, as beside a pin; (x, y) is its top left.
  function drawTag(words: string, x: number, y: number, k: number, boxed = true) {
    g.save();
    g.font = `400 ${12 * k}px ${font}`;
    const wide = g.measureText(words).width + 12 * k;
    if (boxed) {
      g.shadowColor = "#0004";
      g.shadowBlur = 3 * k;
      g.shadowOffsetY = 1 * k;
      g.globalAlpha = 0.88;
      g.fillStyle = bg;
      roundBox(g, x, y, wide, 18 * k, 4 * k);
      g.fill();
      g.globalAlpha = 1;
      g.shadowColor = "transparent";
    }
    g.fillStyle = text;
    g.textBaseline = "middle";
    g.fillText(words, x + 6 * k, y + 9 * k);
    g.restore();
    return wide;
  }

  const names = choice.whole ? !scene.hideNames : scene.namesNow;
  for (const p of scene.pins) {
    const { x, y } = at(p);
    drawPin(x, y, c, typeOf(p));
    if (names && p.name.trim()) drawTag(p.name, x + 16 * c, y - 36 * c, c);
  }

  // The key: each kind of pin in the picture, in the bottom left corner.
  if (choice.key) {
    const inside = (p: PinRow) => {
      const { x, y } = at(p);
      return x >= 0 && y >= 0 && x <= out.width && y <= out.height;
    };
    const drawn = scene.pins.filter(inside);
    const rows: { name: string; type?: PinTypeRow }[] = scene.types
      .filter((t) => drawn.some((p) => p.type_id === t.id))
      .map((t) => ({ name: t.name || "Unnamed type", type: t }));
    if (drawn.some((p) => !typeOf(p))) rows.push({ name: "Pin" });
    if (rows.length) {
      const k = c;
      const row = 26 * k;
      const pad = 8 * k;
      g.save();
      g.font = `400 ${12 * k}px ${font}`;
      const wide = Math.max(...rows.map((x) => g.measureText(x.name).width)) + 12 * k + 22 * k + pad * 2;
      g.restore();
      const tall = rows.length * row + pad * 2 - 4 * k;
      const left = 12 * k;
      const top = out.height - 12 * k - tall;
      g.save();
      g.shadowColor = "#0005";
      g.shadowBlur = 6 * k;
      g.shadowOffsetY = 1 * k;
      g.globalAlpha = 0.9;
      g.fillStyle = bg;
      roundBox(g, left, top, wide, tall, 6 * k);
      g.fill();
      g.restore();
      rows.forEach((x, i) => {
        const y = top + pad + i * row;
        // The pin at 60%, its tip at the bottom of its row.
        drawPin(left + pad + 9 * k, y + 22 * k, 0.6 * k, x.type, false);
        drawTag(x.name, left + pad + 16 * k, y + 2 * k, k, false);
      });
    }
  }
  return out;
}