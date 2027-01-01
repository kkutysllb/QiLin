---
description: "浏览器安全的 Workspace 路径辅助函数：拼接相对路径、缩写 POSIX 主目录、判定可编辑文本路径并生成显示标题。"
kind: "package-library"
---

# qilin-util-workspace-path

[English](README.md) | 中文

## 概述

供 Workspace 相关客户端和控制器包共享、可在浏览器使用的路径辅助函数。该包负责拼接 Workspace 相对路径、缩写用于展示的 POSIX 主目录、从 POSIX 或 Windows 路径提取 Workspace 标题、把路径拆成目录部分与末段供展示，拥有在 Sidebar 与资源模型之间命名工作区文件的 `qilin-resource://file/…` 地址语法，并判定哪些扩展名会被客户端当作可编辑文本打开。`relativizeToCwd` 在显示时省略工作区前缀，并保留该目录以外的路径。它不提供 Kylin service，也不持有运行时状态。

## 目录

- [文件地址](#file-addresses)
- [可编辑文本路径](#editable-text-paths)
- [已知限制与暂缓事项](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="file-addresses"></a>
## 文件地址

资源地址 = `qilin-resource://<type>/…`，type（URI 的 host）即资源协议键（`file`，或插件在 `ResourceProtocolMap` 中声明的键）；其他 scheme 属导航协议，另行定义。`qilin-resource://file/session/<sessionId>/<path>` 指定授权 Host 读取的 Session，以及工作区相对或绝对路径。前导斜杠保留在路径中：`/etc/hosts` 对应 `qilin-resource://file/session/s//etc/hosts`，Windows 盘符对应 `qilin-resource://file/session/s/C:/x/y.txt`，UNC 对应 `qilin-resource://file/session/s///server/share/y.txt`。Host 解析路径并执行访问检查。`absolute/<path>` 形式仍可解析，但不携带授权 Session，因此 file 提供方不能读取，Preview 也不认领；两者均不借用当前或 Tab Session。语法住在 [`src/file-address.ts`](src/file-address.ts)；路径辅助函数留在 [`src/index.ts`](src/index.ts) 并再导出它。

`sessionFileAddress(sessionId, path)` 将 `\` 归一为 `/`，去掉前导 `./`，但保留前导 `/` 字符。id 和每个路径段都做组件编码，`:` 保持字面。`fileAddressFor(sessionId, cwd, path)` 始终构造 Session 地址，并在能得到绝对路径时把它写进地址，因此 Session 的目录移动后该地址仍指向同一个文件：绝对路径原样保留，相对路径与 `cwd` 拼接。只有 `cwd` 未知时相对路径才保持相对，此时 Host 在每次读取时按 Session 的目录解析它。`absoluteFileAddress(absolutePath)` 只构造不带 Session 的形式。`parseFileAddress(address)` 检查精确的文件地址前缀、忽略查询与片段后缀、逐段解码，并为 Session 地址返回 `{ scope, sessionId, path }`，为不带 Session 的形式返回 `{ scope, path }`。其他 type 或 scheme、未知作用域、缺 id 或路径，或错误转义都返回 `undefined`。

`fileMediaUrl(base, path, target?)` 从已解码的绝对路径与可选 `{ sessionId, hostId? }` 目标生成带认证文件路由的 URL，目标带 `hostId` 时附加 `sessionId=...&host=...`，保留字面量百分号与部署前缀，并拒绝非 HTTP 应用基址、相对路径、网络路径前缀和控制字符。Markdown 调用方先解码所写 URL；原生文件卡片路径原样传入。

-----

<a id="editable-text-paths"></a>
## 可编辑文本路径

`TEXT_FILE_EXTENSIONS`、`extensionOf(path)` 与 `acceptsPath(path)` 是「哪些文件路径会被客户端作为可编辑文本打开」的唯一判定——既涵盖纯文本扩展名，也涵盖每一个已安装语法或遗留模式的语言。Sidebar 的编辑器门禁与预览查看器的编辑入口读取同一份判定，因此一个文件要么处处可编辑，要么处处不可。匹配按最后一段后缀进行，小写，兼容两种分隔符；集合之外的路径落入预览查看器。判定住在 [`src/editable-path.ts`](src/editable-path.ts)。

-----

## 已知限制与暂缓事项

<a id="known-limitations-and-deferred-work"></a>

- **路径解析仅处理字面值**——它识别 POSIX 绝对路径、Windows 盘符路径和 UNC 路径，拼接相对路径时保留 Workspace 路径的分隔符，但不访问文件系统，也不规范化 `.` 与 `..` 路径段。
- **主目录缩写仅支持 POSIX**——Windows 路径保持不变，因为可移植浏览器无法安全推断 Windows 主目录路径等价关系。


<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
