---
kind: upgrade-guide
description: "`ui-sidebar-documentpreview` 的 `newFilePreview` 字段决定右侧边栏代码预览的正文：默认是代码块视图，开启通用设置开关后换成只读 CodeMirror 代码查看器。"
---

# `newFilePreview` 开关决定代码预览

[English](guide.md) | 中文

## 变更

`ui-sidebar-documentpreview` 条目的 `newFilePreview` 字段决定右侧边栏代码预览的正文。默认值 `false` 渲染渐进高亮的代码块及其横幅复制控件；`true` 把正文替换为共享的 `code.viewer` Component Factory：只读 CodeMirror 视图，带源码行号、语法高亮、换行、文件内查找以及不包含行号的复制控件。「设置 → 通用设置」中的**启用新版文件预览**开关写入该字段；入口把字段声明为 `Volatile`，开关会即时更换已打开代码预览的正文，写入持久化到当前 Host 配置档案，无需重载浏览器页面。

开关开启时，**在文件中查找**会在键盘服务挂载时切换停靠搜索栏并绑定 `Mod+F`（macOS 为 `Command+F`，其他平台为 `Ctrl+F`）；如果活动命令已保存了用户自定义的 `Mod+F` 绑定，原绑定保持优先。完整的按键列表与回退行为见[代码查看器](../../../../packages/client/ui-code-viewer/README.zh.md#syntax-highlighting-diff-lines-search-and-copy)的 README。

自定义客户端名册缺少 `code.viewer` 工厂，或其编辑器加载失败时，正文回退到纯文本行；重新挂载会忘记该地址的编辑器失败状态。关闭开关会立即回到代码块视图。

## 迁移

1. 要在所有地方保留原来的代码块视图，什么都不用做：字段默认为 `false`。要采用代码查看器，在**设置 → 通用设置**中开启**启用新版文件预览**，或在配置档案补丁中设置该字段：

   ```yaml
   - id: ui-sidebar-documentpreview
     config:
       newFilePreview: true
   ```

2. 如果你维护自定义客户端插件名册而未直接使用随附的 Web 应用 bundle，请同时安装并挂载 `@qilin-agent/client-ui-code-viewer` 与 `@qilin-agent/client-ui-sidebar-documentpreview`；缺少前者时，开启后的代码预览会回退为不含查看器控件的纯文本视图。
3. 在配置文件中搜索 `newFilePreview`，确认开关或配置档案写入的位置；删除取值与你想要的行为不再一致的过期条目。重启 QiLin，从右侧边栏打开一个源码文件，确认预览正文符合预期。
