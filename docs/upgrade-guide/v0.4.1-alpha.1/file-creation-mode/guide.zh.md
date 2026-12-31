---
kind: upgrade-guide
description: "插件必须为整文件写入提供创建模式，远端写入需要协议 4 的 SSH helper 并重新计算 helperHash。"
---

# `writeText` 与 `writeBytes` 必须提供创建模式

[English](guide.md) | 中文

## 变更

`writeText` 与 `writeBytes` 的第三个参数从可选守卫变为必填的 `FsWriteOptions` 对象。插件独立于内容为新文件选择权限。省略该对象或传入裸守卫会以 `FS_INVALID_ARGUMENT` 失败。SSH 客户端与 helper 现在使用协议 4：helper 校验 `options.createMode` 与 `options.expected`，畸形请求以 `FS_IO_ERROR` 拒绝，无效写入选项以 `FS_INVALID_ARGUMENT` 拒绝；协议或 helper 摘要不匹配会在握手阶段中止连接。

## 迁移

1. 在插件与文件系统提供方中，把第三个参数 `expected` 替换为 `{ createMode: 0o644, expected }`（用于共享工作区文件）。私有文件使用 `0o600`。无条件写入省略 `expected`、保留 `createMode`。直接调用 `FileOperationRequest` 的调用方在 `write` 操作的 `options` 中传入同一对象。
2. 从 `0o000` 到 `0o777` 中选择整数（[`FsCreateMode`](../../../../packages/fs/fs/README.zh.md#use-this-package)）。此前文本请求 `0o644`、字节请求 `0o600`。在 POSIX 上，`writeBytes` 现在同样对所有者权限受写入宿主 umask 约束。例如使用 `umask 0200` 时，请求 `0o600` 创建出的文件模式为 `0400` 而非 `0600`。替换文件会保留其既有读、写与执行位。重新编译，并确认陈旧替换以 `FS_STALE_VERSION` 失败。
3. 对 SSH，把客户端与 [helper](../../../../packages/ssh/ssh/README.zh.md) 一起升级到协议 4。重建 helper 入口，把 `helperHash` 设为新的小写 SHA-256 摘要并重新连接；协议不匹配会中止握手。用 `write` 创建远端文件，并在远端主机上确认其模式。
4. QiLin 的执行宿主包装层通过既有接口携带同样的写入选项，没有需要升级的独立守护进程协议。
