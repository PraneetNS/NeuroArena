# NeuroArena UX audit

Baseline: `main` at `6f1cb96`, production build, fresh Chromium profiles. Chrome DevTools Protocol set exact CSS viewports. The 390 × 844 run emulated touch and used real browser input. The baseline records the interface before the UX implementation.

[1366 × 768 contact sheet](ux-audit/before/contact-1366x768.jpg) · [1920 × 1080 contact sheet](ux-audit/before/contact-1920x1080.jpg) · [390 × 844 contact sheet](ux-audit/before/contact-390x844.jpg)

## Ten highest-priority findings

| Rank | Finding | Lowest relevant score | Evidence |
| ---: | --- | --- | --- |
| 1 | Players have to piece together tool discovery across the instrument dock, sweep controls, settings and a dense controls sheet. | Discoverability 1/5 | [Controls](ux-audit/before/1920x1080/help.jpg) |
| 2 | The Workbench graph and toolbar extend past the phone viewport. The opening view gives little indication of where to start. | Touch fit 1/5 | [Workbench](ux-audit/before/390x844/workbench-empty.jpg) |
| 3 | Training distributes progress, rig temperature and actions across several edges of the screen. Validation and the next decision compete with scenery. | Hierarchy 2/5 | [Camp](ux-audit/before/1366x768/06-camp.jpg) |
| 4 | The normal HUD asks the player to scan four corners before reaching a contextual instruction. | Density 2/5 | [Arrival](ux-audit/before/1366x768/arrival.jpg) |
| 5 | Game settings are attached to the guide. On a phone, opening them crowds out the world and the instruction the guide is giving. | Discoverability 2/5 | [Settings](ux-audit/before/390x844/settings.jpg) |
| 6 | The title gate uses a still image and gives setup information almost as much space as the primary action. | Motion 1/5 | [Title](ux-audit/before/1366x768/title.jpg) |
| 7 | First-load feedback consists of a small progress readout. It does little to teach the player what to do on arrival. | Feedback 2/5 | [Loading](ux-audit/before/1920x1080/loading.jpg) |
| 8 | Small inline controls and different panel layouts make navigation and close affordances harder to transfer from one tool to another. | Keyboard and gamepad 2/5 | [Loom](ux-audit/before/390x844/loom.jpg), [Codex](ux-audit/before/390x844/codex.jpg) |
| 9 | Forge, Refinery and Observatory expose their different startup conventions. Blank areas and short status strings provide weak feedback while an instrument prepares. | Feedback 2/5 | [Forge](ux-audit/before/390x844/forge-empty.jpg), [Observatory startup](ux-audit/before/390x844/observatory-starter.jpg) |
| 10 | Offline and location restrictions are only surfaced after invoking the shortcut. Similar speech bubbles carry transient warnings and guidance. | Discoverability 2/5 | [Rankings offline](ux-audit/before/390x844/rankings-offline.jpg), [Goggles locked](ux-audit/before/390x844/goggles-locked.jpg) |

## Baseline scores

These are reviewer ratings. 1 means the design obstructs the task, 3 means it is usable with friction, and 5 means it is clear and dependable. Hierarchy, consistency, feedback, motion quality, readability, discovery, density, touch fit and keyboard/gamepad access use the same scale. Motion and keyboard scores include observed interactions and source inspection. Gamepad scores are provisional because the harness had no physical controller.

| Screen or state | Hierarchy | Consistency | Feedback | Motion | Readability | Discovery | Density | Touch | Keys/pad |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Title, save and hardware details | 3 | 3 | 3 | 1 | 4 | 3 | 2 | 3 | 3 |
| Loading | 3 | 3 | 2 | 2 | 3 | 2 | 5 | 4 | 4 |
| World idle, arrival and panel closed | 2 | 3 | 3 | 3 | 3 | 2 | 2 | 2 | 2 |
| Harvest, sweep and contextual prompts | 3 | 3 | 4 | 3 | 3 | 2 | 2 | 2 | 2 |
| Vault, empty and populated | 3 | 3 | 3 | 3 | 3 | 3 | 2 | 2 | 3 |
| Workbench, graph and inspector | 3 | 2 | 3 | 3 | 2 | 2 | 2 | 1 | 2 |
| Camp, active training | 2 | 2 | 3 | 3 | 2 | 2 | 2 | 2 | 2 |
| Camp, completion and name entry | 4 | 3 | 4 | 4 | 4 | 4 | 3 | 3 | 3 |
| Oracle, default instrument | 3 | 3 | 3 | 3 | 3 | 2 | 2 | 3 | 3 |
| Loom | 3 | 3 | 3 | 3 | 2 | 2 | 2 | 2 | 2 |
| Observatory startup | 2 | 2 | 2 | 2 | 2 | 2 | 3 | 2 | 2 |
| Codex | 4 | 3 | 3 | 3 | 4 | 2 | 3 | 3 | 3 |
| Forge and Refinery, empty | 3 | 3 | 2 | 3 | 3 | 2 | 3 | 3 | 3 |
| Lab, choose pages and test junk | 4 | 4 | 4 | 3 | 4 | 3 | 3 | 3 | 3 |
| Lab, cut tokens | 4 | 4 | 3 | 3 | 4 | 3 | 3 | 3 | 3 |
| Lab, guess the next word | 4 | 4 | 4 | 4 | 4 | 3 | 4 | 4 | 3 |
| Lab, learn from mistakes | 3 | 4 | 4 | 3 | 3 | 3 | 3 | 3 | 3 |
| Lab, loss landscape | 4 | 4 | 2 | 3 | 3 | 3 | 3 | 2 | 2 |
| Lab, vectors and attention | 3 | 4 | 4 | 3 | 3 | 3 | 2 | 3 | 3 |
| Lab, sampling and goals | 4 | 4 | 3 | 3 | 4 | 3 | 3 | 3 | 3 |
| Lab, battle without models | 3 | 4 | 2 | 3 | 3 | 3 | 3 | 3 | 3 |
| Bit, model download prompt | 3 | 3 | 3 | 3 | 3 | 2 | 4 | 3 | 3 |
| Rankings unavailable and goggles locked | 3 | 2 | 3 | 3 | 3 | 2 | 3 | 2 | 2 |
| Expanded map | 3 | 2 | 3 | 2 | 2 | 2 | 3 | 2 | 2 |
| Settings and controls | 2 | 2 | 3 | 2 | 2 | 2 | 2 | 2 | 2 |
| Challenge link, invitation and result | 4 | 3 | 4 | 3 | 4 | 3 | 3 | 4 | 4 |
| Friend battle and verdict | 4 | 3 | 4 | 4 | 4 | 3 | 3 | 3 | 4 |
| Data Mines, stamina and crystal targeting | 3 | 3 | 4 | 3 | 3 | 2 | 3 | 2 | 2 |
| Reactor practice and ghost arena | 3 | 3 | 4 | 3 | 3 | 2 | 3 | 2 | 2 |
| Refinery assay and upgraded Forge | 3 | 3 | 4 | 3 | 3 | 3 | 2 | 2 | 3 |

## Interaction and style measurements

| Measure | Baseline |
| --- | --- |
| Title to active training, direct sweep route | 25.1 s and five input actions in Chromium on the RTX laptop. Enter, hold W, F, B, Start training. CDP aligns the camera during the held walk, so this excludes player search and steering. |
| Title to active training, existing extended playthrough | 45.7 s on WebGPU. The route includes deliberate waits, screenshot capture and extra checks. The software-rendered attempt reached active training in 56.0 s, then timed out waiting for validation. |
| Extended route inputs before training | 17 logical interactions: Enter, four held walks, three held harvests, two Lens toggles, Sweep, Vault, Discard, two Help toggles, Workbench, Start training. CDP steers the camera during walks. |
| Distinct shortcuts on that route | Seven keys (W, E, Q, F, V, H, B). W, F and B are sufficient on the direct sweep route, with Enter and Start as pointer actions. |
| Top-level layout families in captured states | Eight: full workbench canvas, training scene overlay, title/loading, navigation + article, wide dual-column instruments, compact utility windows, guide popover, and in-world map/controls. |
| Visible button presentation signatures on the core playthrough | 113 distinct combinations of computed font family, size, weight, foreground, fill, border colour/style, radius and shadow. This includes data-driven token and graph treatments. |
| Loaded CSS declaration values at arrival | 24 font sizes, 19 border radii, 36 box shadows. Text color, background color, and border color contain 44, 45 and 46 unique values respectively. These are literal CSSOM declarations for loaded stylesheets and can include token references and media-rule values. |
| HUD subtree at idle | 189 element descendants, including hidden HUD elements. 179 in the base HUD and 10 in the shard HUD. |
| Idle style recalculation, 1366 × 768 | 246 recalculations, 93.3 ms summed browser-wide over a nominal 3 s window. This is a page-level CDP counter. |
| Idle style recalculation, 1920 × 1080 | 203 recalculations, 80.4 ms summed browser-wide over a nominal 3 s window. |
| Idle style recalculation, 390 × 844 | 191 recalculations, 77.0 ms summed browser-wide over a nominal 3 s window. |

## Baseline rendering

The existing uncapped performance harness rendered four world positions per tier. The 1× run used native RTX WebGPU. The 4× run disabled WebGPU as part of the existing `--lowend` configuration and used RTX WebGL2. Record both CPU and renderer mode when comparing results.

| Run | Tier | FPS range | Draw call range |
| --- | --- | ---: | ---: |
| 1× | Ultra-low | 76–93 | 42–88 |
| 1× | Low | 80–99 | 47–94 |
| 1× | Medium | 56–113 | 78–140 |
| 1× | High | 72–91 | 190–277 |
| 4× | Ultra-low | 20–30 | 42–85 |
| 4× | Low | 16–37 | 47–94 |

## Capture limits

The baseline includes the title, loading, arrival, first-minute HUD, closed panels, default or empty tools, 11 Lab selections, active training, challenges, mines, Reactor practice and local online flows. The core, duel, mine and online regression workflows passed. The harness checks damaged data and run errors through their normal handling paths. Some workflows have no dedicated loading or error surface. Offline Rankings and the locked Goggles are captured as restriction messages. The first-minute capture includes panel exploration. The three-size playthrough captures resize the browser while each state is active. The separate mobile pass also exercises the layout with touch emulation.
