// ASHDECK — your deck is your health. Damage burns cards into a counted ash pile.
// Vanilla JS + Canvas, static, offline. Mouse + keyboard (1-5 play, E end turn, M mute).
import { POOL, STARTER, RELICS, ENEMIES } from './cards.js';
import { sfx, toggleMute, muted } from './audio.js';

const cv = document.getElementById('game'), g = cv.getContext('2d');
const W = 1280, H = 720;
const byName = Object.fromEntries(POOL.map(c => [c.name, c]));
const params = new URLSearchParams(location.search);

// ---------- seeded RNG ----------
function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const dailySeed = () => { const d = new Date(); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };

// ---------- run state ----------
let S = null;
function newRun(seed) {
  const rand = rng(seed);
  S = {
    seed, rand, screen: 'combat', floor: 1, gold: 90, turn: 1,
    deck: STARTER.map(n => ({ ...byName[n], up: 0 })), // master deck (alive cards)
    draw: [], hand: [], discard: [], ash: [],
    energy: 5, block: 0, strength: 0, thorns: 0, ashPower: 0, restoreTurn: 0,
    enemy: null, relics: [], cardsPlayed: 0, firstAttackDone: false,
    stats: { dealt: 0, taken: 0, turns: 0, burned: 0, goldEarned: 0 },
    draft: [], shop: null, mapChoices: [], node: 'fight', log: [],
    shake: 0, particles: [], floaters: [], hover: -1, featherUsed: false,
    bestFloor: Number(localStorage.getItem('ashdeck-best') || 0),
  };
  startFight(1, 'fight');
  return S;
}
const deckHP = () => S.screen === 'combat' ? S.draw.length + S.hand.length + S.discard.length : S.deck.length;
const maxDeck = () => deckHP() + S.ash.length;
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(S.rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

function startFight(floor, node) {
  S.floor = floor; S.node = node; S.screen = 'combat'; S.turn = 1;
  const base = ENEMIES[floor - 1];
  const elite = node === 'elite';
  S.enemy = {
    ...base, maxHp: Math.round(base.hp * (elite ? 1.45 : 1)),
    intentBase: base.intent + (elite ? 3 : 0), weak: 0, phase: 1,
  };
  S.enemy.hp = S.enemy.maxHp;
  S.draw = shuffle(S.deck.map(c => ({ ...c })));
  S.hand = []; S.discard = []; S.block = 0; S.strength = 0; S.thorns = 0;
  S.ashPower = hasRelic('Ash Magnet') ? 3 : 0; S.restoreTurn = 0;
  if (hasRelic('Thorn Bookmark')) S.thorns += 2;
  if (hasRelic('Heavy Cover')) S.block += 8;
  drawCards(5 + (hasRelic('Soot Lantern') ? 1 : 0));
  S.energy = 5; S.firstAttackDone = false;
  log(`Floor ${floor}: ${S.enemy.name} intends ${intent()} damage.`);
}
const hasRelic = n => S.relics.some(r => r.name === n);
function intent() {
  if (!S.enemy) return 0;
  let v = S.enemy.intentBase + (S.enemy.phase === 2 ? 4 : 0) - S.enemy.weak;
  if (S.turn % 3 === 0) v += 3; // heavy turn, telegraphed by the number itself
  if (S.turn > 6) v += (S.turn - 6) * 2; // enrage: stalling burns you eventually
  return S.turn > 6 ? Math.max(v, S.turn) : Math.max(0, v);
}
function log(t) { S.log.unshift(t); S.log = S.log.slice(0, 5); }
function drawCards(n) {
  for (let i = 0; i < n; i++) {
    if (!S.draw.length) { S.draw = shuffle(S.discard); S.discard = []; }
    if (!S.draw.length) return;
    if (S.hand.length < 8) S.hand.push(S.draw.pop());
  }
}
// Damage to the player burns cards: draw pile first, then discard, then hand.
function burnCards(n, why) {
  let burned = 0;
  for (const pile of [S.draw, S.discard, S.hand]) {
    while (n > 0 && pile.length) {
      const c = pile.splice(Math.floor(S.rand() * pile.length), 1)[0];
      S.ash.push(c); n--; burned++; S.stats.burned++;
      spawnEmbers(180, 300, 14);
    }
    if (!n) break;
  }
  if (burned) { log(`${why}: ${burned} card${burned > 1 ? 's' : ''} BURNED to ash.`); sfx.burn(); S.shake = 10; }
  return burned;
}
function restoreAsh(n) {
  let r = 0;
  while (n-- > 0 && S.ash.length) { S.discard.push(S.ash.pop()); r++; }
  if (r) log(`Restored ${r} card${r > 1 ? 's' : ''} from ash. Deck-HP ${deckHP()}.`);
  return r;
}
function damageEnemy(amount, label) {
  if (!S.enemy || S.enemy.hp <= 0) return;
  S.enemy.hp -= amount; S.stats.dealt += amount;
  floater(880, 240, `-${amount}`, '#ffb347'); sfx.hit(); spawnEmbers(880, 300, 10);
  if (S.enemy.boss && S.enemy.phase === 1 && S.enemy.hp <= S.enemy.maxHp / 2 && S.enemy.hp > 0) {
    S.enemy.phase = 2; log(`${S.enemy.name} PHASE 2: intent +4!`); S.shake = 12;
  }
  if (S.enemy.hp <= 0) winFight();
}
function cardDamage(c) {
  let d = (c.dmg || 0) + S.strength;
  if (c.ashScale) d += Math.floor(S.ash.length / 4) * (c.ashScale + S.ashPower);
  if (c.thinBonus && deckHP() < 15) d += c.thinBonus;
  if (c.type === 'Attack' && !S.firstAttackDone && hasRelic('Iron Quill')) d += 4;
  return d;
}
function playCard(i) {
  if (S.screen !== 'combat' || !S.enemy || S.enemy.hp <= 0) return false;
  const c = S.hand[i];
  if (!c || c.cost > S.energy) { floater(640, 560, 'NOT ENOUGH ENERGY', '#ff6b5e'); return false; }
  S.hand.splice(i, 1); S.energy -= c.cost; S.cardsPlayed++;
  sfx.card();
  if (hasRelic('Ember Counter') && S.cardsPlayed % 10 === 0) { S.energy += 1; log('Ember Counter: +1 energy.'); }
  if (c.block) { S.block += c.block; floater(300, 420, `+${c.block} BLOCK`, '#5ee0c8'); sfx.block(); }
  if (c.thorns) S.thorns += c.thorns;
  if (c.strength) S.strength += c.strength;
  if (c.ashPower) S.ashPower += c.ashPower;
  if (c.restoreTurn) S.restoreTurn += c.restoreTurn;
  if (c.weak) { S.enemy.weak += c.weak; log(`Enemy weak ${S.enemy.weak}: intent now ${intent()}.`); }
  if (c.energy) S.energy += c.energy;
  if (c.gold) { S.gold += c.gold; S.stats.goldEarned += c.gold; sfx.coin(); }
  if (c.restore) restoreAsh(c.restore);
  if (c.draw) drawCards(c.draw + (c.ashDraw ? Math.floor(S.ash.length / 8) : 0));
  if (c.dmg) {
    const hits = c.hits || 1, per = cardDamage(c);
    for (let h = 0; h < hits && S.enemy.hp > 0; h++) damageEnemy(per, c.name);
    S.firstAttackDone = true;
  }
  if (c.burnSelf) burnCards(c.burnSelf, c.name);
  if (c.exhaust) { S.ash.push(c); log(`${c.name} exhausts into ash.`); }
  else if (S.screen === 'combat') S.discard.push(c);
  checkDeath();
  return true;
}
function endTurn() {
  if (S.screen !== 'combat' || !S.enemy || S.enemy.hp <= 0) return;
  S.discard.push(...S.hand); S.hand = [];
  const hit = intent();
  const blocked = Math.min(S.block, hit);
  const through = hit - blocked;
  S.block = 0; S.stats.taken += through; S.stats.turns++;
  if (through > 0) { sfx.hurt(); burnCards(through, `${S.enemy.name} hits for ${hit} (${blocked} blocked)`); }
  else log(`${S.enemy.name} hits for ${hit}: fully blocked.`);
  if (S.thorns > 0 && S.enemy.hp > 0) damageEnemy(S.thorns, 'thorns');
  if (S.screen !== 'combat') return;
  if (checkDeath()) return;
  S.enemy.weak = Math.max(0, S.enemy.weak - 1);
  S.turn++; S.energy = 5 + (hasRelic('Spark Coil') && S.turn % 3 === 0 ? 2 : 0);
  S.firstAttackDone = false;
  if (S.restoreTurn) restoreAsh(S.restoreTurn);
  drawCards(5);
}
function checkDeath() {
  if (deckHP() > 0) return false;
  if (hasRelic('Phoenix Feather') && !S.featherUsed) {
    S.featherUsed = true; restoreAsh(8); log('Phoenix Feather: you survive! 8 cards restored.');
    if (deckHP() > 0) return false;
  }
  S.screen = 'death'; sfx.lose();
  saveBest();
  return true;
}
function saveBest() {
  if (S.floor > S.bestFloor) { S.bestFloor = S.floor; try { localStorage.setItem('ashdeck-best', String(S.floor)); } catch {} }
}
function winFight() {
  const goldGain = Math.round((28 + S.floor * 6 + (S.node === 'elite' ? 40 : 0)) * (hasRelic('Gilded Wick') ? 1.25 : 1));
  S.gold += goldGain; S.stats.goldEarned += goldGain; sfx.coin();
  // alive cards become the master deck again
  S.deck = [...S.draw, ...S.hand, ...S.discard];
  { const r = Math.min(2 + (hasRelic('Paper Heart') ? 2 : 0), S.ash.length);
    for (let i = 0; i < r; i++) S.deck.push(S.ash.pop());
    if (r) log(`Ledger rest: ${r} burned cards restored.`); }
  saveBest();
  log(`Floor ${S.floor} cleared. +${goldGain} gold. Deck-HP ${S.deck.length}, ash ${S.ash.length}.`);
  if (S.floor >= 12) { S.screen = 'win'; sfx.win(); return; }
  if (S.enemy.boss || S.node === 'elite') grantRelic();
  const offers = hasRelic('Ledger Seal') ? 4 : 3;
  S.draft = [];
  for (let i = 0; i < offers; i++) S.draft.push(rollCard());
  S.screen = 'draft';
}
function rollCard() {
  const r = S.rand();
  const rarity = r < 0.55 ? 'common' : r < 0.87 ? 'uncommon' : 'rare';
  const pool = POOL.filter(c => c.rarity === rarity);
  return { ...pool[Math.floor(S.rand() * pool.length)], up: 0 };
}
function grantRelic() {
  const left = RELICS.filter(r => !S.relics.some(x => x.name === r.name));
  if (!left.length) return;
  const r = left[Math.floor(S.rand() * left.length)];
  S.relics.push({ ...r, count: 0 });
  log(`Relic gained: ${r.name} — ${r.text}.`);
}
function afterDraft(pick) {
  if (pick) { S.deck.push(pick); log(`Drafted ${pick.name}. Deck now ${S.deck.length}.`); }
  else log(`Skipped draft: thin deck, ${S.deck.length} cards, hits harder.`);
  // map choice for next floor
  const next = S.floor + 1;
  const bossFloor = [4, 8, 12].includes(next);
  S.mapChoices = bossFloor ? ['boss'] : shuffle(['fight', 'elite', 'shop', 'forge']).slice(0, 3);
  if (!bossFloor && next % 3 === 0 && !S.mapChoices.includes('shop')) S.mapChoices[2] = 'shop';
  S.screen = 'map';
}
function chooseNode(node) {
  const next = S.floor + 1;
  if (node === 'shop') { openShop(next); return; }
  if (node === 'forge') { S.floor = next; S.screen = 'forge'; return; }
  startFight(next, node === 'boss' ? 'fight' : node);
}
function price(base) { return Math.round(base * (hasRelic('Cinder Purse') ? 0.8 : 1)); }
function openShop(floor) {
  S.floor = floor; S.screen = 'shop';
  S.shop = {
    cards: [rollCard(), rollCard(), rollCard()].map(c => ({ card: c, cost: price(c.rarity === 'rare' ? 150 : c.rarity === 'uncommon' ? 95 : 55), sold: false })),
    relic: (() => { const left = RELICS.filter(r => !S.relics.some(x => x.name === r.name)); return left.length ? { relic: left[Math.floor(S.rand() * left.length)], cost: price(160), sold: false } : null; })(),
    removeCost: price(75), removed: false,
  };
}
function leaveNode() { // from shop/forge: map to next floor without a fight
  const next = S.floor + 1;
  if (next > 12) { S.screen = 'win'; return; }
  const bossFloor = [4, 8, 12].includes(next);
  S.mapChoices = bossFloor ? ['boss'] : shuffle(['fight', 'elite', 'shop', 'forge']).slice(0, 3);
  S.floor = next - 1; // afterDraft-style: chooseNode adds 1
  S.screen = 'map';
}
function rank() {
  const score = S.deck.length * 3 + S.gold / 4 - S.stats.turns;
  return score > 90 ? 'S' : score > 65 ? 'A' : score > 40 ? 'B' : 'C';
}
// ---------- particles / floaters ----------
function spawnEmbers(x, y, n) {
  for (let i = 0; i < n; i++) S.particles.push({
    x: x + (Math.random() - 0.5) * 90, y: y + (Math.random() - 0.5) * 60,
    vx: (Math.random() - 0.5) * 1.6, vy: -1 - Math.random() * 2.4,
    life: 40 + Math.random() * 50, r: 1.5 + Math.random() * 3,
  });
}
function floater(x, y, text, color) { S.floaters.push({ x, y, text, color, life: 70 }); }
// ---------- rendering: Ember Ledger ----------
const INK = '#f3e5c8', EMBER = '#ff7a2f', TEAL = '#5ee0c8', GOLD = '#ffc94d', DIM = '#b8a888';
let hits = []; // {x,y,w,h,fn}
function rr(x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }
function text(t, x, y, size = 16, color = INK, align = 'left', bold = false) {
  g.font = `${bold ? '700 ' : ''}${size}px Georgia, 'Times New Roman', serif`;
  g.fillStyle = color; g.textAlign = align; g.textBaseline = 'middle';
  g.fillText(t, x, y);
}
function wrap(t, x, y, w, size, color, lh = size + 4) {
  g.font = `${size}px Georgia, serif`; g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  const words = t.split(' '); let line = '', yy = y;
  for (const word of words) {
    if (g.measureText(line + ' ' + word).width > w && line) { g.fillText(line, x, yy); yy += lh; line = word; }
    else line = line ? line + ' ' + word : word;
  }
  if (line) g.fillText(line, x, yy);
  return yy;
}
function panel(x, y, w, h, fill = 'rgba(28,20,14,0.92)', stroke = '#6b4a2a') {
  rr(x, y, w, h, 12); g.fillStyle = fill; g.fill(); g.strokeStyle = stroke; g.lineWidth = 2; g.stroke();
}
function drawCard(c, x, y, w, h, opts = {}) {
  const rare = c.rarity === 'rare', unc = c.rarity === 'uncommon';
  const grad = g.createLinearGradient(x, y, x, y + h);
  grad.addColorStop(0, rare ? '#f7e3ae' : '#f3e5c8'); grad.addColorStop(1, rare ? '#d9b96a' : '#d8c49a');
  rr(x, y, w, h, 12); g.fillStyle = grad; g.fill();
  g.strokeStyle = opts.glow ? EMBER : rare ? GOLD : unc ? '#7fb8a8' : '#8a6d45';
  g.lineWidth = opts.glow ? 4 : 3; g.stroke();
  // burnt bottom edge
  g.fillStyle = 'rgba(40,22,10,0.85)';
  g.beginPath(); g.moveTo(x + 4, y + h - 4);
  for (let i = 0; i <= 8; i++) g.lineTo(x + 4 + (w - 8) * i / 8, y + h - 4 - ((i * 37) % 13));
  g.lineTo(x + w - 4, y + h - 4); g.closePath(); g.fill();
  // cost orb
  g.beginPath(); g.arc(x + 24, y + 24, 17, 0, 7); g.fillStyle = '#2a1a0e'; g.fill();
  g.strokeStyle = EMBER; g.lineWidth = 2; g.stroke();
  text(String(c.cost), x + 24, y + 25, 20, GOLD, 'center', true);
  wrap(c.name + (c.up ? '+' : ''), x + w / 2 + 12, y + 24, w - 62, 17, '#2a1a0e');
  text(c.type.toUpperCase() + ' · ' + c.rarity.toUpperCase(), x + w / 2, y + 52, 11, '#7a5c33', 'center', true);
  // art glyph
  const glyph = { Attack: '⚔', Skill: '🛡', Power: '🔥' }[c.type] || '✦';
  text(glyph, x + w / 2, y + h * 0.42, 44, rare ? '#a86e12' : '#8a5a24', 'center');
  wrap(c.text, x + w / 2, y + h * 0.66, w - 22, 14, '#3a2812', 18);
  if (c.dmg && S.screen === 'combat') text(`now: ${cardDamage(c)}${c.hits ? '×' + c.hits : ''} dmg`, x + w / 2, y + h - 26, 13, '#b34a12', 'center', true);
}
function drawEnemy(x, y, s) {
  const e = S.enemy, t = performance.now() / 600;
  const bob = Math.sin(t) * 6;
  g.save(); g.translate(x, y + bob); g.scale(s, s);
  const body = e.boss ? '#3a1408' : '#2e2016', glow = e.phase === 2 ? '#ff4d2f' : EMBER;
  // cloak / body
  g.fillStyle = body; g.beginPath();
  g.moveTo(-85, 130); g.quadraticCurveTo(-95, -40, -38, -105);
  g.quadraticCurveTo(0, -135, 38, -105); g.quadraticCurveTo(95, -40, 85, 130);
  g.quadraticCurveTo(0, 105, -85, 130); g.fill();
  g.strokeStyle = glow; g.lineWidth = 3; g.stroke();
  // horns / crown
  g.strokeStyle = GOLD; g.lineWidth = 7; g.beginPath();
  g.moveTo(-40, -108); g.quadraticCurveTo(-78, -150, -62, -178);
  g.moveTo(40, -108); g.quadraticCurveTo(78, -150, 62, -178); g.stroke();
  if (e.boss) { g.fillStyle = GOLD; g.beginPath(); g.moveTo(-34, -122); g.lineTo(-18, -152); g.lineTo(0, -126); g.lineTo(18, -152); g.lineTo(34, -122); g.closePath(); g.fill(); }
  // eyes
  for (const dx of [-26, 26]) {
    g.beginPath(); g.arc(dx, -62, 10, 0, 7); g.fillStyle = glow; g.fill();
    g.beginPath(); g.arc(dx, -62, 20, 0, 7); g.fillStyle = 'rgba(255,122,47,0.18)'; g.fill();
  }
  // mouth of embers
  g.strokeStyle = glow; g.lineWidth = 4; g.beginPath();
  g.moveTo(-30, -18); for (let i = 0; i <= 6; i++) g.lineTo(-30 + i * 10, -18 + (i % 2 ? 12 : 0)); g.stroke();
  // arms
  g.strokeStyle = body; g.lineWidth = 26; g.lineCap = 'round'; g.beginPath();
  g.moveTo(-70, 10); g.quadraticCurveTo(-125, 45 + Math.sin(t * 1.4) * 10, -105, 95);
  g.moveTo(70, 10); g.quadraticCurveTo(125, 45 - Math.sin(t * 1.4) * 10, 105, 95); g.stroke();
  g.restore();
}
function countline() {
  const e = S.enemy;
  const items = [
    `FLOOR ${S.floor}/12`, `DECK-HP ${deckHP()}/${maxDeck()}`, `HAND ${S.hand.length}`,
    `ENERGY ${S.energy}/5`, `ASH ${S.ash.length}`,
    e && S.screen === 'combat' ? `ENEMY INTENT ${intent()}` : 'ENEMY INTENT —',
    `GOLD ${S.gold}`, `RELICS ${S.relics.length}`,
  ];
  panel(14, 10, W - 28, 46, 'rgba(20,13,8,0.95)', '#8a5a24');
  text('ASHDECK', 28, 33, 21, EMBER, 'left', true);
  text(items.join('  ·  '), 690, 33, 17, INK, 'center', true);
  text(`seed ${S.seed}`, W - 30, 33, 13, DIM, 'right');
}
function leftRail() {
  panel(14, 66, 196, 430);
  text('YOUR DECK = HP', 112, 90, 16, GOLD, 'center', true);
  // stacked card icons = remaining HP
  const hp = deckHP(), total = Math.max(maxDeck(), 1);
  for (let i = 0; i < Math.min(hp, 40); i++) {
    const col = i % 8, row = Math.floor(i / 8);
    rr(30 + col * 21, 112 + row * 30, 17, 24, 3);
    g.fillStyle = i < 8 ? '#ff6b5e' : '#f3e5c8'; g.fill();
    g.strokeStyle = '#8a6d45'; g.lineWidth = 1; g.stroke();
  }
  text(`${hp} cards alive`, 112, 112 + Math.ceil(Math.min(hp, 40) / 8) * 30 + 14, 15, hp <= 8 ? '#ff6b5e' : INK, 'center', true);
  const ay = 330;
  text(`ASH PILE ${S.ash.length}`, 112, ay, 16, EMBER, 'center', true);
  // burning ash heap
  g.fillStyle = '#241610'; g.beginPath(); g.ellipse(112, ay + 58, 74, 30, 0, 0, 7); g.fill();
  for (let i = 0; i < Math.min(S.ash.length, 18); i++) {
    const a = i * 2.4, r = 12 + (i % 5) * 12;
    g.beginPath(); g.arc(112 + Math.cos(a) * r, ay + 52 + Math.sin(a) * r * 0.35, 4 + (i % 3) * 2, 0, 7);
    g.fillStyle = i % 3 ? EMBER : GOLD; g.fill();
  }
  if (S.ash.length) wrap('last burned: ' + S.ash[S.ash.length - 1].name, 112, ay + 104, 180, 13, DIM, 16);
  text(`draw ${S.draw.length} · discard ${S.discard.length}`, 112, 474, 13, DIM, 'center');
}
function rightRail() {
  panel(1070, 66, 196, 430);
  text('RELICS', 1168, 90, 16, GOLD, 'center', true);
  if (!S.relics.length) wrap('none yet — elites & bosses drop relics', 1168, 130, 170, 13, DIM, 17);
  S.relics.slice(0, 8).forEach((r, i) => {
    const y = 118 + i * 34;
    g.beginPath(); g.arc(1096, y, 13, 0, 7); g.fillStyle = '#3a2410'; g.fill();
    g.strokeStyle = GOLD; g.lineWidth = 2; g.stroke();
    text(r.icon, 1096, y + 1, 11, GOLD, 'center', true);
    text(r.name, 1116, y, 13, INK, 'left');
  });
  text('MAP · 12 FLOORS', 1168, 408, 15, GOLD, 'center', true);
  for (let f = 1; f <= 12; f++) {
    const x = 1092 + (f - 1) % 6 * 31, y = 436 + Math.floor((f - 1) / 6) * 34;
    g.beginPath(); g.arc(x, y, 12, 0, 7);
    g.fillStyle = f < S.floor ? '#5a4632' : f === S.floor ? EMBER : '#241a12'; g.fill();
    g.strokeStyle = [4, 8, 12].includes(f) ? GOLD : '#6b4a2a'; g.lineWidth = 2; g.stroke();
    text([4, 8, 12].includes(f) ? '♛' : String(f), x, y + 1, 11, INK, 'center', true);
  }
}
function logPanel() {
  panel(224, 66, 486, 92, 'rgba(20,13,8,0.88)');
  S.log.slice(0, 4).forEach((l, i) => text(l, 240, 86 + i * 20, 14, i ? DIM : INK, 'left'));
}
function renderCombat() {
  logPanel();
  const e = S.enemy;
  // enemy zone
  drawEnemy(880, 300, e.boss ? 1.18 : 1);
  text(e.name, 880, 128, e.name.length > 24 ? 21 : 26, e.boss ? GOLD : INK, 'center', true);
  // hp bar
  rr(730, 146, 300, 22, 8); g.fillStyle = '#2a1a10'; g.fill();
  rr(730, 146, 300 * Math.max(0, e.hp) / e.maxHp, 22, 8); g.fillStyle = '#c73e1d'; g.fill();
  g.strokeStyle = '#8a5a24'; g.stroke();
  text(`ENEMY HP ${Math.max(0, e.hp)}/${e.maxHp}${e.phase === 2 ? ' · PHASE 2' : ''}`, 880, 157, 14, '#fff', 'center', true);
  // intent badge
  rr(948, 196, 118, 64, 12); g.fillStyle = '#4a1408'; g.fill(); g.strokeStyle = EMBER; g.lineWidth = 3; g.stroke();
  text('INTENT', 1007, 214, 13, GOLD, 'center', true);
  text(`⚔ ${intent()}`, 1007, 240, 28, '#ffb347', 'center', true);
  if (e.weak) text(`weak ${e.weak}`, 1007, 272, 13, TEAL, 'center');
  // player status
  panel(224, 420, 470, 76);
  text(`BLOCK ${S.block}   STRENGTH ${S.strength}   THORNS ${S.thorns}   TURN ${S.turn}`, 244, 444, 17, TEAL, 'left', true);
  text(`ash power +${Math.floor(S.ash.length / 4) * (1 + S.ashPower)} · damage burns cards · best floor ${S.bestFloor}`, 244, 472, 14, DIM, 'left');
  // energy orbs + end turn
  for (let i = 0; i < 5; i++) {
    g.beginPath(); g.arc(716 + i * 40, 458, 17, 0, 7);
    g.fillStyle = i < S.energy ? EMBER : '#33241a'; g.fill();
    g.strokeStyle = GOLD; g.lineWidth = 2; g.stroke();
  }
  text('ENERGY', 796, 490, 12, DIM, 'center', true);
  rr(902, 428, 152, 58, 12); g.fillStyle = '#7a2d0c'; g.fill(); g.strokeStyle = GOLD; g.lineWidth = 3; g.stroke();
  text('END TURN (E)', 978, 457, 17, '#fff', 'center', true);
  hits.push({ x: 902, y: 428, w: 152, h: 58, fn: endTurn });
  // hand fan
  const n = S.hand.length, cw = 162, ch = 192;
  const totalW = n * (cw - 8), x0 = (W - totalW) / 2;
  S.hand.forEach((c, i) => {
    const x = x0 + i * (cw - 8), y = H - ch - 14 - (S.hover === i ? 26 : 0) + Math.abs(i - (n - 1) / 2) * 7;
    drawCard(c, x, y, cw, ch, { glow: S.hover === i });
    text(String(i + 1), x + cw - 16, y + 20, 14, '#7a5c33', 'center', true);
    hits.push({ x, y, w: cw, h: ch, fn: () => playCard(i), hover: i });
  });
}
function bigTitle(t, sub) {
  let size = 46; g.font = `700 ${size}px Georgia, serif`;
  while (g.measureText(t).width > 820 && size > 24) { size -= 2; g.font = `700 ${size}px Georgia, serif`; }
  text(t, 640, 120, size, EMBER, 'center', true);
  if (sub) wrap(sub, 640, 168, 900, 19, INK, 24);
}
function button(x, y, w, h, label, fn, fill = '#7a2d0c') {
  rr(x, y, w, h, 12); g.fillStyle = fill; g.fill(); g.strokeStyle = GOLD; g.lineWidth = 3; g.stroke();
  wrap(label, x + w / 2, y + h / 2, w - 20, 18, '#fff', 22);
  hits.push({ x, y, w, h, fn });
}
function renderDraft() {
  bigTitle(`FLOOR ${S.floor} CLEARED — DRAFT 1 CARD`,
    `Deck-HP ${S.deck.length} · ash ${S.ash.length} · gold ${S.gold}. A bigger deck lives longer; a thin deck hits harder.`);
  const n = S.draft.length, cw = 210, ch = 270, x0 = (W - n * (cw + 26)) / 2;
  S.draft.forEach((c, i) => {
    drawCard(c, x0 + i * (cw + 26), 220, cw, ch, { glow: S.hover === 100 + i });
    hits.push({ x: x0 + i * (cw + 26), y: 220, w: cw, h: ch, fn: () => afterDraft(c), hover: 100 + i });
  });
  button(490, 540, 300, 62, 'SKIP — STAY THIN', () => afterDraft(null), '#2e4a42');
}
function renderMap() {
  bigTitle(`CHOOSE YOUR PATH TO FLOOR ${S.floor + 1}`,
    `Deck-HP ${S.deck.length} · ash ${S.ash.length} · gold ${S.gold} · relics ${S.relics.length}. Bosses wait on floors 4, 8 and 12.`);
  const info = {
    fight: ['⚔ FIGHT', 'Normal enemy. Draft after.'],
    elite: ['☠ ELITE', 'Tougher, +3 intent. Drops a relic.'],
    shop: ['🪙 SHOP', 'Buy cards, relics, remove a card.'],
    forge: ['🔨 FORGE', 'Upgrade a card or restore 3 ash.'],
    boss: ['♛ BOSS', ENEMIES[S.floor].name + ' — phase 2 at half HP.'],
  };
  const n = S.mapChoices.length, bw = 280, x0 = (W - n * (bw + 30)) / 2;
  S.mapChoices.forEach((node, i) => {
    const x = x0 + i * (bw + 30);
    panel(x, 250, bw, 220, node === 'boss' ? 'rgba(58,20,8,0.95)' : undefined, node === 'boss' ? GOLD : '#6b4a2a');
    text(info[node][0], x + bw / 2, 320, 30, node === 'boss' ? GOLD : INK, 'center', true);
    wrap(info[node][1], x + bw / 2, 390, bw - 40, 17, DIM, 22);
    hits.push({ x, y: 250, w: bw, h: 220, fn: () => chooseNode(node) });
  });
}
function renderShop() {
  bigTitle(`EMBER SHOP — FLOOR ${S.floor}`, `Gold ${S.gold} · deck-HP ${S.deck.length} · ash ${S.ash.length}. Removing a card thins the deck: less HP, harder hits.`);
  S.shop.cards.forEach((it, i) => {
    const x = 190 + i * 250;
    if (it.sold) { panel(x, 215, 210, 270); text('SOLD', x + 105, 350, 30, DIM, 'center', true); return; }
    drawCard(it.card, x, 215, 210, 270, { glow: S.hover === 200 + i });
    text(`${it.cost} gold`, x + 105, 512, 19, GOLD, 'center', true);
    hits.push({ x, y: 215, w: 210, h: 270, hover: 200 + i, fn: () => {
      if (S.gold >= it.cost) { S.gold -= it.cost; it.sold = true; S.deck.push(it.card); sfx.coin(); log(`Bought ${it.card.name}.`); }
    } });
  });
  const rx = 960;
  panel(rx, 215, 230, 270);
  if (S.shop.relic && !S.shop.relic.sold) {
    text('RELIC', rx + 115, 250, 16, GOLD, 'center', true);
    wrap(S.shop.relic.relic.name, rx + 115, 300, 200, 22, INK, 26);
    wrap(S.shop.relic.relic.text, rx + 115, 370, 200, 15, DIM, 20);
    text(`${S.shop.relic.cost} gold`, rx + 115, 452, 19, GOLD, 'center', true);
    hits.push({ x: rx, y: 215, w: 230, h: 270, fn: () => {
      if (S.gold >= S.shop.relic.cost) { S.gold -= S.shop.relic.cost; S.shop.relic.sold = true; S.relics.push({ ...S.shop.relic.relic, count: 0 }); sfx.coin(); }
    } });
  } else text('RELIC SOLD', rx + 115, 350, 24, DIM, 'center', true);
  button(300, 560, 320, 60, S.shop.removed ? 'CARD REMOVED' : `REMOVE A CARD — ${S.shop.removeCost} GOLD`, () => {
    if (!S.shop.removed && S.gold >= S.shop.removeCost && S.deck.length > 8) {
      S.gold -= S.shop.removeCost; S.shop.removed = true;
      const i = S.deck.findIndex(c => c.name === 'Cinder Jab');
      const gone = S.deck.splice(i >= 0 ? i : 0, 1)[0];
      log(`Removed ${gone.name}. Deck ${S.deck.length}: thinner, harder.`);
    }
  }, '#2e4a42');
  button(680, 560, 320, 60, 'LEAVE SHOP →', leaveNode);
}
function renderForge() {
  bigTitle(`FORGE — FLOOR ${S.floor}`, `Deck-HP ${S.deck.length} · ash ${S.ash.length}. Upgrade your best card, or restore 3 burned cards.`);
  button(240, 300, 360, 150, '🔨 UPGRADE\nbest attack +4 damage', () => {
    const c = [...S.deck].filter(x => x.dmg).sort((a, b) => b.dmg - a.dmg)[0];
    if (c) { c.dmg += 4; c.up = 1; c.text += ' Upgraded +4.'; log(`Upgraded ${c.name}.`); }
    leaveNode();
  });
  button(680, 300, 360, 150, '♻ RESTORE 3 ASH\ndeck-HP +3', () => {
    for (let i = 0; i < 3 && S.ash.length; i++) S.deck.push(S.ash.pop());
    log(`Restored ash. Deck-HP ${S.deck.length}.`);
    leaveNode();
  }, '#2e4a42');
}
function renderEnd(win) {
  bigTitle(win ? `🏆 THE BURNED KING FALLS — RANK ${rank()}` : '💀 YOUR DECK BURNED TO ZERO',
    win ? `12 floors · deck-HP ${S.deck.length} left · ash ${S.ash.length} · gold ${S.gold} · turns ${S.stats.turns} · seed ${S.seed}`
        : `Died on floor ${S.floor} to ${S.enemy ? S.enemy.name : 'the fire'} (intent ${S.enemy ? intent() : 0}) · ash ${S.ash.length} · best floor ${S.bestFloor} · seed ${S.seed}`);
  panel(240, 220, 800, 300);
  text(win ? 'FINAL DECK' : 'BURNED BY NAME (ASH LEDGER)', 640, 252, 20, GOLD, 'center', true);
  const names = (win ? S.deck : S.ash).map(c => c.name);
  const counts = {}; names.forEach(n => counts[n] = (counts[n] || 0) + 1);
  wrap(Object.entries(counts).map(([n, c]) => `${n}×${c}`).join(' · ') || 'nothing left but ash',
    640, 330, 740, 17, INK, 24);
  text(`damage dealt ${S.stats.dealt} · taken ${S.stats.taken} · cards burned ${S.stats.burned} · gold earned ${S.stats.goldEarned}`,
    640, 478, 16, DIM, 'center');
  button(340, 560, 280, 62, '↻ RETRY SAME SEED', () => newRun(S.seed));
  button(660, 560, 280, 62, '🎲 NEW RUN', () => newRun(Math.floor(Math.random() * 1e9)));
}
function render() {
  hits = [];
  const grad = g.createRadialGradient(640, 320, 120, 640, 360, 820);
  grad.addColorStop(0, '#2b1c10'); grad.addColorStop(0.6, '#17100a'); grad.addColorStop(1, '#0b0908');
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  // ambient embers
  for (let i = 0; i < 46; i++) {
    const x = (i * 173 + performance.now() / (28 + i % 7)) % W;
    const y = H - ((i * 97 + performance.now() / (16 + i % 5)) % H);
    g.beginPath(); g.arc(x, y, 1.4 + (i % 3), 0, 7);
    g.fillStyle = `rgba(255,${120 + i % 80},47,${0.16 + (i % 4) * 0.07})`; g.fill();
  }
  g.save();
  if (S.shake > 0) { g.translate((Math.random() - 0.5) * S.shake, (Math.random() - 0.5) * S.shake); S.shake *= 0.86; if (S.shake < 0.4) S.shake = 0; }
  countline(); leftRail(); rightRail();
  if (S.screen === 'combat') renderCombat();
  else if (S.screen === 'draft') renderDraft();
  else if (S.screen === 'map') renderMap();
  else if (S.screen === 'shop') renderShop();
  else if (S.screen === 'forge') renderForge();
  else if (S.screen === 'win') renderEnd(true);
  else if (S.screen === 'death') renderEnd(false);
  // particles + floaters
  S.particles = S.particles.filter(p => p.life-- > 0);
  for (const p of S.particles) {
    p.x += p.vx; p.y += p.vy;
    g.beginPath(); g.arc(p.x, p.y, p.r, 0, 7); g.fillStyle = 'rgba(255,150,60,0.85)'; g.fill();
  }
  S.floaters = S.floaters.filter(f => f.life-- > 0);
  for (const f of S.floaters) { f.y -= 0.7; text(f.text, f.x, f.y, 22, f.color, 'center', true); }
  text('click / 1-5 play card · E end turn · M mute · R restart', 640, 706, 12, 'rgba(184,168,136,0.75)', 'center');
  g.restore();
  requestAnimationFrame(render);
}
// ---------- input ----------
function pos(ev) {
  const r = cv.getBoundingClientRect();
  return { x: (ev.clientX - r.left) * W / r.width, y: (ev.clientY - r.top) * H / r.height };
}
cv.addEventListener('mousemove', ev => {
  const p = pos(ev); S.hover = -1;
  for (const h of [...hits].reverse()) if (p.x >= h.x && p.x <= h.x + h.w && p.y >= h.y && p.y <= h.y + h.h) { if (h.hover !== undefined) S.hover = h.hover; break; }
});
cv.addEventListener('click', ev => {
  const p = pos(ev);
  for (const h of [...hits].reverse()) if (p.x >= h.x && p.x <= h.x + h.w && p.y >= h.y && p.y <= h.y + h.h) { h.fn(); return; }
});
addEventListener('keydown', ev => {
  const k = ev.key.toLowerCase();
  if (k >= '1' && k <= '8') playCard(Number(k) - 1);
  else if (k === 'e' || k === ' ') endTurn();
  else if (k === 'm') toggleMute();
  else if (k === 'r') newRun(S.seed);
});
// ---------- autopilot fuzz: real rules, random legal play ----------
function autopilot(seed) {
  newRun(seed);
  let steps = 0, playsThisTurn = 0, lastTurn = 1;
  while (!['win', 'death'].includes(S.screen) && steps++ < 4000) {
    if (S.screen === 'combat') {
      if (S.turn !== lastTurn) { lastTurn = S.turn; playsThisTurn = 0; }
      if (++playsThisTurn > 14) { endTurn(); continue; }
      const playable = S.hand.map((c, i) => [c, i]).filter(([c]) => c.cost <= S.energy);
      if (!playable.length) { endTurn(); continue; }
      // prefer block when intent is lethal-ish, else biggest damage
      playable.sort((a, b) => (b[0].dmg || 0) - (a[0].dmg || 0));
      if (intent() > deckHP() / 3) { const b = playable.find(([c]) => c.block); if (b) { playCard(b[1]); continue; } }
      playCard(playable[0][1]);
    } else if (S.screen === 'draft') afterDraft(S.rand() < 0.8 ? S.draft[0] : null);
    else if (S.screen === 'map') chooseNode(S.mapChoices[Math.floor(S.rand() * S.mapChoices.length)]);
    else if (S.screen === 'shop') leaveNode();
    else if (S.screen === 'forge') leaveNode();
    else break;
  }
  return { seed, result: S.screen, floor: S.floor, steps, deck: S.deck.length, ash: S.ash.length };
}
window.__ashdeck = { autopilot, state: () => S, pool: POOL.length };
// ---------- shot presets: real gameplay states ----------
function shot(name) {
  newRun(20261212);
  if (name === 'hero') {
    // floor 7 mid-combat: 18/30 deck-HP, ash 12, intent 9-ish, relics on
    S.relics = RELICS.slice(0, 4).map(r => ({ ...r, count: 0 }));
    startFight(7, 'fight');
    burnCards(12, 'Earlier floors');
    S.gold = 140; S.energy = 3; S.block = 7;
    S.enemy.hp = Math.round(S.enemy.maxHp * 0.62);
    log('Floor 7: Furnace Knight intends ' + intent() + '. Your deck IS your HP.');
  } else if (name === 'draft') {
    S.relics = RELICS.slice(0, 3).map(r => ({ ...r, count: 0 }));
    startFight(4, 'elite'); S.enemy.hp = 0; winFight();
  } else if (name === 'shop') {
    S.relics = RELICS.slice(0, 2).map(r => ({ ...r, count: 0 }));
    S.gold = 265; openShop(6);
  } else if (name === 'boss') {
    S.relics = RELICS.slice(0, 6).map(r => ({ ...r, count: 0 }));
    startFight(12, 'fight');
    burnCards(9, 'The climb');
    S.enemy.hp = Math.round(S.enemy.maxHp * 0.44); S.enemy.phase = 2;
    S.gold = 210; S.block = 11; S.strength = 2; S.thorns = 5;
    log('FINAL BOSS PHASE 2: intent ' + intent() + '. Deck-HP ' + deckHP() + ', ash ' + S.ash.length + '.');
  } else if (name === 'win') {
    S.relics = RELICS.slice(0, 7).map(r => ({ ...r, count: 0 }));
    S.floor = 12; S.deck = S.deck.slice(0, 21);
    S.ash = STARTER.slice(0, 9).map(n => ({ ...byName[n] }));
    S.gold = 184; S.stats = { dealt: 612, taken: 47, turns: 38, burned: 31, goldEarned: 540 };
    S.screen = 'win';
  } else if (name === 'death') {
    startFight(9, 'fight');
    S.ash = [...S.draw, ...S.hand, ...S.discard]; S.draw = []; S.hand = []; S.discard = [];
    S.stats.burned = 30; S.screen = 'death';
    S.particles = []; S.floaters = []; S.shake = 0;
  } else if (name === 'map') {
    S.floor = 6; S.mapChoices = ['elite', 'shop', 'forge']; S.screen = 'map';
  }
  S.particles = []; S.floaters = []; S.shake = 0;
}
// ---------- boot ----------
const shotName = params.get('shot');
const seedParam = params.get('seed');
if (params.get('fuzz')) {
  const n = Number(params.get('fuzz')) || 100;
  const results = [];
  for (let i = 0; i < n; i++) results.push(autopilot(1000 + i * 7919));
  window.__fuzz = results;
  document.title = 'FUZZ ' + JSON.stringify({
    runs: n, wins: results.filter(r => r.result === 'win').length,
    deaths: results.filter(r => r.result === 'death').length,
    stuck: results.filter(r => !['win', 'death'].includes(r.result)).length,
    avgFloor: (results.reduce((a, r) => a + r.floor, 0) / n).toFixed(2), stuckDetail: results.filter(r => !['win','death'].includes(r.result)),
  });
  newRun(20261212);
} else if (shotName) shot(shotName);
else if (params.get('daily')) newRun(dailySeed());
else newRun(seedParam ? Number(seedParam) : Math.floor(Math.random() * 1e9));
render();

