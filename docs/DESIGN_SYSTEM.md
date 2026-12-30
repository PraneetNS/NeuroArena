# NeuroArena design system

The [Art Bible](ART_BIBLE.md) defines Neon Blueprint and Luminous Diorama. Give cyan to data and actions, purple to weights, emerald to low loss, amber to gradients and loss, violet to attention, red-magenta to leakage and divergence, and white-gold to checkpoints and verdicts. Fill colour, a shape and a readable label carry the same meaning in the world and instruments.

## Tokens

The shared entry point is [packages/ui/src/design/index.ts](../packages/ui/src/design/index.ts). Typed [semantic and motion tokens](../packages/ui/src/design/tokens.ts) complement the [CSS palette and layout variables](../packages/ui/src/styles/theme.css). The scale uses multiples of 4 px for spacing, a 2–8 px corner scale plus circles and pills, three elevations, named layers, and `--na-text-xs` through `--na-text-4xl`. Use `--na-border-standard` or `--na-border-strong` on controls.

Chakra Petch 600 and IBM Plex Sans 400 are local Latin WOFF2 subsets with `font-display: swap`. Instrument readings use the system monospace stack. The game preloads both WOFF2 files. A warm light theme is available through `data-theme="light"`. The high-contrast option gives HUD and panels opaque surfaces for brighter terrain. Pattern mode adds redundant marks to semantic cues.

## Components

Use Button and IconButton for actions, Panel or ModalFrame for surfaces, CloseButton for dismissal, and Tooltip for short explanations. Use Tabs for content views and Segments for peer choices. Pair ranges and toggles with visible labels. Use ProgressRing, StatCard, Badge, KeyHint, SemanticMark, EmptyState and Skeleton for status and feedback. Use notifications for a milestone or warning that belongs outside the active panel, with text that carries the same information as the cue.

| Pattern | Use |
| --- | --- |
| Setup | Keep the instrument name visible and present a static skeleton while the asset loads. |
| Empty | Explain what is missing and provide the action the player can take next. |
| Error | Describe the failed operation and give a retry or way back. |
| Keyboard | Let Tab follow the reading order. Trap focus in the top modal and return it to the initiating control when practical. |
| Touch | Give the main menu, buttons, tabs, and close controls hit areas of at least 44 px. Use safe-area variables around fixed HUD elements. |

## Motion

| Timing | Duration | Use |
| --- | ---: | --- |
| Instant | 90 ms | Reduced-motion fades and press response |
| Quick | 160 ms | Low-tier panel transitions and feedback |
| Base | 240 ms | Panel, focus and control transitions |
| Slow | 400 ms | A deliberate milestone |
| Cinematic | 700 ms | The title reveal |

`useMotion()` exposes reduced-motion and tier settings. `animateUI()` uses opacity, scale and, on medium and high only, translation. Each shared animation gets one track per element, and the helper caps concurrent tracks at 12. Staggered Hub entries cap at eight. Enhanced tiers can use a subtle static tint blur. Keep transitions on transform and opacity. Scope transient effects to the control being animated.

Loss telemetry and HUD readings sample at up to 10 Hz. The Camp displays separate train, average and validation lines, with a checkpoint indicator and warning feedback. UI sounds use four reusable Web Audio voices and an interface volume group. Milestone toasts carry the cues in text.

## Verification

Run `pnpm typecheck`, `pnpm test`, `pnpm build` and `pnpm test:e2e`. The audit flags capture three sizes and generate Chrome profiles for shared panel transitions. The [UX audit](UX_AUDIT.md) gives the scope and results.
