# Agent Note: Electron 44.11.5 pin and the focus patch

Status: implemented

English | [中文](2026-12-31-electron-focus-patch-windows.zh.md)

## Problem

In the desktop shell, CDP input, focus emulation, and `Page.bringToFront` on an embedded `<webview>` guest could give native window focus to the Desktop window or fail to focus the guest page, so a background browser guest stole input focus from the application. Electron exposes no public hook for this native focus path, and QiLin's pinned Electron 44.7.0 does not match the upstream focus-patch digests.

## Decision

QiLin pins `apps/desktop` to Electron `44.11.5` and adopts the upstream-derived `electron-focus-patch` packaging step. Runtime preparation extracts Electron and runs the patcher, which validates the pinned digest and original hook instructions, writes the committed stub bytes, and redirects each hook; Electron without a patch stays unchanged in the development flow, where `dev:desktop` and `start:desktop` stage a patched copy under `.desktop-build/development` (macOS patches its development bundle and ad hoc signs it). Windows x64 extends `.text` and inserts `.pdata` runtime-function records in address order while keeping section RVAs fixed; macOS and Linux use their upstream stub objects. The patch runs only at build time before signing; installed applications never modify their own files. Unsupported targets warn and keep Electron's default focus behavior. This round validates the Windows x64 target on a real Windows host; Linux AppImage read-only mounting, the Python Landlock launcher, and macOS focus-stub validation remain deferred per Q10.

## Alternatives considered

**Upgrade Electron without the focus patch.** The guest focus transfer is a native behavior that no Electron API disables, so the input-steal defect would remain.

**Patch at runtime from JavaScript or a preload.** The focus transfer happens inside the native WebContents path before renderer code runs; only binary instruction redirection reaches it.

**Stay on Electron 44.7.0.** The pin must match the digest and instruction offsets the patch verifies; upgrading to 44.11.5 is the supported target and is already the value the patch expects.

**Modify the installed application on first launch.** Self-modifying a signed application breaks signatures and writes into installation directories; build-time patching keeps the installed files immutable.

## Consequences

Each Electron upgrade requires new digests, offsets, and assembled stubs for every supported target; patch tests compare fixture objects with committed instructions and reassemble sources when clang is available. Windows x64 guest-focus behavior is verified on a real Windows host, while Linux and macOS targets keep the upstream-derived implementation without this round's validation. The packaging README owns the stub regeneration procedure and the supported target list.
