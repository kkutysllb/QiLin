# Agent Note: Electron 44.11.5 钉版与焦点补丁

Status: implemented

[English](2026-12-31-electron-focus-patch-windows.md) | 中文

## Problem

在桌面外壳中，嵌入的 `<webview>` 访客上的 CDP 输入、焦点仿真与 `Page.bringToFront` 可能把原生窗口焦点交给 Desktop 窗口，或无法聚焦访客页面，导致后台浏览器访客抢走应用输入焦点。Electron 没有公开钩子可拦截这条原生焦点路径，而 QiLin 钉住的 Electron 44.7.0 与上游焦点补丁的摘要不匹配。

## Decision

QiLin 把 `apps/desktop` 钉到 Electron `44.11.5`，并采纳源自上游的 `electron-focus-patch` 打包步骤。运行时准备阶段解包 Electron 并运行补丁器：它校验钉住的摘要与原始钩子指令，写入已提交的桩字节并重定向每个钩子。未被补丁的 Electron 在开发流程中保持原样，`dev:desktop` 与 `start:desktop` 会在 `.desktop-build/development` 下暂存补丁后的副本（macOS 对其开发 bundle 打补丁并做 ad hoc 签名）。Windows x64 扩展 `.text` 并按地址顺序插入 `.pdata` 运行时函数记录，同时保持各节 RVA 不变；macOS 与 Linux 使用各自的上游桩对象。补丁只在签名前的构建期运行；已安装应用从不修改自身文件。不受支持的目标会发出警告并保留 Electron 默认的焦点行为。本轮在真实 Windows 主机上验证 Windows x64 目标；按 Q10，Linux AppImage 只读挂载、Python Landlock 启动器与 macOS 焦点桩验证保持延期。

## Alternatives considered

**升级 Electron 但不打焦点补丁。** 访客焦点转移是 Electron API 无法关闭的原生行为，输入被抢的缺陷会保留。

**在运行时从 JavaScript 或 preload 打补丁。** 焦点转移发生在渲染进程代码运行之前的原生 WebContents 路径中，只有二进制指令重定向能触及它。

**继续使用 Electron 44.7.0。** 钉住的版本必须匹配补丁校验的摘要与指令偏移；升级到 44.11.5 是受支持目标，也是补丁期望的值。

**首次启动时修改已安装的应用。** 自修改已签名应用会破坏签名并写入安装目录；构建期打补丁让已安装文件保持不可变。

## Consequences

每次升级 Electron 都需要为每个受支持目标生成新的摘要、偏移与汇编桩；补丁测试在 clang 可用时把 fixture 对象与已提交指令比较并重新汇编源码。Windows x64 的访客焦点行为在真实 Windows 主机上验证，Linux 与 macOS 目标保留源自上游的实现但未在本轮验证。打包 README 拥有桩的重新生成流程与受支持目标列表。
