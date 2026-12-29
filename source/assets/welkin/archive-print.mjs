// Coordinates are shared by the two planes in the sleeve. The photograph
// keeps its original texture and aspect ratio, even for a very wide panorama.
export const sheetWidth = 1400;
export const sheetHeight = 1000;
export function printLayout(ratio) {
  if (!Number.isFinite(ratio) || ratio <= 0) ratio = 16 / 9;
  const portrait = ratio < 1.18;
  const wide = ratio > 2.3;
  const w = Math.min(portrait ? 900 : 1316, (portrait ? 916 : 755) * ratio);
  const h = w / ratio;
  const x = portrait ? sheetWidth - 42 - w : (sheetWidth - w) / 2;
  const y = portrait ? (sheetHeight - h) / 2 : wide ? 455 - h / 2 : 42 + (755 - h) * .48;
  return { x, y, w, h, portrait, wide };
}

const ink = '#202928';
const brass = '#98713e';
const muted = '#5c6560';
const type = '"MiSans","PingFang SC","Microsoft YaHei",sans-serif';
const numerals = '"Bahnschrift","DIN Alternate",Arial,sans-serif';
const figures = '"Times New Roman",Georgia,serif';

function brand(ctx, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  ctx.transform(1, -.42, 0, 1, 0, 0);
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = i === 1 ? brass : ink;
    ctx.fillRect(i * size * .37, i === 1 ? -size * .15 : 0, size * .215, size);
  }
  ctx.restore();
}

// A line of type is measured in its actual font before it is printed. Long
// titles can use a second line. Keep the original text for all widths.
function wrapTitle(ctx, text, available, size, rows) {
  const chars = Array.from(text);
  let lines;
  for (; size >= 28; size -= 2) {
    ctx.font = '500 ' + size + 'px ' + type;
    lines = [''];
    for (const ch of chars) {
      const line = lines.at(-1);
      if (line && ctx.measureText(line + ch).width > available && !/[，。？！；：）】》、]/u.test(ch)) {
        lines.push(ch);
      } else lines[lines.length - 1] += ch;
    }
    if (lines.length === 1 || (lines.length <= rows && size <= 38) || (rows > 2 && lines.length <= rows)) return { lines, size };
  }
  const perLine = Math.ceil(chars.length / rows);
  return { lines: Array.from({ length:rows }, (_,i) => chars.slice(i * perLine, (i + 1) * perLine).join('')), size:28 };
}

export function drawPrint(ctx, post, index, layout) {
  const { x, y, w, h, portrait, wide } = layout;
  const number = String(index + 1).padStart(2, '0');
  const date = String(post.date || '').slice(0, 10).replaceAll('-', '.');
  const category = String(post.category || '');
  const title = String(post.title || '未命名文章');
  function text(value, left, top, font, color, max) {
    ctx.fillStyle = color;
    ctx.font = font;
    ctx.fillText(value, left, top, max);
  }
  function rule(left, top, width, height = 2) {
    ctx.fillStyle = '#b6b1a3';
    ctx.fillRect(left, top, width, height);
  }
  const paper = ctx.createLinearGradient(0, 0, 1160, 1000);
  paper.addColorStop(0, '#fffef9');
  paper.addColorStop(.6, '#f8f6ef');
  paper.addColorStop(1, '#eeeae0');
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, sheetWidth, sheetHeight);
  // The bevel is inside the image aperture, away from the ink.
  ctx.strokeStyle = 'rgba(71,62,42,.30)';
  ctx.lineWidth = 3;
  ctx.strokeRect(x, y, w, h);
  ctx.textBaseline = 'middle';
  if (portrait) {
    const room = x - 115;
    brand(ctx, 58, 84, 45);
    text(number, 50, 318, '180px ' + figures, ink, room);
    rule(60, 466, room);
    const { lines, size } = wrapTitle(ctx, title, room, 70, 4);
    lines.forEach((line, i) => text(line, 55, 546 + i * size * 1.28, '500 ' + size + 'px ' + type, ink, room));
    text(category, 60, 853, '500 36px ' + type, brass, room);
    text(date, 60, 920, '36px ' + numerals, muted, room);
  } else {
    const left = Math.max(50, x);
    const base = wide ? 858 : 897;
    if (wide) {
      brand(ctx, left + 4, 87, 40);
      rule(left + 94, 95, 155);
      text(date, left + 280, 98, '34px ' + numerals, muted, 340);
    }
    text(number, left - 6, base + 6, '144px ' + figures, ink, 155);
    rule(left + 186, base - 56, 2, 116);
    const room = sheetWidth - left * 2 - 318;
    const { lines, size } = wrapTitle(ctx, title, room, 54, 2);
    const offset = lines.length === 1 ? -25 : -53;
    lines.forEach((line,i) => text(line, left + 224, base + offset + i * size * 1.1, '500 ' + size + 'px ' + type, ink, room));
    const foot = base + (lines.length === 1 ? 43 : 60);
    text(category, left + 228, foot, '500 32px ' + type, brass, 247);
    if (!wide) {
      const after = left + 228 + Math.min(247, ctx.measureText(category).width);
      rule(after + 24, foot, 55);
      text(date, after + 101, foot + 2, '32px ' + numerals, muted, 310);
      brand(ctx, sheetWidth - left - 54, base - 12, 52);
    }
  }
}
