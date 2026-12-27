---
kind: upgrade-guide
description: "QiLin Computer Use providers keep activation-time source builds with sourceSigning and buildTimeoutMs; installed packages load their bundled signed helper."
---

# Computer Use helper preparation in QiLin

English | [中文](guide.zh.md)

## Change

QiLin has not adopted the upstream prebuilt-only helper loading. In a source checkout, the macOS and Windows providers still compile the native helper when they activate, honoring `sourceSigning` (macOS `ad-hoc` default, or an identity and keychain) and `buildTimeoutMs`; `@qilin-agent/cua/native-build` still exports `buildNativeExecutable`. Installed packages load their bundled signed helper (`native/bin/<platform>/` with a build receipt) and ignore `sourceSigning`; an installation without the receipt fails with the expected directory. An explicit absolute `helperPath` overrides both paths, and a WSL-mounted Windows provider retains the helper in its cache directory.

QiLin carries no upstream Windows helper signing script chain or cua-helper update feed; Windows source builds follow the same prepare-at-activation path, and QiLin's `@qilin-agent/app-cast` is Desktop application casting, unrelated to helper distribution.

## Migration

1. Existing profiles need no change: keep `sourceSigning` and `buildTimeoutMs`; both still apply to source-checkout builds, and installed packages ignore the signing fields.
2. For macOS source development, set `sourceSigning: { identity, keychain }` for a real certificate or leave the `ad-hoc` default. For ad-hoc signing, leave both unset.
3. In a source checkout, the build happens at provider activation; there is no separate helper build script to run. Use `helperPath` to point at a prebuilt executable if you build it yourself.
4. Restart with Computer Use enabled and check that its permission page reports the platform's permission state.
