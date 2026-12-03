# My Family's Games — Product specification

**Status:** Product direction and proposed requirements; not a statement of implemented features  
**Date:** 2026-12-03  
**Working product name:** My Family's Games (branding provisional)  
**Existing repository:** motion-games  
**Primary platform:** Windows desktop, built on the existing Flutter application

## 1. Vision

Turn the devices a household already owns into an accessible, enjoyable family gaming console. A Windows PC or laptop hosts games; its screen, a smart TV, smartphones, a webcam and eventually wearable devices can participate according to the game and the players' preferences.

The product combines physical motion-controlled play, traditional social games and future family-friendly experiences. It is not limited to motion games, and it must not require specialised gaming hardware, a paid subscription, or a cloud service to play locally. The product should work for a solo player as well as a family or group sharing a room.

The aim is not to reproduce a specific commercial console, but to make shared play easy, responsive and enjoyable using ordinary hardware. The platform should grow by adding games and device capabilities rather than by rebuilding its foundations.

### 1.1 Product principles

- Fun and responsiveness take precedence over visual complexity and technical novelty.
- The Windows host is the only mandatory device for console use. Each game declares any additional capabilities needed for a particular control mode.
- Local play first: no account or internet dependency for core gameplay after installation. Casting discovery or launch may have external dependencies; a direct local browser connection must remain available.
- Phones can join through an ordinary browser without mandatory app installation for compatible controller pages. A single universal Flutter companion app with an embedded WebView is the preferred delivery path for motion-enabled and other hardware-intensive controllers; individual games still supply their own web controller pages.
- TV and phone connections are optional, not global prerequisites.
- A single, ungrouped game library for now. Do not introduce categories, collections or sub-apps on the home screen prematurely.
- Family-friendly, approachable content for children, teenagers and adults; preserve Zimbabwean/African relevance while welcoming international audiences.
- Reuse existing working games, assets, recognizers, tests and platform code. Incremental evolution, not a rewrite.
- Each game defines zero, one or multiple optional phone controller pages. When several are available, each phone independently chooses its preferred compatible page for the active game; no session-wide requirement to use the same control method.
- Hardware capability and game compatibility determine the available configurations. Do not promise every input method for every game.

### 1.2 Scope boundaries

Windows is the initial console platform. Existing Android standalone/phone-hosted functionality should be preserved; this proposal does not require retiring it. Game Night integration and smartwatches are future work, not prerequisites to shipping the initial console. Online multiplayer, cloud accounts, commercial storefronts, extensive player profiles, tournaments and dedicated hardware are not required for the initial release.

## 2. Current baseline and migration implications

The current repository README and technical documents describe:

- A Windows Flutter shell with native WebView2 game hosting, webcam capture, MediaPipe Tasks Web and shared Dart motion recognizers compiled to JavaScript.
- Three existing games: Smash Tennis, Little Knights and KayKit Brawl. All support CPU opponents; the combat games have existing duel/control modes. Preserve these games, modes and artwork.
- Shared Three.js/web game assets and display hosting code. Windows can render locally or move the game to another attached display. Optional Windows Cast support starts the shared local display server and relays motion packets to a TV game page.
- The current browser game owns its simulation. The display server and TV shell are designed around a single active display session, rather than independent simultaneous player renderers. The existing architecture documentation notes same-origin checking without an explicit pairing code; that is not sufficient for a multi-client role model.
- Existing TV audio is generated at simulation events and rendered through Web Audio. Bundled assets and autoplay fallback already exist.
- Existing Android secure-display setup, wake lock, and local HTTP browser support; Windows virtual-host HTTPS is only for the embedded local WebView, not automatically a trusted HTTPS endpoint for external phones.
- Existing family-assisted tennis timing, player movement and latency compensation. Two-human tennis is not yet wired according to the family tennis documentation.
- Existing performance diagnostics and replay tests; documented Windows testing found GPU contention and substantial sustained-play degradation on one integrated-GPU laptop. The documented 10-minute test fell from 29.6 to 11.3 pose results/s and from 36 to 11.5 render FPS. The cause was unresolved. The Cast test with Edge acting as a receiver measured about 90 ms recognition-to-animation; this is not a physical-TV motion-to-photon measurement.

These are repository-documented observations, not fresh validation by this specification. Some older documentation may lag code changes. Before implementation, inspect the current code and reconcile discrepancies.

References: [README](../README.md), [Windows desktop](WINDOWS-DESKTOP.md), [architecture](ARCHITECTURE.md), [casting](CAST.md), [audio](AUDIO.md), [family tennis](FAMILY-TENNIS.md), [asset provenance](ASSETS.md).

## 3. User experience

### 3.1 Library and navigation

On launch, show one responsive library containing all installed games. Each game has artwork, title, a short description and supported player count. Selecting a game shows its setup and instructions. Keep the existing visual quality and make navigation suitable for mouse, keyboard and touch where applicable. Scale layouts across laptop resolutions, not simply a copy of the mobile UI. Do not group games into Motion Games, Party Games or other sections at this stage.

Keep connection status visible without allowing device configuration to dominate the home screen. Provide a shared settings/device-management area, a clear back-to-library action, and pause/resume/restart/exit behavior. Remember non-sensitive preferences locally. Pair devices once per host session and reuse their connections when changing games where practical.

### 3.2 Session setup

1. Choose a game from the library.
2. Choose opponent mode, player count and game-specific options.
3. Select each human player's input arrangement. On each paired phone, let that user independently choose from the active game's available controller pages, if any; do not force all players to use the same page.
4. Choose where to play (PC, TV, or independent displays for supported games).
5. Connect any required phones/TV and assign roles.
6. Calibrate relevant input devices; show a short interactive tutorial or practice check.
7. Verify all required devices, assets and audio are ready, then start.

For laptop-only single player, skip network setup and pairing entirely. Do not ask users to connect hardware that the chosen configuration does not need. For previously connected devices, allow quick setup. Show actionable guidance for failures (permission denied, weak signal, no sensor, unsupported browser, player out of frame).

### 3.3 Required configurations

| Configuration | Player 1 | Player 2 | Gameplay display |
| --- | --- | --- | --- |
| Solo hands-free | Laptop webcam | CPU | PC or optional TV |
| Solo phone | One phone, any compatible controller page offered by the game | CPU | PC or optional TV |
| Human vs human tennis | Phone 1, independently selected controller page | Phone 2, independently selected controller page | PC for P1, TV for P2 |
| Human vs human combat | Phone 1 or existing supported input | Phone 2 or existing supported input | Shared PC or TV view |
| Existing combat duel | Existing supported camera/keyboard configuration | Human | Existing supported display |
| Party game (future) | One or more phones with game-specific UI | Players/teams | Shared PC or TV view |

The first three configurations are key product requirements. Existing solo and combat modes must not regress. Hybrid webcam + phone and two-person camera extensions can be evaluated game by game; they are not required to make two-phone tennis work. Touch, pose and inertial phone controllers are distinct first-class controller choices wherever a game offers them; keyboard and other local inputs may also be offered. Mixed phone controller types are a supported product requirement, subject to game and device capability, not a future hybrid-mode experiment. Never silently replace a disconnected human player with a CPU.

In single player there is one human perspective; a TV can be the gameplay display with the PC available for setup/control. A duplicate or spectator view is optional rather than mandatory. In two-human tennis, independent player perspectives are the intended experience, not a shared single camera or a split-screen substitute.

## 4. Platform and device architecture

### 4.1 Desired topology

The Windows Flutter application remains the console shell and local session host. It starts network services only when needed, serves bundled browser assets, coordinates device connections and manages an authoritative match. Retain the existing native WebView2 rendering approach if it remains suitable.

For two-player tennis with a TV, there are three external client instances:

- Phone A: controller for player 1, using the companion app or a compatible ordinary browser.
- Phone B: controller for player 2, independently choosing its compatible controller page and runtime.
- TV: player 2 game view and primary audio renderer.

The PC also renders player 1's view using the existing embedded renderer or an equivalent approach. The two phones enter a shared pairing/launcher experience but may load different game-specific controller pages. If both choose the same page, reuse its implementation with distinct authenticated player roles. Three external clients describe this tennis configuration, not the number of controller implementations or a platform-wide limit. Example conceptual routes are /controller and /display; exact paths and protocol choices are implementation decisions.

```mermaid
flowchart TD
    P1[Phone 1 companion app or browser] -->|Player 1 input| H[Windows console host]
    P2[Phone 2 companion app or browser] -->|Player 2 input| H
    C[Optional webcam tracking] --> H
    W[Future smartwatch adapter] --> H
    H -->|Authoritative state| PC[PC player view]
    H -->|Authoritative state and audio events| TV[TV player view]
```

### 4.2 Single authoritative simulation

Each match has exactly one authority for rules, physics, collision/contact decisions, score, CPU behavior, match lifecycle and accepted gameplay actions. The authority runs on the Windows host for the new console multi-display modes. It may reside in an existing host-side browser simulation rather than be rewritten into Dart. Select the least disruptive architecture after inspecting the game engines.

Both display renderers observe the same match. They may interpolate or predict visual motion but cannot independently decide hits, scoring or winners. Never run two independently authoritative copies of the same game. A TV reconnection must restore a snapshot of the ongoing match rather than launch a divergent simulation.

Existing single-renderer games need not be migrated all at once. Introduce a host-authoritative mode incrementally, using tennis as the first multi-view game; keep legacy paths working until their replacements are validated.

### 4.3 Shared platform capabilities

The console should provide reusable game registration, session lifecycle, player/team assignment, device discovery/pairing, input routing, display role assignment, asset delivery, audio routing, diagnostics and persistence of settings.

A game supplies its metadata, supported control and display modes, game-specific setup, a catalogue of zero or more phone controller pages, simulation and render views, tutorial and assets. Games should not need their own network server or independent device-pairing implementation. Shared platform services should not contain tennis/combat rules. Avoid speculative plugin frameworks or an exhaustive game-engine rewrite; introduce abstractions at demonstrated integration boundaries.

### 4.4 Device and player model

Separate player identity, physical device, connection, capability and role. A player may use zero external controllers (webcam/keyboard), one controller or several complementary sensors. A shared camera may track multiple players where validated. A TV is a display/audio endpoint, not necessarily a player-owned controller. A future party game may use teams, private clue screens and referee devices.

Controller page selection is per device connection and per active game, separate from player identity and role. Device records should support negotiated capabilities (motion sensors, camera, touch, display, audio, haptics), connection readiness, ownership/assignment, calibration and connection health. Reconnecting restores the correct role through a scoped session credential. Phone screens should indicate player identity and connection/calibration status.

## 5. Game-specific phone controller pages

### 5.1 Controller catalogue and independent selection

A game may provide **zero, one or many** phone controller pages. A controller page is a game-specific web interface for a particular input method, gameplay role or interaction model. The console provides common pairing, role assignment, lifecycle and transport; it does not impose a universal controller UI, a fixed set of controller modes, or a single controller implementation per game.

- Zero pages: the game may run entirely on the PC (e.g. webcam, keyboard or mouse); no phone setup is required or shown for a mode that does not use phones.
- One page: a paired phone can enter the game's compatible page directly, with readiness checks as required.
- Multiple pages: each phone user can independently choose among the pages the game offers for their role and device. Different phones may select the same or different pages in the same match. A choice on one phone must never change the other phone's selection.
- Offer a clear return-to-controller-selection action. Switching is permitted before play and at a safe paused/setup boundary when supported; release old input state, stop old sensor/camera acquisition, discard stale actions, initialise and calibrate the new page, and retain player identity, pairing and match state. Do not silently switch control types.
- When changing games, reuse the connection and role where applicable, show the new game's controller choices (or no controller required), and do not retain incompatible input handlers. Remember preferences per game/device where practical; always allow the user to override them.
- Games declare their pages' identity, label, purpose, required capabilities and compatible roles/modes. The launcher explains unavailable permissions or capabilities and offers another compatible page when available. Only request the sensors or permissions a selected page needs.

#### Example: Smash Tennis

| Controller page | Input source | Typical experience |
| --- | --- | --- |
| Touch | On-screen buttons, swipes or other touch controls | Play without a camera or motion sensors; explicit swing/movement input as appropriate to the game style |
| Pose | Phone camera and pose estimation | Place the phone on a stand and play hands-free; interpret body/arm motion locally |
| Inertial motion | Phone gyroscope and accelerometer | Hold the phone like a racket and recognise physical swing, direction and power locally |

These are distinct intended tennis controller choices, not three mandatory pages for every game. Player 1 may choose touch while player 2 chooses inertial motion, or player 1 may choose pose while player 2 chooses touch. Either may choose the same method as the other. All three should be independently selectable in tennis as they become implemented and validated. No player should need to run all three pages or use all sensors simultaneously. The local laptop webcam remains a separate, phone-free option. Party games may instead provide clue, answer, referee or other role-specific pages.

Each controller translates its own input into the game's common action/state contract (e.g. swing, movement intent and power), with an explicit source type, timing and calibration where relevant. The match authority enforces the same gameplay rules regardless of input source. Validate the fairness and responsiveness of mixed-controller matches; disclose any mode-specific limitations rather than assuming equal latency or identical physical actions.

### 5.2 Motion and pose implementation considerations

Motion-oriented pages should be usable as full-screen or low-distraction interfaces. Provide QR-based pairing, appropriate permission and readiness checks, handedness/calibration where relevant, and clear start/pause/reconnect states. Do not require players to stare at or repeatedly touch a moving phone during gameplay. Pose pages should use the phone camera and local inference where feasible, with framing and tracking-loss guidance. Touch-only pages must not require camera or inertial sensor permission.

For inertial pages, acquire accelerometer and gyroscope/orientation data, normalise units and coordinate frames, use monotonic timestamps, filter noise with minimal lag, recognise game-relevant gestures locally, and send compact player input events to the host promptly. Stream continuous values only when a game needs them. Debug mode may expose raw traces locally for calibration and diagnostics.

Support both discrete actions (swing, attack, release) and continuous state (guard, movement intent, orientation). Gesture onset, update, commit and end are possible stages; recognise intention early when safe, use later samples to refine direction and power, and ensure one committed action per physical gesture. Avoid speculative actions that can score before confirmation. Use hysteresis and game-appropriate rearming, not a blanket long cooldown that suppresses valid combos. A held block must not repeatedly fire or remain stuck after connection loss.

Keep inertial and pose pages independent; do not require camera pose inference for inertial or touch pages. Retain existing webcam recognition for hands-free modes. Motion power is a calibrated gameplay estimate, not a physical force measurement.

### 5.3 Ordinary browser compatibility

Mobile motion and camera APIs, pose inference performance, permission prompts, sampling rates, background throttling and haptic support vary by OS/browser. Test real target phones early. Browser sensor access generally needs a trusted secure context; a LAN HTTP page or untrusted self-signed HTTPS certificate must not be assumed to work. The Windows virtual WebView origin does not solve external phone TLS.

Retain ordinary browser access for touch and other compatible pages. Where browser-based hardware access is supported, it may remain an alternative, but secure-context restrictions must not block the motion-first product experience. The universal companion app described below is the preferred route for native hardware capabilities. Do not ask users to bypass certificate warnings or casually install broad-trust roots. Keep offline requirements explicit; do not make unvalidated 100–200 Hz browser sampling a requirement for all devices.

Phone screen sleep, orientation changes, interruptions and browser visibility must be handled. Request supported wake lock while active; explain OS limitations and recover safely when foregrounded. Do not continue using stale movement when a controller loses focus or connection.

### 5.4 Universal hybrid Flutter companion app (approved product direction)

Build one reusable smartphone companion application, initially targeting Android, with iOS feasibility and distribution to be evaluated. It is a specialised, restricted gaming browser: a Flutter shell embeds a WebView that loads the active game's HTML, CSS and JavaScript controller pages from the paired Windows console. It is not a separate native app per game and is not a general-purpose browser.

The native shell owns pairing, capability negotiation, permissions, native hardware access, screen wake management, connection recovery and device preferences. Games own their controller interfaces, game-specific gesture interpretation and input semantics. The Windows host continues to own session coordination and authoritative match rules. Adding a game or a new controller page should not require a mobile app release unless it needs a new native capability, bridge contract or platform permission.

```mermaid
flowchart TD
    H[Windows console: controller pages and match authority] <-->|Authenticated local connection| F[Flutter companion shell]
    F --> V[Restricted WebView: game-specific controller UI]
    V <-->|Versioned capability bridge| N[Native device services]
    N --> S[Accelerometer, gyroscope and orientation]
    N --> K[Haptics, wake lock and optional local audio]
    N --> C[Future camera, pose, Bluetooth and wearables]
    H --> T[PC / TV gameplay display and primary audio]
```

#### Capability bridge and input model

Provide a documented, versioned JavaScript-to-native bridge and controller SDK so game pages can discover and request supported capabilities without knowing the underlying Android or iOS APIs. A game may use the browser's normal touch/UI functionality alongside bridge-provided hardware capabilities. Begin with accelerometer, gyroscope, orientation where available, and lifecycle/readiness events; add haptics and wake management as appropriate. Camera/pose processing, Bluetooth and smartwatches are extensions, not initial release blockers. Optional personal controller sounds must not duplicate primary room audio.

Support three levels of motion access where demonstrated useful:

| Level | Purpose |
| --- | --- |
| Raw sensor samples | Game-specific algorithms, calibration and diagnostics |
| Processed samples | Normalised axes, units, timestamps, orientation and gravity-compensated motion |
| Recognised gestures | Reusable native recognisers where profiling or multiple games justify them |

Prefer local gesture processing and compact gameplay input commands. JavaScript-based game-specific recognisers are valid; native processing may be preferable for high-rate streams or expensive pose inference. Select the boundary through profiling rather than forcing every sample across the WebView or network. Use batching or coalescing for replaceable updates, bounded queues and unique committed action IDs. Bridge calls must expose actual capabilities, delivered sampling cadence, errors and permission state; requested sampling rates are not guarantees.

#### Local onboarding and security

A player opens the companion app, scans a console/session QR code, confirms pairing and chooses their player role and compatible controller page. The app reuses pairing across game changes when safe, opens the selected page full-screen and requests only the capabilities it needs. Players may independently choose different controller pages or use ordinary browsers for compatible pages. A phone is never required for a laptop-only mode.

Native sensor acquisition does not depend on the web page being an HTTPS secure context. The shell can expose authorised native data to the controller via the bridge even when browser sensor APIs are unavailable. Local HTTP loading or native transport requires explicit platform configuration and a security design; it is not a blanket exception to WebView security. Ordinary local play should not require an internet connection or manual installation of a root certificate.

Treat controller pages and LAN traffic as untrusted until authenticated and integrity-verified. Pairing must establish trust in the intended host, protect session credentials and prevent another LAN device from substituting controller code or impersonating a player. Evaluate pinned local TLS, authenticated content delivery or an equivalent integrity-protected design; a QR code or origin allowlist alone is not sufficient against active LAN tampering. Do not expose the native bridge to arbitrary navigations, third-party frames or unauthorised pages. Enforce allowed origins/routes, session-scoped capability grants, schema validation, rate limits, explicit permissions and revocation. Disable native capabilities on page switch, navigation, backgrounding, disconnection and session expiry; require fresh readiness before resuming. Do not globally disable certificate validation or enable unrestricted cleartext traffic. The initial security/transport implementation remains an engineering feasibility decision.

#### Initial validation: bowling

Use bowling as the first inertial-motion reference controller because its deliberate, turn-based swing and release allow focused evaluation before extending to latency-sensitive tennis or combat. The game-specific page should support aiming, a safe hold/swing/release interaction, calibrated power and wrist-derived spin, and an appropriate touch/desktop fallback. The player must retain a secure grip on the phone. The game receives one authoritative throw command per valid gesture; actual ball movement and scoring remain with the match authority.

Validate physical Android phones, including a Pixel 7 Pro where available, and compare native sensor cadence, bridge throughput, recognition repeatability, false triggers, input-to-display latency and sustained stability. Test left/right handedness, gentle swings, mixed controller types, sensor permission denial, offline LAN play, page switching and reconnect. Use the existing performance objectives as aspirational targets and record measured results. Do not claim native motion readiness until demonstrated on real hardware.

## 6. Displays and tennis

### 6.1 Casting

Prefer remote rendering: launch the locally hosted display page using the existing DashCast integration or a TV browser, not video mirroring. The TV receives state, events and bundled assets, and renders its own camera locally. No HDMI is required for this configuration. Wired/HDMI modes remain useful alternatives and latency baselines.

Preload game resources before readiness; avoid asset fetches at gameplay-critical moments. Provide TV-compatible graphics quality profiles, adaptive render resolution and simpler effects. Aim for smooth frame pacing even if that requires 720p or lower detail. Report unsupported WebGL or browser features and use a supported fallback. Keep the TV awake using supported mechanisms; TV firmware sleep timers and third-party receiver behavior cannot be guaranteed by a certificate or wake-lock API. Test on physical TVs.

### 6.2 Two-player Smash Tennis

- Both human players control their own character through independent phones for the target configuration. Each independently selects a compatible tennis controller page (touch, pose or inertial motion); mixed choices and matching choices are supported. PC and TV show opposite behind-player views of the same court.
- Both players see themselves near the camera and the opponent across the net; screen-relative left/right and shot intent must transform correctly into shared world coordinates.
- Ball trajectory, contact, score, service, point resets and match result are authoritative and consistent. View-specific overlays, cue timing and camera placement may differ.
- Preserve Family-assisted play and Advanced manual movement. Extend assisted movement/timing to each player independently rather than applying CPU logic to a human. CPU is absent in human-vs-human mode.
- Render swing acknowledgement promptly, preserve believable contact timing and provide clear feedback for early/late/missed hits. Do not require a child to master calibration or manual positioning before enjoying Family mode.
- Measure both players' end-to-end latency and the view-to-view difference. Use bounded, validated timestamp-based timing compensation and per-display calibration if needed. No arbitrary timing advantage for PC or TV, no double contact and no scoring from a prediction.
- On loss of a required controller or TV, pause the match and offer reconnect or explicit supported display/mode change. Do not silently switch to CPU or leave a player unable to see the court.

### 6.3 Other games

Combat titles can share a side-on view on a single PC or TV. Retain the existing attack, guard, movement and CPU mechanics while improving responsiveness. Respect game rules such as blocking attacks while guarding where applicable; maintain valid animation transitions and collision timing. Preserve existing duel modes during migration. Support separate viewpoints only if a future game meaningfully benefits from them.

## 7. Audio

There is exactly one active primary audio renderer for a session.

| Display configuration | Audio owner |
| --- | --- |
| PC only | PC |
| TV active, including dual-view tennis | TV |
| TV unavailable or audio cannot initialise | PC fallback |

The match authority emits sound-relevant events (racket contact, bounce, hit, block, point, round, match end). The chosen audio renderer plays bundled, preloaded sound effects, music, ambience and announcer clips locally; no continuous audio streaming or duplicate speaker playback. Reuse existing Web Audio and asset handling where feasible. Play impact audio in alignment with the receiving view's displayed contact, not merely on receipt of a motion gesture. Phones are silent by default; optional haptic feedback and deliberately controller-local cues are distinct from room audio and must not duplicate the primary audio renderer.

Provide master/music/effects volume and mute. Handle browser autoplay denial with an explicit TV-side enable sound action, status reporting and PC fallback. Use a readiness/ownership handoff so that PC and TV never play the same music or event simultaneously. When the TV is lost, resume PC audio; when it reconnects and confirms readiness, transfer ownership cleanly. Avoid replaying old impacts or restarting music repeatedly during reconnects. Audio/visual skew on PC during TV-first audio should be measured rather than assumed negligible.

## 8. Networking, latency and stability

### 8.1 Networking requirements

All real-time traffic stays on the private LAN. A normal home Wi-Fi 5 dual-band router should have sufficient bandwidth for compact input/state messages; satellite/WAN latency is not the relevant metric for local gameplay. Strong 5 GHz signal is preferred when available, but measure actual jitter and device capabilities. Do not require router replacement or high internet throughput.

Start by extending the existing WebSocket transport if adequate. Separate reliable lifecycle/score/committed-action messages from replaceable high-frequency state. Track sequence IDs, timestamps, role and session identity; deduplicate discrete events and discard stale snapshots. Bound queues and coalesce continuous inputs rather than replaying delayed movement. Handle reconnect with a fresh snapshot and clear obsolete pending gestures. Consider alternative transport only when profiling establishes a need.

Clock alignment must use monotonic clocks and estimated offsets/uncertainty; do not directly subtract wall-clock timestamps across devices. RTT/2 is an estimate, not a measured one-way delay. Limit compensation to plausible measured bounds and avoid trusting arbitrary client timestamps for match outcomes.

### 8.2 Initial performance objectives

These are proposed engineering objectives for a capable reference setup, not achieved metrics or universal hardware guarantees.

| Metric | Initial target |
| --- | --- |
| LAN RTT, each external client | Median <10 ms; investigate sustained P95 >20 ms |
| Host simulation | Stable 60 Hz or an equivalent validated fixed-step design |
| State updates | Start at 30–60 Hz; tune payload and pacing |
| Rendering | 60 FPS preferred; stable 30 FPS fallback if responsiveness remains acceptable |
| Phone motion sampling | Aim for 100 Hz or higher if supported; measure actual delivered cadence |
| Motion-to-first-visible-response | Median <50 ms, P95 <80 ms aspirational; establish measured per-mode baselines before release commitments |
| Dual-display fairness | Measure inter-view skew, avoid persistent advantage; set supported-hardware limits from testing |
| Sustained play | At least 60 minutes with no progressive performance collapse, unbounded queues or unrecovered stalls |

Prioritise gesture onset, frame pacing and responsiveness over visual fidelity. An immediate visual acknowledgement and authoritative contact are separate milestones. Track both rather than claiming a low gesture-to-animation number is the total input-to-display latency. Retain realistic input timing and CPU difficulty tuning from Family tennis.

### 8.3 Performance laboratory

Expose optional developer diagnostics, not distracting normal-game overlays. Measure delivered sensor frequency and sample age, capture/inference time for camera, gesture detection latency/accuracy, controller RTT/jitter, host processing and queue age, simulation ticks, PC/TV frame times and dropped updates, animation response and contact events, memory/GPU trends where accessible, disconnects and audio readiness. Record percentiles and time series rather than averages alone. Use unique correlation IDs across stages.

Run 5/15/30/60-minute tests, both controllers active, single and dual displays, on mains and battery where applicable. Investigate the documented sustained Windows regression and GPU contention; isolate camera-only, renderer-only and combined workloads. Profile actual TV performance, not just a desktop browser emulation. Film physical controller movement and both screens using a high-frame-rate camera to measure motion-to-photon and relative display lag; internal telemetry is insufficient for the display stage.

## 9. Future smartwatches and sensor fusion

Wearable support is a planned extension, not a release blocker. A smartwatch worn on the wrist can provide accelerometer, gyroscope and orientation information for rapid movements while leaving the hands free. It can improve recognition of swing speed, wrist rotation and attack timing. It does not provide reliable absolute hand position or finger tracking by itself, and one watch observes only one wrist.

Support multiple sources assigned to one player from the start of the input model. A watch may be a standalone controller for compatible games, or complement webcam body tracking. Webcam data provides posture, body position and limb context; inertial data supplies high-frequency wrist motion. Fusion must align timestamps and coordinate frames, support handedness/calibration, handle confidence and missing samples, and prevent both sensors from generating duplicate actions for the same movement. Avoid simply integrating acceleration into an unbounded position estimate.

A future prototype should evaluate Wear OS (native companion app likely), direct LAN or phone-relayed/Bluetooth transport, effective sensor rates, battery, pairing/reconnect and end-to-end timing. watchOS and other wearable platforms are optional later work and require their own feasibility checks. A generic smartwatch cannot be assumed to expose motion sensors. Do not implement vendor-specific integrations until target hardware is selected.

The same input extension model should leave room for gamepads, additional cameras and other sensors without changing every game's simulation.

## 10. Future Game Night integration

Gradually bring the existing Game Night games from [k1muza/game-night](https://github.com/k1muza/game-night) into the same console and flat library. Preserve the standalone mobile experience, existing gameplay rules, content quality and assets. Review licensing and import boundaries before copying content.

| Game | Private phone interface | Public display |
| --- | --- | --- |
| 30 Seconds | Five terms, team/hinter actions, optional referee | Timer, score, quest progress |
| Charades | Acting prompts and relevant controls | Timer, team progress |
| Trivia | Answer entry/selection when appropriate | Questions, scores and results |
| Taboo | Target and forbidden clues, referee controls | Timer, scores and penalties |

Reuse existing illustrated Quest progress maps for team-based play where appropriate. Support more than two controllers/teams for these games; do not hard-code two players into shared session infrastructure. Private clues, correct answers and referee-only information must not be broadcast to every client or public TV state. Per-role projections and access control are required. Keep games in one library without category grouping; decide whether grouping becomes useful only as the catalogue grows.

Game Night is a later migration, not justification to destabilise motion gameplay today. Import games individually and reuse pairing, display, audio, session and content infrastructure.

## 11. Security, privacy, accessibility and safety

- Bind local services only as necessary; request private-network firewall access when needed. No internet-facing listener, port forwarding, or mandatory cloud authentication.
- Use explicit session pairing (QR/code and scoped credentials), authenticated role assignment, strict origin checks as applicable, input validation, rate/size limits and credential expiry/revocation. Same-origin is not player authentication. A display cannot submit player commands merely because it is on the LAN.
- Keep camera frames and raw motion data local, do not record or upload by default, and request relevant permissions only. Diagnostic recordings are opt-in, minimal and deletable; avoid children's identifying data. Do not persist sensitive tokens in logs.
- Give players clear camera framing, calibration, handedness, sensitivity, volume and pause controls. Keep family-friendly instructions simple and UI legible at television viewing distance. Provide alternatives to motion controls when suitable.
- Provide safe play-space reminders, phone grip/wrist strap guidance and breaks; no requirement to swing harder than comfortable or contact another player. Avoid rapid flashing or excessive sound levels.
- Do not release or publicly distribute bundled assets until third-party redistribution rights and attributions are verified. Existing asset documentation identifies unresolved Smash Tennis and other licensing checks. Review repository visibility/access separately; this document does not change it.
- Keep working product branding provisional pending availability/trademark review. No package ID, installer identity, repository rename or destructive asset change is implied by this specification.

## 12. Delivery roadmap and acceptance criteria

### P0 — Baseline, discovery and feasibility

Review current Windows and Android paths, preserve existing tests, reproduce the sustained-play regression, and measure current controller/display/audio pipelines. Prototype the universal Flutter companion shell, QR pairing, restricted WebView and native motion bridge; validate secure local onboarding, physical phone sensor delivery, browser compatibility for touch, and real TV remote rendering/audio. Use bowling as the initial native motion reference without delaying preservation of working games. Decide how to retain a single host-side authority without a premature engine rewrite. Document measured baselines and any hardware restrictions.

Exit: existing modes exercised; native companion sensor/bridge and TV feasibility demonstrated or limitations explicitly documented; compatible browser touch access retained; performance bottlenecks identified with evidence.

### P1 — Windows console foundation and solo configurations

Evolve the current Flutter shell and flat game library under provisional branding. Extend local session/device pairing, role and input routing. Implement the game-specific controller catalogue/launcher with independent per-phone selection and one initial working browser-compatible controller page and companion app support for dynamically loaded pages; retain webcam solo. Deliver the bowling native-motion reference and verify safe switching and teardown. Make additional tennis controller pages incremental deliverables without redesigning the launcher. Support PC-only play, optional TV and TV-first audio, connection status and recovery.

Exit: a player can start a CPU match using only laptop/webcam or laptop plus phone; neither mode requires TV; optional TV works and audio has one owner; existing Android and Windows modes pass regression tests.

### P2 — Two-human tennis with dual views

Implement two independently selectable controller client instances (companion app or compatible browser), host-authoritative tennis, PC player 1 and remote TV player 2 views. Deliver and validate touch, phone-camera pose and inertial tennis pages incrementally; support mixed controller types in the same match. Keep Family and Advanced semantics, role-relative controls and correct score/contact behavior. Add diagnostics, fair timing and reconnection.

Exit: two real players play the same match from opposite perspectives; no CPU, divergent scores or duplicate collisions; both controllers work concurrently with independently chosen pages, including mixed and matching types; TV plays audio exclusively with fallback; measure end-to-end latency and verify sustained stability on physical hardware.

### P3 — Motion catalogue and platform hardening

Bring existing combat games into the shared input/session/display model as appropriate, preserve existing camera/keyboard options, improve motion responsiveness, animation and audio quality. Improve setup, calibration, automatic recovery, accessibility and offline installation. Validate multiple resolutions and devices, and run extended family playtests.

Exit: each supported mode is documented, game selection/switching preserves connections, failures recover safely, regressions are covered, and the reference hardware meets agreed performance and usability gates.

### P4 — Game Night expansion

Integrate games individually from the existing project. Add team and private-information roles, phone UI switching and quest progression views. Retain a single library and avoid forcing motion-specific controls onto party games.

Exit: each imported game preserves rules and content; private information stays private; players can switch game types without unnecessary re-pairing.

### P5 — Wearables and future hardware

Prototype selected smartwatch hardware and standalone wrist tracking, then test webcam + watch fusion. Add other hardware or game types only against demonstrated needs. Consider distribution and broader platform support after stability, rights verification and onboarding tests.

Exit: measurable improvement in gesture recognition or player experience over existing input modes, without unacceptable latency, false positives or battery cost.

## 13. Test and release approach

Use existing Flutter, Node and browser smoke tests, recorded motion fixtures and deterministic simulations where applicable. Add protocol tests for concurrent clients, role isolation, duplicate/stale events, snapshot recovery, display divergence, authority invariants, orientation transforms, audio ownership and reconnect. Test zero/one/many controller page catalogues, independent selection on each phone, mixed and matching controller types, game switching, safe page switching with clean sensor teardown, permission denial, backgrounding, rotation, screen sleep, Wi-Fi interruptions, browser incompatibility, TV casting failure, pause/restart and switching games. Test the companion app's native capability bridge, version negotiation, untrusted navigation/frame rejection, session revocation, content integrity, permission isolation, sensor cadence and queue bounds. Verify offline play with WAN unavailable and local network functioning; document any receiver launch dependency.

Physical acceptance includes a solo webcam session, solo phone session, PC/TV dual-human tennis, game switches, audio transfer, and extended play by representative adults and children with suitable supervision. Evaluate comfort, learning time, false gestures, missed valid gestures, rally success, perceived responsiveness and fairness. A benchmark or headless browser test does not establish playability. Record tested hardware and software versions and explicitly label untested configurations.

Do not regress functioning features just to reach a theoretical architecture. Each delivery should include a measured or reproducible acceptance report and remaining limitations.

## 14. Open decisions

- Final product name and distribution identity; My Family's Games is the working name.
- Secure, low-friction offline phone onboarding, including authenticated controller content delivery and transport, supported browser/OS matrix, bridge versioning and measured throughput. The universal hybrid companion app is the selected product direction; exact security and implementation mechanisms remain open.
- How to extract or host authoritative game state while preserving existing browser engines and their timing semantics.
- TV compatibility, stable graphics profiles and achievable latency targets on real hardware.
- Whether hybrid camera/phone multiplayer offers a fair and enjoyable experience.
- Watch hardware, companion app and transport for a later prototype.
- Commercial distribution, third-party asset rights and release strategy.

These are decisions to resolve through evidence and user experience. This product specification describes the desired direction and measurable behavior, not a mandate to implement every suggested subsystem or future feature at once.
