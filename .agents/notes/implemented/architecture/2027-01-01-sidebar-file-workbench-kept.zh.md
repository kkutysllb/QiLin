# Agent Note: QiLin 保留侧栏文件工作台作为唯一文件编辑器

Status: implemented

[English](2027-01-01-sidebar-file-workbench-kept.md) | 中文

## 问题

QiLin 已经在 `packages/client/ui-sidebar-files` 拥有独立的编辑工作台：带工作区树、搜索、上传和文件变更的 `files` 页，以及带 CodeMirror 编辑器、草稿、脏标记、版本校验保存与冲突处理的 `file` 标签类型。上游 dsh-v0.4.1-alpha.2 给文档预览新增了预览内编辑，并新增带自身 base 版本与 UTF-8 规则的 `workspaceFiles.writeBytes` 创建/替换操作。两套并存会把编辑状态、未保存内容与保存语义分叉到两个编辑器里，而且上游预览编辑器的二进制读取路径依赖 Blob 传输，QiLin 的 base64 读取路径没有这一层。因此必须决定由哪个编辑器拥有编辑，以及采纳哪些上游体验改进。

## 决策

`ui-sidebar-files` 是唯一可交互的文件编辑器。它在 `builtin` 档注册 `files` 页与 `file` 标签类型，覆盖扩展名属于共享可编辑集合的会话作用域 `qilin-resource://file/**` 地址（[工作台](../../../../packages/client/ui-sidebar-files/README.zh.md)）。工作台拥有树面板、CodeMirror 编辑器、未保存草稿、脏位、新鲜度版本，以及通过 `workspaceFiles.write(scopeId, path, text, { baseVersion? })` 保存；`Mod-s` 与工具栏按钮都会保存，`workspace-file/stale` 拒绝会保留草稿并弹出带重新载入或覆盖两个操作的冲突横幅，有未保存内容时重新载入会先询问，UTF-8/文本检查、2 MB 读取上限与按错误码区分的失败行都留在编辑器里。树面板拥有新建文件、新建目录、重命名（`move`）、删除、拖放上传与文件名搜索；编辑器的预览控件打开同一地址的 `text` 查看器，它显示磁盘内容，草稿仍留在编辑器里。

`ui-sidebar-documentpreview` 保持只读。它的 `TextPreview` 只在会话作用域且扩展名被编辑器认领的文件地址上显示编辑控件；该控件调用按排名认领的 `openResource(tab.contentId)`，打开 `file` 类型或揭示已有的编辑器标签。预览不携带编辑状态、预览内保存或 `writeBytes`；预览自己的控件是查看器选择、换行、重新载入与只读的 `code.viewer`（[预览操作](2026-09-08-document-preview-operations.zh.md)）。`ui-code-viewer` 仍是经 `code.viewer` Factory 共享的只读 CodeMirror 视图。

`workspaceFiles` 保留既有的文本写入与路径操作：`write(scopeId, path, text, { baseVersion? })`、`createDirectory`、`move`、`delete`、`list`、`searchNames`、`stat`、`read`、`readBytes`、`readAll`、`readRelated` 与 `changes`（[从浏览器保存工作区文件](../feature/2026-09-14-workspace-file-save.zh.md)）；工作台通过不带版本的 `write` 创建空文件，通过 `createDirectory` 建目录，通过 `move` 重命名，通过 `delete` 删除。`workspaceFiles` 服务不暴露 `writeBytes` 操作，预览也不提供原地编辑；二进制上传仍是树面板的拖放手势，发往 `preview-media` 宿主路由 `sidebar/media/upload`，由宿主文件系统自身的 `writeBytes` 写在工作区根目录下。浏览器文件读取路径仍是 base64，工作台从不通过 `workspaceFiles` 发送二进制正文；[二进制 RPC 延期](2026-12-31-binary-rpc-transport-deferred.zh.md)仍然有效。

QiLin 只在这个工作台内部采纳通用编辑器体验，并消费它自己的 store：CodeMirror 编辑器接受 `Mod-s` 保存与显式的 `Mod-Shift-z` 重做，工作台工具栏在草稿与磁盘内容不同时显示脏圆点与本地化的未保存标签。

## 备选方案

**移植上游预览内编辑并替换工作台。** 它会让每个预览都带编辑模式，并把保存、冲突与脏状态移进 `ui-sidebar-documentpreview`；现有的 `ui-sidebar-files` 树、上传、变更、搜索及其测试要么重复这些状态，要么被移除，而预览编辑器的二进制读取路径需要 QiLin 没有的 Blob 传输。

**保留两套编辑器（预览内编辑与 file 标签并存）。** 两个编辑器会让同一文件不同标签间的脏、草稿与保存含义分叉，一处保存会让另一处草稿过期；双轨维护成本高于预览内编辑带来的便利。

**把工作台移入文档预览。** 工作台早于预览内编辑，已经拥有预览查看器没有的树、上传与路径变更；移动它会为了没有用户可见收益而合并两个标签类型及其 store。

**先新增 `workspaceFiles.writeBytes` 并保留编辑器。** 文本写入已经携带 base 版本，而预览编辑器没有移植，因此二进制创建/替换 RPC 没有消费方，还会越过延期的 K12 二进制传输边界。

## 后果

- 一个编辑器、一份草稿 store、一条保存/冲突路径；从文件树、工具行或预览编辑控件打开的文件都落到同一个 `file` 标签类型，已打开的编辑器标签会被揭示而不是重复打开。
- 预览仍是查看器：不会预览未保存的编辑器内容，预览显示磁盘副本。预览里的编辑点击不会原地编辑。
- `workspaceFiles` 只写文本；二进制上传使用宿主路由，浏览器文件读取在延期的二进制传输落地之前保持 base64。
- 标签栏现已显示未保存标记：`file` 标签声明 `keepMounted: true`，在编辑器有未保存、保存中或冲突内容时持有标签 occurrence 的脏状态，并在标签 chip 上显示未保存圆点。关闭脏标签会在横幅中请求确认，并在用户丢弃或取消前让关闭处理器返回 `false`，同时编辑器正文离屏保持挂载，草稿与撤销历史得以保留。
- 工作台与预览的失败和冲突文案除各自包的本地化键之外尚未统一。

## 遗留

上游跨包统一的编辑失败/冲突文案尚未移植，各包保留各自的本地化键。预览内编辑与 `writeBytes` 是决策中记录的不采纳产品差异，不属于延期工作。

## 相关

- [从浏览器保存工作区文件](../feature/2026-09-14-workspace-file-save.zh.md)——`workspaceFiles.write` 的新鲜度令牌及其备选方案。
- [文档预览与文件地址](2026-09-08-document-preview-operations.zh.md)——只读预览、其渲染器与编辑交接。
- [侧栏文本预览与文件树](../feature/2026-09-05-sidebar-text-preview-and-file-tree.zh.md)——最初的 `files` 页与 `text` 查看器。
- [Workspace Files 服务](2026-09-05-workspace-files-service.zh.md)——读取、列表、变更与地址规则。
- [二进制 RPC 传输延期](2026-12-31-binary-rpc-transport-deferred.zh.md)——浏览器二进制传输为何保持 base64。
