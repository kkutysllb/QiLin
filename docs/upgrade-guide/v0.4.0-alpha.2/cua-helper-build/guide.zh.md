---
kind: upgrade-guide
description: "QiLin Computer Use 提供方保留激活时源码构建与 sourceSigning、buildTimeoutMs；安装包加载自带已签名 helper。"
---

# QiLin 的 Computer Use helper 准备方式

[English](guide.md) | 中文

## 变更

QiLin 未采用上游的「仅预构建」helper 加载。在源码检出中，macOS 与 Windows 提供方激活时仍会编译原生 helper，并遵循 `sourceSigning`（macOS 默认 `ad-hoc`，或 identity 与 keychain）与 `buildTimeoutMs`；`@qilin-agent/cua/native-build` 仍导出 `buildNativeExecutable`。安装包加载自带的已签名 helper（`native/bin/<平台>/` 加构建回执）并忽略 `sourceSigning`；缺少回执的安装会报出预期目录并失败。显式的绝对路径 `helperPath` 覆盖两条路径，WSL 挂载的 Windows 提供方会把 helper 保留在其缓存目录。

QiLin 没有上游的 Windows helper 签名脚本链与 cua-helper 更新分发；Windows 源码构建走同样的激活时准备路径，QiLin 的 `@qilin-agent/app-cast` 是 Desktop 应用投屏，与 helper 分发无关。

## 迁移

1. 现有配置无需修改：保留 `sourceSigning` 与 `buildTimeoutMs`；两者仍作用于源码检出构建，安装包忽略签名字段。
2. macOS 源码开发需要真实证书时设置 `sourceSigning: { identity, keychain }`；临时签名则保持 `ad-hoc` 缺省，两者都不填。
3. 源码检出的构建发生在提供方激活时，没有需要单独运行的 helper 构建脚本；自行预构建时用 `helperPath` 指向可执行文件。
4. 开启 Computer Use 重启，并检查其权限页报告的平台权限状态。
