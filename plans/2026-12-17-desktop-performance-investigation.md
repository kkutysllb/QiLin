# Desktop performance and memory investigation (2026-12-17)

Scope: QiLin Desktop 3.1.13-rc.1 and DeepSeek Harness Desktop 0.3.0-rc.3 running on the same macOS host.
Trigger: both apps become sluggish after being open for a while; check for memory leaks or excessive idle CPU.

## Method

- `ps` process inventory (main, renderer, GPU, utility, Desktop Host) with RSS and cumulative CPU time.
- 60-second repeated samples of renderer/GPU CPU and RSS.
- macOS `sample` call stacks for the QiLin renderer/GPU and DSH renderer/GPU.
- Comparison of running profiles (`~/.qilin/profiles/desktop/package.json`, `~/.dsh/profiles/desktop/package.json`).
- Code audit of resource cleanup (`URL.createObjectURL`, intervals, global listeners) and upstream rc.2→rc.3 perf changes.

## Evidence

| App | Role | Observed |
|---|---|---|
| QiLin Desktop 3.1.13-rc.1 | renderer | 9h35m uptime; cumulative CPU 233 min (≈41% of one core averaged over the day); RSS 2.16 GB, +0.7 MB over 60 s; idle-window CPU ≈0%; both `sample` runs parked in `mach_msg` |
| QiLin Desktop | GPU | cumulative CPU 102 min; idle-window CPU ≈0% |
| QiLin Desktop | host | 36 min CPU; holds KToon clip mp4 file handles from the day's video work |
| DSH Desktop 0.3.0-rc.3 | renderer | 20 min uptime; 35–45% CPU while this investigation session was active; RSS 1.25 GB → 0.81 GB (GC reclaiming); 12.5% of samples in CppGC marking/sweeping + structured-clone serialization |
| DSH Desktop | GPU | 30–33% CPU continuously; 42% of samples in CFRunLoop native callbacks / Metal completion queue |
| DSH Desktop | host | 8–23% CPU; launched with `--frame-receiver-path .../frame-forwarding.node` |

QiLin's renderer sample contains no runaway `requestAnimationFrame`, timer, or re-render loop; when no session is active all QiLin processes drop to ~0% CPU. RSS is flat in the idle window. The 2.16 GB resident set is long-session media/canvas and Electron cache retention from a full day of KToon work, not a short-period leak.

DSH's profile mounts `@deepseek-ai/dsh-office-frame-forwarding-bundle`, which forces `frame-forwarding` on even when Computer Use is off. Its module description states Desktop provides the shared-texture receiver; its host process receives `--frame-receiver-path`. That path matches the elevated GPU baseline. The DSH renderer's CPU correlates with this conversation actively streaming tool output and is not an idle loop either.

Source audit found proper cleanup for object URLs in the document preview/image/PDF modules, abort listeners for MCP manager/connectors are `{ once: true }`, and the session-panel clock interval is cleared on unmount. No unbounded interval or listener leak was found in the installed QiLin 3.1.13-rc.1 code.

## Conclusions

1. QiLin 3.1.13-rc.1 shows **no idle CPU loop or short-period memory leak**. High cumulative CPU and ~2 GB RSS come from long active sessions with heavy media/canvas content; restarting the window releases the page heap. A long-session virtualized transcript/thumbnail release is the medium-term follow-up, not an rc.3 regression.
2. DSH 0.3.0-rc.3's GPU baseline is tied to `office-frame-forwarding-bundle` / native frame receiver. A/B: remove that bundle from the desktop profile when no Office preview is needed and re-sample GPU CPU; the renderer load tracks active session streaming.
3. Upstream rc.3 contains app-cast/cua-animations performance fixes (visible-overlay tile forwarding, idle-glow pause, cast-rate preview effects, stop on last frame, CSS/native pointer interpolation). The installed QiLin build predates those packages; the rc.3 alignment brings them in so enabling Computer Use does not add per-frame JS loops.

## Validation after rc.3 alignment

- Client bundles built with the CSS asset inliner so the CUA pointer SVG is embedded in the injected stylesheet.
- QiLin web profile boots with Computer Use enabled by default; idle sampling/re-test is recorded with the rc.3 alignment result.
- No product code change was made to the installed DSH application; profile A/B remains an operational recommendation.

## Additional observation (02:00 sampling)

- Two unrelated headless Chrome screen-recording jobs from `/Users/libing/kk_Projects/kk_AILab/videolab/tools/record.mjs` were running (PIDs 77418 and 79928, ~80% CPU each, 20–25 minutes old at sampling time) with their Node parents still active. These are independent of QiLin/DSH but materially compete for CPU; leave them alone unless the owner confirms they are finished.
- After the rc.3 alignment and the duplicate-remote-mount fixes, the built web profile starts cleanly, serves the login/workspace and Plugins pages in headless Chromium, shows Computer use and all seven connector cards, and logs no console/page errors. CUA is now enabled by default on macOS/Windows; the first source-mode boot compiles the cua-macos Swift helper (≈2 min on the loaded host) before serving, so the tenant startup deadline was raised to 300 s. Packaged Desktop should continue shipping the prebuilt helper (packaging verification added for shared-texture/app-cast/CUA), otherwise first launch pays that compile cost.
