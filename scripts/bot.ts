/** Bot plays every fixed level (+ reserve) through the engine and reports wins and durations. */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { unpackLevel, type PackedLevel } from '../src/content/levelCodec.ts';
import { playBot } from './lib/bot.ts';

const data = JSON.parse(readFileSync('src/content/levels.json', 'utf8')) as { levels: PackedLevel[]; reserve: PackedLevel[] };
let fails = 0;
let fallbacks = 0;
const rows: string[] = ['level,tier,image,size,wagons,won,fallback,launches,gameSeconds,humanSeconds'];
const all = [...data.levels.map((l) => ({ l, tag: l.id })), ...data.reserve.map((l) => ({ l, tag: l.id }))];
for (const { l, tag } of all) {
  const lv = unpackLevel(l);
  const r = playBot(lv);
  if (!r.won) fails++;
  if (r.usedFallback) fallbacks++;
  const wagons = lv.files.reduce((s, f) => s + f.length, 0);
  rows.push(`${tag},${lv.tier},${lv.image},${lv.w}x${lv.h},${wagons},${r.won},${r.usedFallback},${r.launches},${r.gameSeconds.toFixed(0)},${r.humanSeconds.toFixed(0)}`);
  console.info(`${tag.padEnd(5)} t${lv.tier} ${lv.image.padEnd(28)} ${r.won ? 'WIN ' : 'FAIL'}${r.usedFallback ? ' (seq)' : '      '} ${r.launches} launches, ~${Math.round(r.humanSeconds)} s`);
}
mkdirSync('shots', { recursive: true });
writeFileSync('shots/bot-report.csv', rows.join('\n'));
const durations = rows.slice(1).map((r) => Number(r.split(',')[9]));
const fixed = durations.slice(0, data.levels.length);
console.info(`\n${all.length} levels, ${fails} failed, ${fallbacks} needed the sequential fallback`);
console.info(`fixed levels duration: min ${Math.min(...fixed)} s, median ${fixed.sort((a, b) => a - b)[fixed.length >> 1]} s, max ${Math.max(...fixed)} s`);
if (fails) process.exit(1);
