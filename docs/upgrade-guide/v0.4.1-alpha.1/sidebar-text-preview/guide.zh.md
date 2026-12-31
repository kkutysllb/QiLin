---
kind: upgrade-guide
description: "自定义客户端需要代码查看器才能在侧边栏预览普通文本与源码文件。"
---

# 侧边栏文本预览需要代码查看器

[English](guide.md) | 中文

## 变更

侧边栏此前在代码查看器不可用时显示纯文本。普通文本与源码文件现在共用代码查看器。如果查看器缺失，或加载、挂载失败，预览会显示错误。内置的纯文本选项与 `text` 渲染器已移除；`newFilePreview` 配置字段仍作为惰性设置被接受。

## 迁移

1. 如果维护自定义客户端插件名册，请同时安装并启用 `@qilin-agent/client-ui-code-viewer` 与 `@qilin-agent/client-ui-sidebar-documentpreview`。默认的 `@qilin-agent/web-app` bundle 已包含二者。
2. 如果插件按 ID 选择内置文本渲染器，把 `@qilin-agent/client-ui-sidebar-documentpreview/text` 替换为 `@qilin-agent/client-ui-sidebar-documentpreview/code`。
3. 在侧边栏打开一个非空的 `.txt` 文件，确认文本与行号正常显示。
