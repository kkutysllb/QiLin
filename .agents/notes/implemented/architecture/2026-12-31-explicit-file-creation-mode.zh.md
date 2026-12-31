# Agent Note: 整文件写入显式提供创建模式

Status: implemented

[English](2026-12-31-explicit-file-creation-mode.md) | 中文

## Problem

整文件写入此前只传一个可选的版本守卫，插件无法独立于内容选择新文件的权限，POSIX 新建文本文件继承过窄的默认值，SSH helper 也不校验创建模式就接受写入。同一条写入路径还必须在本地、沙箱、远端与执行宿主文件系统之间保持无条件创建、陈旧版本保护以及替换时权限保留的语义。

## Decision

`writeText` 与 `writeBytes` 的第三个参数改为必填的 `FsWriteOptions`：一个从 `0o000` 到 `0o777` 的 `FsCreateMode` 整数，以及可选的 `expected` `FsWriteIntent` 守卫。省略该对象或传入裸守卫会以 `FS_INVALID_ARGUMENT` 失败；`isFsCreateMode` 在提供方见到模式之前完成校验。在 POSIX 上，新文件按给定模式请求创建并受写入宿主 umask 约束，替换保留既有读、写与执行位，`writeBytes` 现在同样对所有者权限遵守宿主 umask。工具写入方为工作区文本文件请求 `0o644`，媒体预览路径请求 `0o600`；完整约定由 [packages/fs/fs/README.md](../../../../packages/fs/fs/README.zh.md) 拥有。

SSH 协议版本从 2 升到 4：`ssh.write` 携带 `{ target, options: { createMode, expected? }, policy }`，helper 区分畸形请求（`FS_IO_ERROR`）与无效选项（`FS_INVALID_ARGUMENT`），握手拒绝不匹配的协议或 `helperHash`。部署需重建 helper 入口并据其重新计算 `helperHash`。fs-sandbox、fs-ssh、fs-exec-host、tool-fs、str-replace-editor、workspace-files、preview-media 与 claude-code-mods 调用方在同一改动中迁移。

## Alternatives considered

**保留可选守卫并为模式设默认值。** 隐藏的 `0o600` 默认值会让工具创建出其他用户无法读取的文件，并把权限选择留成隐式；显式对象让调用方在包边界处决定。

**过渡期接受裸守卫。** 过渡重载会让调用方推迟选择，且日后没有可移除的名字；必填对象立即失败并指出缺失字段。

**只升级 SSH 客户端。** helper 会校验新的写入选项；只升级一侧要么发送未校验请求，要么握手失败，因此两侧与 helper 摘要一起变更。

## Consequences

每个写入调用方都必须提供创建模式；POSIX 权限断言覆盖受 umask 限制的创建与替换保留，这些断言在 Windows 上跳过（模式在那里只是建议值）。SSH 部署必须提供协议 4 helper 及匹配的 `helperHash`，远端写入才能成功。执行宿主包装层通过既有接口复用同一选项，因此无需单独的协议变更即可获得校验。
