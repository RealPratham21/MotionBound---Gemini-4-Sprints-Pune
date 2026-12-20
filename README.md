# Motionbound: Rivals

> No controllers. No scripted rivals.

**Project:** Gemini Idea Sprints — Gaming track  
**Registration name:** Shadowbound  
**Working product name:** Motionbound: Rivals  
**Status:** Deployed live on Google Cloud Run (`https://motionbound-rivals-1086219815815.asia-south1.run.app`) with Phases 1–3, Phase 4B (live Gemini contextual sledging + `gemini-3.8-flash-lite-tts` voice), Phase 6A (16-bit retro overworld visuals + 8-bit chiptune SFX), Phase 6B (AI Fighter Forge), Phase 6C (16-bit Overworld Chiptune BGM + full webcam preview), and **banter POV + combat-centered gesture polish on branch `fix-banter-pov-and-gestures` (pending review)**.

## 1. Instructions for the coding agent

Read this entire document before modifying code. It is the shared product and engineering context for Antigravity, Google AI Studio, or another event-permitted development tool.

- Build **one phase at a time**. Do not implement all features in the first pass.
- First deliver a functional game with placeholder graphics, then hand controls, then the CPU, then Gemini, then deploy and polish.
- Inspect the existing repository before scaffolding; preserve working code and avoid unnecessary rewrites.
- Keep dependencies and architecture simple. Favor reliable, testable functionality over elaborate visual design.
- For each phase, run the relevant build and small automated checks, provide quick manual test steps, report limitations honestly, and stop for review before starting the next phase.
- Do not assume API access, billing, deployment, or gesture accuracy has been verified. Never claim a mock feature is working AI.
- Use only tools permitted by the event organizers. Confirm whether the change from the shortlisted Shadowbound pitch and the working name are acceptable.

## 2. Product concept

Motionbound: Rivals is an original browser-based, retro pixel-art 2D arena fighting game. The player controls a fighter with two hands using an ordinary webcam, battling an adaptive and outspoken Gemini-powered rival.

The left hand acts as a virtual movement controller. The right hand aims and fires. The opponent adapts its fighting behavior and delivers timely, contextual spoken banter based on what actually happened during the match. An optional later feature lets the player generate their own rival's persona and combat style using Gemini.

**Core promise:** The player's hands become the controller; Gemini makes the rival feel responsive and personal.

The initial scope is single-player. The architecture should make a future multiplayer mode possible without introducing networking complexity now.

## 3. Gameplay and controls

### Arena and match

- One fixed side-view arena with a floor and a few raised platforms. Two fighters: player versus CPU.
- Players move horizontally, jump, aim projectiles, shoot and shield. No scrolling camera required.
- Show both health bars, player ammunition, a crosshair and match timer.
- Implement damage, collisions, boundaries, defeat, victory and restart. Reset all transient state on restart.
- Start with configurable values: 100 HP each, 20 player bullets, 10 HP damage per normal hit, approximately 350 ms player shot cooldown. Treat these as tuning defaults, not fixed requirements.
- Give shields a limited duration or energy/recovery constraint. Make the CPU beatable with capped fire rate, reaction delay and imperfect aim.
- Avoid ammo softlocks: use a clear finite match timer and HP-based tiebreaker, or limited ammo pickups. Prefer the simplest working option; the player should not have unlimited shooting.
- Keyboard/mouse is a debug/accessibility fallback, not the central experience.

### Gesture mapping

| Hand | Physical input | Action |
|---|---|---|
| Left | Horizontal movement relative to neutral palm position | Move left/right; dead zone stops movement |
| Left | Quick upward movement | Jump once if grounded |
| Left | Closed fist | Shield while held, subject to game limits |
| Right | Move an open palm | Move on-screen aim crosshair |
| Right | Open palm → closed fist | Fire exactly one projectile toward last valid aim |
| Right | Reopen palm | Rearm next shot |

Use a brief calibration step to capture comfortable neutral positions and account for camera mirroring. Use handedness, not array indices, to distinguish hands. Map the right palm's calibrated range to the arena coordinate system, not the webcam panel or entire browser window.

Use smoothed palm positions, a neutral dead zone, confidence thresholds, debouncing, time-based upward velocity and a jump cooldown. Detect shooting on a stable open-to-fist edge, not continuously while the fist is held. Freeze aim while the shooting fist is closed. Rearm only after a stable open palm; reacquisition must not cause phantom shots. Prefer native recognizer labels for open palm/closed fist rather than training a custom model.

If a hand is lost, safely neutralize that hand's actions. Avoid stale movement/shielding, repeated jump or auto-fire. Display tracking status and offer recalibration. Test both hands operating simultaneously.

## 4. Architecture and technology

### Recommended stack

- React + TypeScript + Vite: app shell, menus, calibration, HUD, webcam panel.
- Phaser.js (Arcade Physics): 2D rendering, scene lifecycle, character physics, gravity, platforms, projectile collisions, animations.
- `@mediapipe/tasks-vision`: Gesture Recognizer in VIDEO mode with two hands; returns live landmarks, handedness and gesture classes. Bundle compatible pretrained `.task` model + runtime/WASM assets or use reliable version-pinned asset URLs. Verify the installed version's API.
- Node.js + Express: server-side Gemini integration and production static frontend hosting.
- Google GenAI SDK (`@google/genai`): use an available, suitable low-latency Gemini model configured through the server environment, not a guessed hardcoded model ID.
- Google Cloud Run: deploy one web service containing both frontend and backend; Secret Manager for production credentials.

No Python backend, databases, accounts, custom ML training, remote frame processing or GPU server required for this MVP.

```text
Webcam -> MediaPipe (local browser inference) -> normalized PlayerInput
                                               |
Keyboard/mouse debug input --------------------+--> Phaser combat simulation
                                                       |
                                              summarized game telemetry
                                                       |
                                         HTTPS -> Express -> Gemini API
                                                       |
                                       validated strategy + contextual dialogue
                                                       |
                                      local CPU controller / audio / subtitles
```

Target ~60 FPS game rendering; start with a throttled camera-inference loop around 15–30 FPS. Avoid running synchronous inference more frequently than necessary, and keep per-frame render state out of React's component state. If performance is inadequate, reduce webcam resolution/inference rate; consider a worker if warranted. Webcam frames stay local for the baseline product.

Use a common per-tick input interface for gesture input, keyboard fallback and CPU controller:

```ts
type PlayerInput = {
  move: number; // -1 to 1
  jump: boolean;
  shield: boolean;
  aimX: number;
  aimY: number;
  shoot: boolean; // one-shot event, not held state
};
```

Keep game rules independent from the source of input. A practical structure is game scenes, input adapters, combat rules, bot controller, gesture recognizer, Gemini client, and a small server API. Do not build a complex ECS or multiplayer server for V1.

## 5. CPU opponent: deterministic first

Implement a straightforward local state machine with approach, attack, dodge, retreat and shield behaviors. For example:

1. If a nearby incoming projectile presents danger, dodge or shield.
2. If health is low and space is available, retreat.
3. If player is in suitable range and cooldown permits, aim and fire.
4. Otherwise, approach/reposition.

Use the same movement, physics, damage and cooldown rules as the player. Make tactical decisions several times per second independent of frame rendering; use simple bounded reaction delays and inaccuracy. Make difficulty tunable.

The bot must complete matches even without internet or Gemini. Gemini will later influence the existing behavior priorities, not replace local physics or directly execute code.

## 6. Gemini feature roadmap

Implement incrementally after the baseline game works. The first two features are prioritized; the third is optional.

### A. Adaptive combat — priority 1

Every ~8–10 seconds (or after a significant event subject to the same cooldown), summarize recent combat telemetry: positions/range, health, ammunition, shots/hits/misses, jumps, shields, dodges, recent strategies and major events.

Request a bounded JSON response from Gemini, for example:

```json
{
  "strategy": "defensive",
  "preferredAction": "dodge",
  "aggression": 0.35,
  "dialogue": "Those shots are getting closer. Time to change things up."
}
```

Define a schema with allowed strategy/action enums and bounded aggression. Validate and clamp all model output before use. Apply valid strategies to the deterministic controller until the next update. Do not give the model arbitrary code execution, direct HP changes, guaranteed hits or unbounded actions.

Use one outstanding request per match, request timeouts, cancellation/ignore stale responses on restart, a per-match cap and a periodic cooldown. A two-minute match at ten-second intervals needs roughly 12 calls. Never block the game loop waiting for Gemini. On timeout, errors or rate limits, keep the last valid strategy or local CPU fallback and show a discreet status distinguishing live AI from fallback.

### B. Contextual dialogue and sledging — priority 2

Return a short dialogue in the same strategic Gemini response when appropriate rather than making a separate model call for every event.

Examples:
- Several missed shots: "At this point, the wall is your real opponent."
- Successful dodges: "Alright, you're getting better. Let's change things up."
- Comeback at low health: "Still standing? You've earned my respect."

The dialogue should reflect actual telemetry, the rival's persona and a short recent dialogue history. Keep it competitive, playful, concise, focused on the game, non-discriminatory and non-personal. Avoid repetitive lines and excessive speech. Use subtitles and browser speech synthesis initially; provide a mute toggle, make speech non-blocking and avoid overlapping queued lines. If speech is unavailable, subtitles remain usable.

**Optional extension:** Gemini-generated voice or two-way voice interaction through Gemini Live API, only after the core deployment is stable. Explicitly request microphone permission and make recording transparent; never require it for gameplay.

### C. Rival Creator — priority 3 / stretch

Before a match, let the player describe a rival: e.g., "An arrogant, fast-moving ranged fighter."

Gemini generates a validated persona configuration with name, personality, playstyle, bounded speed/aggression/defense attributes and dialogue tone. Reuse existing original sprite choices in the MVP. The game consumes the configuration to alter actual movement/attack preferences within balanced constraints. Do not merely generate flavor text or let Gemini assign unfair stats.

Generating original rival artwork/sprite sheets, additional character selection, gesture-controlled menus and online multiplayer are later extensions. No arbitrary generated code.

## 7. Visual and UX direction

Use the supplied gameplay concept image, if available, as **a visual reference, not a screenshot of implemented functionality**. The core layout should resemble that concept:

- Main screen: fixed 2D arena with original retro pixel-art style, moonlit industrial/fantasy ruin, a few platforms, blue/cyan player and red/orange rival.
- Webcam preview beside or inset within the arena, visible two-hand landmark tracking, concise control labels and status.
- Readable health bars, timer, ammo indicator, crosshair and short rival dialogue strip.
- Meaningful game feedback: shots, hits, shield effect, jump, damage, win/lose and AI connectivity.
- Simple start/calibrate/play/restart flow. Request camera access only upon user action; clean up camera tracks and loops on exit.
- Placeholder shapes during early phases are acceptable. Later add original sprites, sound and particle effects. No copied game characters, artwork, levels, or branding. Avoid ornamental dashboards and excessive text.

## 8. Phased build plan

These are rough sprint timeboxes, not promises. Complete the current phase and validate it before moving on. Drop optional polish/features if a deadline approaches.

| Phase | Timebox | Deliverable and exit check |
|---|---:|---|
| 1 — Combat sandbox | 45 min | One arena; keyboard/mouse movement, jump, aim, shoot, shield; health/ammo, collision and match-state logic; playable against a passive test enemy. |
| 2 — Gestures | 60 min | Both hands recognized and mapped to all five core actions; calibrate, avoid phantom shots, test hand loss and simultaneous movement/aim. |
| 3 — CPU | 30 min | CPU moves, shoots, dodges and can win or lose; complete a real match and restart without Gemini. |
| 4 — Gemini | 45 min | Real backend calls; validated strategy affects play; contextual subtitles and spoken banter; network failure does not freeze combat. |
| 5 — Cloud Run | 45 min | Production build, public HTTPS URL, working webcam and live Gemini API from deployed app. |
| 6 — Polish | 105 min | Improve original artwork, animations, sound, controls and balance. If time remains, implement Rival Creator; voice or multiplayer last. |

Total nominal time: 5.5 hours. Obtain a playable, deployed build before spending time on extra features. Check Cloud Run access/billing early; do not rely on unconfirmed promotional credits.

## 9. Deployment and security

- Local development: one repository with clear npm scripts for dev, build and start. Document actual commands and prerequisites after implementation.
- Use HTTPS in production (webcam permission requires a secure context; localhost is suitable for local tests).
- Keep credentials server-side in an environment variable/Secret Manager. Provide an example environment file with placeholders only; never commit keys, expose them in Vite client variables, or return them to the browser.
- Serve the built frontend and API from a single Cloud Run container. Listen on the provided `PORT` at `0.0.0.0`. Verify build commands, dependencies and asset paths.
- Validate incoming telemetry, constrain output length, rate-limit public AI endpoints, enforce a server-side call budget and timeout, and avoid logging sensitive webcam/microphone data.
- Deploy to a legitimately accessible billing-enabled project with organizer-approved resources. Smoke-test the live public URL in a separate browser profile; verify camera permission, actual AI calls, graceful fallback and restart.
- Do not claim deployment success without verifying the public URL.

## 10. Definition of done

**Required submission MVP:**
- [ ] One complete, playable match with gesture-based movement, jump, shield, aim and fire.
- [ ] Health, constrained ammo, collisions, CPU combat and explicit win/lose/restart.
- [ ] Real Gemini API integration that changes CPU strategy; clear evidence of live responses.
- [ ] Contextual subtitles and, where supported, spoken combat banter.
- [ ] Public Cloud Run URL tested independently.
- [ ] Sensitive credentials not exposed; game continues when Gemini fails.

**Optional:** Rival Creator, additional arenas or characters, two-way voice, multiplayer, gesture-only menus.

Run a production build and focused tests for state transitions, cooldown/ammo rules, input edge handling and invalid Gemini responses. Manually test webcam handedness/mirroring, both hands together, accidental triggers, tracking loss, a full match, restart and the deployed URL. Record observed limitations and actual current implementation status in this file after each phase.

## 11. Future multiplayer (not V1)

Reuse the input abstraction and combat rules. Later add room codes and WebSockets, an authoritative server for game state/damage/ammo, bounded network updates, reconnect handling and fair validation of generated rival abilities. Keep camera tracking local for each player. Do not implement any of this until the single-player version is reliable and deployed.

## 12. First instruction to the coding agent

Start **Phase 1 only**. Set up the minimal runnable React/TypeScript/Phaser project and implement a basic fixed arena with simple placeholder fighters, keyboard/mouse controls, movement, jump, aim, projectiles, shield, health, constrained ammo, match timer and win/lose/restart behavior. Ensure the game runs locally, verify the build, and provide concise manual test instructions. Keep the input layer separable for MediaPipe. Do not implement Gemini, webcam controls, full CPU AI, multiplayer or elaborate artwork yet. Stop after reporting the current status and any blockers.

## 13. Current implementation status

### Phase 1 — Combat sandbox (branch `phase-1-combat-sandbox`)

- **Implemented:**
  - React + TypeScript + Vite + Phaser 3 Arcade Physics scaffold with minimal dependencies (`react`, `react-dom`, `phaser`, `vitest`).
  - Fixed 1280×720 side-view arena with floor, side walls, three raised platforms, placeholder blue player and red passive dummy enemy, aiming crosshair, aim-line indicator, shield ring, and hit/block/no-ammo floating text.
  - Pure combat rules (`src/game/rules.ts`) decoupled from Phaser and input sources: configurable defaults (`src/game/config.ts`), 100 HP, 20 ammo, 10 HP damage, 350 ms shot cooldown, limited shield energy with depletion lock and recharge delay, 90 s match timer with HP/draw tiebreakers, KO resolution, and full restart state reset.
  - Shared `PlayerInput` adapter interface (`src/game/input/InputAdapter.ts`) with `KeyboardMouseInput` (one-shot shoot/jump edges, blur cleanup, pointer-to-arena coordinate mapping) and `PassiveEnemyInput`.
  - Minimal HUD shell (`src/App.tsx`) driven by throttled snapshots (no per-frame React render loop), start/end overlays, Restart button/`R`, and an explicit debug helper (`Test Enemy Shot` / `E`) to fire one projectile from the passive dummy for verifying damage, shield blocking, and defeat states.
  - Automated unit tests (`src/game/rules.test.ts`, `src/game/input/KeyboardMouseInput.test.ts`).
- **Local commands:**
  - `npm install` — install dependencies
  - `npm run dev` — start local Vite dev server (`http://localhost:5173`)
  - `npm test` — run Vitest unit tests
  - `npm run build` — TypeScript check (`tsc -b`) and production bundle (`vite build`)
  - `npm run preview` — preview the built bundle locally
- **Not yet implemented / limitations:**
  - No backend server, Gemini API integration, banter, subtitles, or TTS (Phase 4).
  - No Cloud Run deployment (Phase 5).
  - Placeholder rectangle/circle visuals only; no audio, sprites, or animations (Phase 6).

### Phase 5 — Google Cloud Run Deployment (branch `phase-5-cloud-run`)

- **Implemented:**
  - Multi-stage `Dockerfile` (Node 22 slim) building both Vite frontend + synced MediaPipe WASM (`dist/`) and compiled Express API (`dist-server/`) into a single non-root production container (`NODE_ENV=production`, `PORT=8080`, `node dist-server/index.js`).
  - `.dockerignore` excluding `.env`, `node_modules/`, local build artifacts, and `.git/` so secrets are never uploaded to Cloud Build.
  - Deployed to Google Cloud Run (`asia-south1`, project `gdp-event-vzwvvp`, service `motionbound-rivals`) with `GEMINI_API_KEY` stored in **GCP Secret Manager** (`gemini-api-key:latest`) and bound to the Cloud Run runtime service account.
- **Live public HTTPS URL:** `https://motionbound-rivals-1086219815815.asia-south1.run.app`
- **Redeploy command (from repo root):**
  ```powershell
  gcloud run deploy motionbound-rivals --source . --region asia-south1 --allow-unauthenticated --memory 512Mi --cpu 1 --min-instances 0 --max-instances 3 --timeout 60 --set-env-vars "NODE_ENV=production,GEMINI_BANTER_MODEL=gemini-3.5-flash-lite,GEMINI_TTS_MODEL=gemini-3.8-flash-lite-tts,GEMINI_TTS_VOICE=Puck,BANTER_MAX_CALLS_PER_MATCH=15" --set-secrets "GEMINI_API_KEY=gemini-api-key:latest" --quiet
  ```
- **Verified on live public HTTPS URL:**
  - `GET /` returned `200`, `HEAD /mediapipe/wasm/vision_wasm_internal.wasm` returned `200`.
  - `GET /api/health` returned `{"ok":true,"aiConfigured":true,"banterModel":"gemini-3.5-flash-lite","ttsModel":"gemini-3.8-flash-lite-tts","maxCallsPerMatch":15}`.
  - Live `POST /api/banter` returned `source: "gemini-live"`, `audioStatus: "gemini-tts"`, and full `audio/wav` speech payload.
- **Pending manual browser verification:**
  - Open the live HTTPS URL in Chrome/Edge (including an incognito/separate profile) to manually verify camera permission prompt, two-hand tracking, spoken VEX voice playback, chiptune SFX, and full match + restart.

### Gameplay & AI Polish — Rival Banter POV & Gesture Aim/Movement (`fix-banter-pov-and-gestures`)

- **Rival win/loss POV fix (`server/prompts.ts`):** Replaced ambiguous player-centric `Match phase: defeat/victory` wording with unmistakable rival-POV `MATCH RESULT` + `[WINNER]`/`[LOSER]` scoreboard markers so the rival always gloats when it wins and only makes salty excuses when it actually loses.
- **Combat-centered aiming & responsive movement (`src/game/gestures/GestureInterpreter.ts`, `src/game/input/GestureInput.ts`, `src/game/gestures/WebcamGestureTracker.ts`, `src/components/WebcamPanel.tsx`):**
  - Anchored neutral right-hand aim to the combat horizon (`~71%` down the arena, between platforms and ground fighters) with a camera-safe `computeRightAimBox` (`bottomY <= 0.86`) so aiming down at ground-level enemies is effortless without dropping your hand out of the webcam frame.
  - Synced the webcam overlay's orange aim box and horizon guide directly with `computeRightAimBox`, expanded aim sensitivity to `50%–200%`, and halved double-smoothing lag (`rightSmoothingMaxTauMs: 185 → 80`, `aimLerpTauMs: 48 → 24`).
  - Tightened left-hand horizontal travel (`leftMoveRangeX: 0.145 → 0.105`), added landmark-assisted closed-fist fallback for Shield (`countExtendedFingers === 0`), and added a horizontal-strafe guard on upward jump flicks to prevent accidental jumps while dodging.
- **CPU difficulty rebalance (`src/game/ai/CpuController.ts`):** Tuned **Easy**, **Normal**, and **Hard** presets to feel genuinely distinct with webcam gestures — Easy is now chill and forgiving (`2.6s` fire pacing, `400ms` reaction, `15%` dodge, `0.38 rad` spread, `52%` speed, `1.6s` opening grace, and damped forged-rival aggression), Normal is a fair back-and-forth fight, and Hard stays fast and punishing (`720ms` pacing, `75ms` reaction, `92%` dodge, predictive lead).

### Phase 6C — 16-Bit Overworld Chiptune BGM (branch `phase-6c-retro-bgm`)

- **Implemented:**
  - Zero-dependency Web Audio 16-bit overworld music sequencer (`src/game/audio/RetroBgm.ts`) playing a 100% original 8-bar bouncy arcade loop (low-pass filtered square lead, triangle arpeggio harmony, bouncy oom-pah triangle bassline, and crisp light percussion) with lookahead Web Audio clock scheduling.
  - **Voice auto-ducking:** Automatically ducks BGM volume smoothly (~24%) whenever Gemini's spoken rival voice (`banterState.isSpeaking`) is active, then fades smoothly back up once the rival finishes talking.
  - **Final 20s Hurry Up!** Automatically boosts tempo (`136 → 158 BPM`) during the final 20 seconds of a match, stops cleanly on match end so victory/defeat fanfares shine, and drops to a softer volume (`60%`) when returning to the Fighter Forge screen.
  - Independent **`Music: On / Off`** toggle in `BanterBar` alongside `SFX` and `Voice`, plus unit tests (`src/game/audio/RetroBgm.test.ts`).

### Phase 6B — Instant 16-Bit AI Fighter Forge (branch `phase-6b-fighter-forge`)

- **Implemented:**
  - Pre-match optional **AI Fighter Forge** on the Start Screen (`src/App.tsx`, `src/index.css`) letting the player optionally enter a **Name** and **Look/Vibe** for **Your Fighter (P1)** and/or **Rival (CPU)** before hitting **Start Match** (plus `Reset Defaults` and `Edit Fighters` / `Fighters` navigation).
  - **Zero-delay defaults:** Leaving both descriptions blank skips any network call and launches instantaneously with **BOLT** vs **VEX** (while still honoring custom fighter names!).
  - Backend `POST /api/forge` endpoint (`server/forgeTypes.ts`, `server/forgeService.ts`, `server/app.ts`, `server/index.ts`) powered by `gemini-3.5-flash-lite` (`thinking_level: "minimal"`, strict JSON Schema) generating high-contrast 10-color pixel palettes, headgear (`cap | horns | crown | hood | visor | wizard_hat | samurai | mohawk`), accessories (`none | scarf | cape | wings | jetpack | halo`), custom projectile/shield colors, and for the Rival: in-character trash-talk `persona`, matched Gemini TTS `voice` (`Puck | Fenrir | Charon | Kore`), and fair bounded `strategyProfile` (`aggression` strictly clamped `0.25–0.85`; zero HP/damage/cooldown buffs). Includes deterministic keyword-aware local fallback if offline or missing API key.
  - Dynamic 16-bit pixel sprite composer (`src/game/visuals/RetroPixelArt.ts` — `buildFighterTextures`) repainting all 6 animated poses (`idle`, `run1`, `run2`, `jump`, `shoot`, `hit`) + 2 spinning projectile frames in-place on Phaser `CanvasTexture`s with exact `64×88` / `48×76` hitbox preservation.
  - Roster-aware live banter (`server/prompts.ts`, `server/validation.ts`, `server/geminiBanterService.ts`, `src/game/banter/BanterController.ts`): forged Rival speaks in-character using their custom name, persona, and chosen Gemini TTS voice while roasting the player by their chosen name!
  - Input focus guard in `KeyboardMouseInput` & `ArenaScene` so typing spaces/arrow keys/`R` into Forge inputs never triggers game hotkeys.
  - Automated unit tests (`server/forge.test.ts`).

### Phase 6A — 16-Bit Retro Overworld Visuals & Chiptune SFX (branch `phase-6-retro-visuals`)

- **Implemented:**
  - Procedural 8-bit/16-bit pixel-art texture generator (`src/game/visuals/RetroPixelArt.ts`) with `pixelArt: true` and `NEAREST` filtering (zero external image dependencies, 100% original characters and tiles):
    - Original animated 6-frame pixel fighters: **BOLT** (cyan/blue hero) and **VEX** (crimson/gold horned rival) with idle, 2-frame run stride, jump pose, shoot recoil, hit flash, grounded shadow, and facing flip.
    - Bright classic retro overworld arena: stepped periwinkle sky, drifting pixel clouds, rolling green pixel hills, scalloped lime-green grassy raised platforms over decorative earthy-brown striated support pillars (zero collision change), beveled terracotta masonry ground and side walls, spinning 2-frame pixel plasma/fireball projectiles with spark trails, impact bursts, landing dust puffs, and camera micro-shake on hits/shield breaks/KOs.
  - Zero-dependency Web Audio 8-bit chiptune SFX synthesizer (`src/game/audio/RetroSfx.ts`) with square/triangle/noise effects for start fanfare, jump, player/enemy fire, hit, shield block, shield break, empty ammo, cover impact, victory, defeat, and draw — balanced below VEX's Gemini spoken voice, with an independent `SFX: On / Off` toggle in `BanterBar`.
  - Retro arcade HUD & UI overhaul (`index.html`, `src/App.tsx`, `src/components/BanterBar.tsx`, `src/index.css`) featuring `Press Start 2P` arcade headers (`WORLD 1-1`, `BOLT · P1`, `VEX · CPU`), segmented retro HP bars, orb ammo readouts, chunky arcade buttons, and an SNES-style dialogue frame for VEX.
  - Automated unit tests (`src/game/audio/RetroSfx.test.ts`).
- **Observed limitations:**
  - `Press Start 2P` loads from Google Fonts with automatic `ui-monospace` fallback when offline.
  - Web Audio SFX unlock on first user interaction (`Start Match` / `Restart Match`) per browser autoplay policy.

### Phase 4 — Contextual Sledging & Spoken Gemini Voice Banter (branch `phase-4-banter`)

- **Implemented:**
  - Lightweight Node/Express backend (`server/index.ts`, `server/app.ts`, `server/geminiBanterService.ts`, `server/prompts.ts`, `server/validation.ts`, `server/rateLimiter.ts`) serving `GET /api/health`, `POST /api/banter`, and (in production) static `dist/` assets on `0.0.0.0:$PORT`.
  - Official `@google/genai` SDK (`v1beta` Interactions API) using env-configured low-latency models (`.env.example`):
    - **Roast generation:** `GEMINI_BANTER_MODEL` (default `gemini-3.5-flash-lite`, `thinking_level: "minimal"`, optional switch to `gemini-helium`), constrained with JSON Schema `{ dialogue, spokenText, style }`, concrete combat receipts, cliché rejection, and rolling recent-line deduplication.
    - **Spoken delivery:** `GEMINI_TTS_MODEL` (default `gemini-3.8-flash-lite-tts`) with `speech_metadata` acting directions (`style`) and subtle vocal cues (`<laugh>`, `<chuckle>`, `<sigh>`, `<scoff>`), returning `audio/wav` playable directly in the browser.
  - Strict guardrails: telemetry schema validation & clamping, per-IP sliding-window rate limiting, per-match call cap (`15` calls), server-side timeouts, single in-flight client request with stale-response cancellation on restart, and graceful degradation (`gemini-live-voice` → `gemini-live-text` → `local-fallback` / `offline`) so combat never blocks.
  - Combat receipt tracker (`src/game/banter/BanterTelemetryTracker.ts`) wired into `ArenaScene` tracking miss streaks, platform/cover whiffs, accuracy, shield turtling, shield breaks, empty ammo, jump spam, hit streaks, HP comebacks, input mode, and match end.
  - Non-blocking rival voice player (`src/game/banter/BanterAudioPlayer.ts`, single-voice replacement with browser `speechSynthesis` fallback) and retro **Rival Banter subtitle bar** (`src/components/BanterBar.tsx`) with `VEX` speaker pulse, live AI status pill, and `Voice: On / Muted` toggle.
  - Vite dev proxy (`/api` → local Express server on `API_PORT=8787`), `npm run dev` running Express + Vite concurrently, `npm run build` compiling frontend + server (`dist/` + `dist-server/`), and `npm start` serving production.
  - Automated unit tests (`server/banter.test.ts`, `src/game/banter/BanterController.test.ts`).
- **Local setup & commands:**
  - Copy `.env.example` to `.env` and set `GEMINI_API_KEY=<your key>` (never commit `.env`).
  - `npm run dev` — starts Express API (`8787`) + Vite frontend (`5173`) together.
  - `npm test` — runs all frontend + server Vitest suites.
  - `npm run build` — compiles frontend (`dist/`) and server (`dist-server/`).
  - `npm start` — serves built `dist/` + `/api/*` from Express (Cloud Run ready).
- **Observed limitations / next increments:**
  - Live Gemini text + `gemini-3.8-flash-lite-tts` acted voice banter (`GEMINI LIVE · VOICE`) verified locally with a real `GEMINI_API_KEY`; without a key or when offline, the app transparently drops to `LOCAL FALLBACK` / `AI OFFLINE` without stalling combat.
  - Gemini-driven adaptive CPU strategy shifts (Feature A) are deferred to a follow-up increment after Cloud Run deployment (Phase 5); the `ArenaScene.setCpuStrategyProfile` hook is already in place.

### Phase 3 — Deterministic local CPU rival (branch `phase-3-cpu`)

- **Implemented:**
  - Pure deterministic CPU state machine (`src/game/ai/CpuController.ts`, `src/game/ai/types.ts`) running offline with `dodge`, `shield`, `retreat`, `attack`, and `approach` behaviors via the same `PlayerInput` interface and combat rules (100 HP, 20 ammo, cooldowns, shield energy/lock, collisions) as the human player.
  - Incoming projectile threat prediction with bounded reaction delay, platform line-of-sight checks, wall/corner escape logic, capped fire pacing, and bounded angular aim spread so matches are genuinely beatable with webcam gestures or keyboard/mouse.
  - Tunable difficulty presets (`Easy`, `Normal`, `Hard`) selectable from the Start screen and footer, plus a Phase-4-ready `CpuStrategyProfile` hook (`strategy`, `preferredAction`, `aggression`) exposed on `ArenaScene`.
  - Updated rival HUD showing `RIVAL CPU`, live tactical state pill, CPU ammo, and CPU shield bar; clean AI state reset on start/restart.
  - Automated unit tests (`src/game/ai/CpuController.test.ts`).
- **Observed limitations / pending live playtest:**
  - Difficulty pacing (`Easy`/`Normal`/`Hard`) and aim spread are tuned analytically and verified by unit tests, but have not been live-playtested across full webcam matches yet—feel free to tweak difficulty or ask for tuning after playing a couple of rounds.
  - CPU runs purely on local deterministic heuristics for now; Gemini-driven adaptive strategy shifts and spoken banter come in Phase 4.

### Phase 2 — Two-hand webcam gestures (branch `phase-2-gestures`)

- **Implemented:**
  - `@mediapipe/tasks-vision` (`1.5.0`) `GestureRecognizer` in `VIDEO` mode (`numHands: 2`), running 100% locally in the browser with GPU delegate and automatic CPU fallback.
  - Local WASM asset sync (`scripts/sync-mediapipe-assets.mjs` via `predev`/`prebuild`) copying matching `vision_wasm_*` binaries from `node_modules/@mediapipe/tasks-vision/wasm` into `public/mediapipe/wasm/`; pretrained `gesture_recognizer.task` loaded from Google's versioned MediaPipe model URL (overridable via `VITE_MEDIAPIPE_MODEL_URL`).
  - Pure, unit-tested gesture interpreter (`src/game/gestures/GestureInterpreter.ts`) mapping MediaPipe landmarks, handedness labels (never array indices), and native `Open_Palm` / `Closed_Fist` classes into `PlayerInput`:
    - Left hand: smoothed horizontal offset + neutral dead zone → movement; time-based upward velocity + cooldown (blocked on reacquisition and while shielding) → jump; debounced `Closed_Fist` → shield.
    - Right hand: speed-adaptive smoothed aiming with micro-jitter deadband, adjustable aim sensitivity (`50%–150%`), and 60 FPS crosshair interpolation mapped to 1280×720 arena coordinates; **Thumb+Index Pinch (default)** or **Open Palm → Closed Fist** selectable via the `Fire Trigger` toggle (with landmark-assisted open-hand fallback so quick unfisting never stalls aiming/rearming), pre-trigger aim lock, and `'unarmed'` reset on hand loss to prevent phantom shots.
    - Brief (~1.6 s) two-hand calibration capturing neutral positions with automatic pre-mirrored handedness alignment, plus manual `Swap L/R` toggle.
  - Throttled (~20 FPS) webcam capture + landmark/guide canvas overlay (`src/game/gestures/WebcamGestureTracker.ts`), user-initiated camera permission, full track/RAF/recognizer cleanup on stop/unmount, and `GestureInput` + `SwitchableInput` adapters (`src/game/input/`) bridging into Phaser's 60 FPS loop with staleness neutralization.
  - Side webcam panel (`src/components/WebcamPanel.tsx`) with live preview, tracking/action badges, calibration progress, `Swap L/R`, and `Webcam Gestures` / `Keyboard + Mouse` toggle.
  - Automated unit tests (`src/game/gestures/GestureInterpreter.test.ts`, `src/game/input/GestureInput.test.ts`).
- **Observed limitations / pending live verification:**
  - Live webcam lighting, handedness mirroring, simultaneous two-hand comfort, and gesture thresholds have **not** been tested against a physical camera yet; thresholds (`leftDeadZoneX`, `leftMoveRangeX`, `jumpVelocityThreshold`, `rightAimHalfSpanX/Y`) may need minor tuning after live user testing.
  - `gesture_recognizer.task` is fetched from Google's model CDN on first camera start unless `VITE_MEDIAPIPE_MODEL_URL` points to a local copy.
  - Inference runs on the main thread (throttled to ~20 FPS at 640×360); if older hardware shows stutter, resolution/FPS can be reduced or inference moved to a Web Worker.



