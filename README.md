# ASHDECK — 30-card deck is your HP, 12 floors, 48-card pool, 5 energy, 3 bosses, 1 run

[![make.fun](https://make.fun/badge/best-roguelike-deckbuilder-game-20261212-1600.svg)](https://make.fun/c/best-roguelike-deckbuilder-game-20261212-1600?utm_source=badge&utm_medium=readme)
[![rank](https://make.fun/badge/best-roguelike-deckbuilder-game-20261212-1600/msgoone/ashdeck-roguelike/rank.svg)](https://make.fun/c/best-roguelike-deckbuilder-game-20261212-1600/leaderboard?utm_source=badge&utm_medium=readme)
[![reward](https://make.fun/badge/best-roguelike-deckbuilder-game-20261212-1600/msgoone/ashdeck-roguelike/reward.svg)](https://make.fun/c/best-roguelike-deckbuilder-game-20261212-1600/leaderboard?utm_source=badge&utm_medium=readme)

Your deck is your health: every point of damage burns cards out of your deck
into a counted ash pile for the rest of the run, so a thin deck hits harder
but dies faster.

## How to play

Open `game/index.html` in a desktop browser (static files, offline, no network).
Click a card or press 1-5 to play it, E to end turn, M to mute, R to restart.
Enemies telegraph their intent; block absorbs damage, whatever gets through
burns that many of your cards. Ash powers Ash cards (+1 damage per 4 ash),
and restore effects un-burn cards back into your deck.

## What's inside

- 12 floors, 3 bosses (floors 4, 8, 12) with a phase-2 intent shift at half HP
- 48-card pool: 18 common, 18 uncommon, 12 rare; Ash-burn, Block-thorns and
  Thin-deck archetypes
- Draft 1 of 3 after every fight (or skip to stay thin), map choice between
  fight / elite / shop / forge, gold shop with card removal, 12 relics with
  counted triggers, forge upgrades and ash restoration
- Countline every frame: floor, deck-HP, hand, energy, ash, enemy intent,
  gold, relics; burn ledger names every card you lose
- Seeded runs (`?seed=`, `?daily=1`), best-floor record, procedural WebAudio,
  ember particles, screen shake on burn
- Screenshot presets: `?shot=hero|draft|shop|boss|win|death|map`
- Autopilot fuzz: `?fuzz=100` plays 100 seeded runs with the real rules

Vanilla JavaScript + Canvas, no libraries. MIT licensed.
