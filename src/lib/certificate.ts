// Draws a certificate as one picture (A4, landscape), so it looks the same on every phone and
// printer and can be saved, shared or printed.
import type { Certificate } from '../types/pulse';
import { certificateWords, LEVEL_TITLE } from '../../shared/certificates';
import seasideLogo from '../assets/brand/seaside-logo-full.png';

const W = 2338;
const H = 1654;
const BLUE = '#0040A0';
const RED = '#D02010';
const GOLD = '#B8892B';
const INK = '#1E293B';

const loadImage = (src: string) => new Promise<HTMLImageElement>((done, fail) => { const i = new Image(); i.onload = () => done(i); i.onerror = fail; i.src = src; });

export const certificateText = (c: Certificate): string => {
  const w = certificateWords(c);
  return `${LEVEL_TITLE[c.level]}, presented to ${c.name}${c.className ? ` of ${c.className}` : ''} for ${w.area}, ${w.reason}. ${c.termName}.`;
};

export async function drawCertificate(c: Certificate): Promise<Blob> {
  const serif = (px: number) => `700 ${px}px "Roboto Slab", Georgia, serif`;
  const sans = (px: number, weight = 500) => `${weight} ${px}px "Plus Jakarta Sans", "Segoe UI", Roboto, sans-serif`;
  // offline the ordinary fonts of the phone are used instead
  await Promise.race([Promise.all([serif(60), sans(40), sans(40, 700)].map((f) => document.fonts.load(f, c.name))).catch(() => undefined), new Promise((r) => setTimeout(r, 2500))]);
  const logo = await loadImage(seasideLogo);
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d')!;
  const mid = W / 2;
  const fit = (text: string, font: (px: number) => string, px: number, max: number) => { do g.font = font(px); while (g.measureText(text).width > max && (px -= 2) > 24); return px; };
  const center = (text: string, y: number, font: (px: number) => string, px: number, color: string, max = 1800) => { fit(text, font, px, max); g.fillStyle = color; g.fillText(text, mid, y); };

  g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, W, H);
  g.strokeStyle = BLUE; g.lineWidth = 26; g.strokeRect(53, 53, W - 106, H - 106);
  g.strokeStyle = GOLD; g.lineWidth = 6; g.strokeRect(92, 92, W - 184, H - 184);
  for (const [x, y, sx, sy] of [[92, 92, 1, 1], [W - 92, 92, -1, 1], [92, H - 92, 1, -1], [W - 92, H - 92, -1, -1]]) { // folded corners in the school's colours
    const corner = (size: number, color: string) => { g.fillStyle = color; g.beginPath(); g.moveTo(x, y); g.lineTo(x + sx * size, y); g.lineTo(x, y + sy * size); g.closePath(); g.fill(); };
    corner(190, GOLD); corner(176, RED); corner(120, '#FFFFFF'); corner(108, BLUE);
  }

  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  const lh = 270;
  g.drawImage(logo, mid - (lh * logo.width) / logo.height / 2, 150, (lh * logo.width) / logo.height, lh);
  center(LEVEL_TITLE[c.level], 545, serif, 104, BLUE);
  center('This certificate is proudly presented to', 635, sans, 40, INK);
  center(c.name, 780, serif, 118, INK, 1700);
  g.strokeStyle = GOLD; g.lineWidth = 4; g.beginPath(); g.moveTo(mid - 620, 818); g.lineTo(mid + 620, 818); g.stroke();
  if (c.className) center(c.className, 880, sans, 40, INK);
  const words = certificateWords(c);
  center('for', 950, sans, 38, INK);
  center(words.area, 1045, serif, 78, RED);
  center(words.reason, 1120, sans, 42, INK, 1750);
  center(`${c.termName}${c.level !== 'participation' ? `  ·  ${c.points} points earned in this area` : ''}`, 1195, (px) => sans(px, 700), 36, INK);

  const line = (x: number, top: string, below: string) => {
    if (top) { fit(top, (px) => sans(px, 700), 38, 460); g.fillStyle = INK; g.fillText(top, x, 1398); }
    g.strokeStyle = '#64748B'; g.lineWidth = 3; g.beginPath(); g.moveTo(x - 240, 1416); g.lineTo(x + 240, 1416); g.stroke();
    g.font = sans(32); g.fillStyle = INK; g.fillText(below, x, 1462);
  };
  line(560, '', c.signer ? `${c.signer}, Head of Schools`.length > 32 ? 'Head of Schools' : `${c.signer}, Head of Schools` : 'Head of Schools');
  line(W - 560, new Date(c.issuedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' }), 'Date');

  // rosette
  const y = 1370;
  g.fillStyle = RED;
  for (const s of [-1, 1]) { g.beginPath(); g.moveTo(mid + s * 14, y + 50); g.lineTo(mid + s * 78, y + 165); g.lineTo(mid + s * 46, y + 158); g.lineTo(mid + s * 26, y + 184); g.lineTo(mid - s * 20, y + 70); g.closePath(); g.fill(); }
  g.fillStyle = GOLD; g.beginPath();
  for (let i = 0; i < 48; i++) { const a = (i / 48) * Math.PI * 2; const r = i % 2 ? 88 : 100; g.lineTo(mid + Math.cos(a) * r, y + Math.sin(a) * r); }
  g.closePath(); g.fill();
  g.fillStyle = BLUE; g.beginPath(); g.arc(mid, y, 70, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#FFFFFF'; g.beginPath();
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 - Math.PI / 2; const r = i % 2 ? 19 : 46; g.lineTo(mid + Math.cos(a) * r, y + Math.sin(a) * r); }
  g.closePath(); g.fill();

  g.font = sans(24); g.fillStyle = '#475569'; g.textAlign = 'right'; g.fillText(`No. ${c.code}`, W - 320, H - 112);
  return new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error('No picture'))), 'image/png'));
}
