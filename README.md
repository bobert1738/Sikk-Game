# Operation Warhound: Beach Assault

A gritty WWII-inspired first-person shooter that runs in the browser. Every soldier is an
anthropomorphic dog: American bulldogs storm a fortified beach held by German shepherds.
Every battle is 50 vs 50, with AI filling every slot a human doesn't take.

The setting is fictional. There are no political symbols or insignia; flags are the modern
U.S. and German flags.

## Play

The game is a static site with no build step.

```
python3 -m http.server 8000     # or any static file server
# open http://localhost:8000
```

It also works on GitHub Pages: Settings → Pages → deploy from the branch root.
(Opening `index.html` straight from disk will not work, because browsers block ES modules on `file://`.)

## Install on iPhone

Open the hosted game in Safari, tap **Share → Add to Home Screen**. It gets its own icon, opens full
screen and, after the first load, single player works offline. (This needs an `https://` address such
as GitHub Pages.)

## Modes

- **Single player** – you plus 49 AI squadmates against 50 AI enemies.
- **Split-screen** – two players on one screen, same side or opposing sides. Player 2 uses a
  controller; player 1 uses keyboard + mouse or a second controller.
- **Online** – peer-to-peer. One player hosts (public or private), others join with the
  5-letter code or from the public list. The host's browser runs the battle; if the host leaves,
  the battle ends. Connections are brokered by the free public PeerJS service.

Pick either faction before each battle.

| | U.S. Bulldogs | German Shepherds |
|---|---|---|
| Role | Attack: take the seawall, then three bunkers | Defend until the attackers run out of reserves or time |
| Weapon | M1 Garand, 8 rounds, semi-auto, bayonet | MP40, 32 rounds, full-auto, butt strike |

## Controls

| | Keyboard | Controller |
|---|---|---|
| Move / look | WASD / mouse | Left / right stick |
| Fire / aim | LMB / RMB | RT / LT |
| Sprint | Shift | Click left stick |
| Jump / crouch | Space / C | A / B |
| Reload | R | X |
| Melee | V or F | Y or click right stick |
| Grenade | G | RB |
| Scoreboard / pause | Tab / Esc | Back / Start |

Touch devices get on-screen controls (single player and online).

## Code map

| File | What it does |
|---|---|
| `src/world.js` | Heightfield terrain, bunkers, obstacles, colliders, cover points, sea and sky |
| `src/models.js` | Procedural dog soldiers, weapons, flags |
| `src/soldiers.js` | Soldier state, movement/collision, skeleton posing, instanced rendering |
| `src/sim.js` | Ballistics, damage, grenades, artillery, objectives, reinforcements |
| `src/ai.js` | Target acquisition, cover-to-cover assault, defensive positions |
| `src/player.js` | First-person controller, view model, HUD |
| `src/net.js` | Host/client netcode over PeerJS |
| `src/fx.js`, `src/audio.js` | Particles, tracers, decals; synthesized sound |
| `src/main.js` | Menus, match lifecycle, render loop, split-screen |

All models, textures and sounds are generated in code. Third-party libraries (MIT) are vendored
in `vendor/`: three.js and PeerJS.

Append `?loopback` to the URL to run online mode between tabs of one browser without WebRTC
(used for testing).
