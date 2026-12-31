---
kind: upgrade-guide
description: "在 POSIX 上，write 与 apply_patch 为新建文本文件请求 0644 模式，并受宿主 umask 约束。"
---

# 新建文本文件默认使用 `0644`

[English](guide.md) | 中文

## 变更

在 POSIX 上，`write` 与 `apply_patch`（`Add File`）为新建文件请求 `0644` 模式，而不是 `0600`。这也影响通过 `ctx.fs.writeText` 以 `0o644` 创建模式的插件。使用 `umask 022` 时，只要能访问该目录，其他用户就能读取这些文件；更严格的掩码可以限制访问。替换已有文件会保留其读、写与执行位。

## 迁移

1. 对仅限所有者访问的文件，在 shell 中启动 QiLin 前设置 `umask 077`。从图形会话启动的桌面端继承该会话的掩码。SSH 使用远端 helper 的掩码。如果无法控制写入方的掩码，在该主机上用 `mkdir -m 700 private` 创建私有目录，并把敏感文件放在其中。
2. 用 `write` 新建 `notes.txt`，并在写入主机上运行 `ls -l notes.txt`。使用 `umask 077` 时应看到 `-rw-------`；使用 `umask 022` 时应看到 `-rw-r--r--`。如果依赖目录提供隐私保护，确认 `ls -ld private` 显示 `drwx------`。
