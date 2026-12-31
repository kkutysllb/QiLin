---
kind: upgrade-guide
description: "`IWorkspaces` 新增 `insideInstallationDirectory`；`workspace/create` 与 `workspace/updateEnvironment` 会拒绝位于已配置安装目录内的文件夹，直到请求显式接受。"
---

# `IWorkspaces` 回答文件夹是否位于安装目录内

[English](guide.md) | 中文

## 变更

Workspace 控制器接受可选的 `installationDirectory`：应用更新时会整体替换的目录。只有已安装的 Windows 应用的 `desktop` profile 会设置它。设置后，`workspace/create` 会拒绝该目录及其子目录中尚未成为 Workspace 的文件夹，`workspace/updateEnvironment` 会拒绝新增此类文件夹的列表。二者都以新错误码 `workspace/installation-directory` 失败，其 details 指出 `path`；当请求设置 `acceptInstallationDirectory: true` 时则成功。`workspace/checkResources` 在 `unavailable` 旁返回可选的 `insideInstallationDirectory` 列表。

在 `@qilin-agent/api-workspace-controller/client` 中，`IWorkspaces` 新增必需方法 `insideInstallationDirectory(path)`，`IWorkspaces.create` 接受 `WorkspaceCreateRequest`，`IWorkspaces.updateEnvironment` 接受可选的第三个参数 `{ acceptInstallationDirectory }`。在 `@qilin-agent/client-ui-workspace` 中，`EditProjectDialogInjected` 新增必填的 `insideInstallationDirectory`。

应用使用者无需操作。以下插件作者会受影响：实现 `IWorkspaces`（包括测试替身）的代码、注册自有「编辑工作区」对话框入口的代码，以及在设置了 `installationDirectory` 的 Host 上创建 Workspace 或写入环境资源的代码。

## 迁移

1. `IWorkspaces` 实现：新增 `insideInstallationDirectory(path: string): Promise<boolean>`。测试替身返回 `false`。
2. 自有「编辑工作区」对话框入口：在注入共享值中加入 `insideInstallationDirectory`，例如 `path => ctx.workspaces.insideInstallationDirectory(path)`。
3. 对用户选择的文件夹调用 `ctx.workspaces.create` 或 `ctx.workspaces.updateEnvironment` 的代码：当调用以 `rpcError.code === 'workspace/installation-directory'` 拒绝时，先询问用户，再带 `acceptInstallationDirectory: true` 重试。
4. 用 `pnpm run typecheck` 确认。
