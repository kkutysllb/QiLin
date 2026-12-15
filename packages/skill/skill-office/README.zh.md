---
description: "随包附带的 Word、PowerPoint 和 Excel 指令，供需要 Office 文件编写与结构检查能力的部署使用。"
kind: "package-reference"
---

# @qilin-agent/skill-office

[English](README.md) | 中文

## 概述

一个 `office` 技能承载 Word、PowerPoint 和 Excel 工作流、结构检查器，以及渲染、转换与重算三条路径。它默认使用内置 Python 环境，并遵循用户或 AGENTS.md 明确指定的环境。各格式的编写规则放在技能正文旁的 `docx.md`、`pptx.md` 和 `xlsx.md` 中，按需读取。部署挂载文档工具时，这些路径走 `document_render`、`document_convert` 和 `document_recalculate`；未挂载时改走 LibreOffice Kit CLI。视觉检查要求模型支持图片输入，复用源文件未变时的预览，并在适用检查通过后结束；普通交付不要求安装渲染器。

## 目录

- [使用本包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与暂缓事项](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

将本提供方与 skill 注册表及 `qilin-tool-skill` 一同挂载，即可在会话目录中提供 `office`。提供方携带指令和脚本；部署提供解释器、编写库、执行工具与文件交付工具。

### 最小配置

```yaml
- name: '@qilin-agent/skill-office'
```

| 字段 | 默认值 | 含义 |
|---|---|---|
| `assetRoot` | 包内的 `assets/` | 包含 `office` 技能文件夹和共享 `scripts/` 的绝对资源目录；部署可将其放在应用归档之外。 |
| `node` | 当前独立 Node 进程 | Node 可执行文件的绝对路径；Electron 和独立 SDK 可执行文件必须显式提供。 |
| `cli` | 已安装 kit 的 `lib/cli.js` | CLI 入口的绝对路径；`false` 显式禁用 CLI。 |

相对路径、资源缺失或 skill 文件的 YAML frontmatter 缺少描述都会导致激活失败。卸载插件会移除其候选项。项目和用户 skill 的优先级仍由 skill 注册表负责。

加载的技能在 `Installed LibreOffice Kit` 段落中提供 `libreofficeKit.node` 和 `libreofficeKit.cli` 的绝对路径。除非用户明确要求不用内置二进制，Agent 将内置 CLI 作为 Node 的第一个参数运行，无需依赖工作目录或搜索 PATH。内置 CLI 失败时报告错误，不替换为系统可执行文件。激活时检查两个路径是否为实际文件。npm 部署默认使用已安装的 kit；Desktop 提供独立 Node 和 ASAR 外的完整 Office 依赖；Python SDK 提供独立 Node 和可执行文件旁的 Office 目录。仅有 Python 的自定义部署必须配置 `cli: false`，或提供独立 Node。

### 结构检查

共享 Python 检查器读取 DOCX、PPTX 或 XLSX，不修改源文件。它识别 Transitional 与 Strict OOXML 命名空间，验证 ZIP/XML 和包内引用关系，报告文档结构，并可检查必需文本或幻灯片／工作表数量。DOCX 文本断言覆盖正文、分节引用的页眉和页脚，以及正文引用的脚注和尾注；批注、词库文本与未引用的部件或脚注／尾注不能满足断言。它只使用 Python 标准库。无效包、损坏或加密的 ZIP 成员和报告文件写入失败都会在标准输出中产生 JSON 失败报告。检查通过不代表外观、特性保留或公式计算结果已得到验证。

Excel 数据和公式任务跳过视觉检查；涉及格式、排版、图表外观、打印或已知显示问题时，检查相关区域。基础样式设置本身不触发视觉检查，公式重算和用户要求的导出仍是独立操作。 空白或透明预览不能通过视觉检查。预览失败时结束视觉检查，不创建诊断工作簿、不转换 PDF，也不擅自修改打印设置；交付可用工作簿并说明检查限制。

-----

<a id="understand-the-implementation"></a>
## 了解实现

<details>
<summary>实现细节——点击展开</summary>

提供方注册一个内置候选项，并在激活时从随包 YAML frontmatter 读取描述。加载后的指令正文不包含这些元数据。该技能暴露自己的文件系统目录，因此执行工具可以定位共享检查器和格式指导，而不依赖任务工作目录。可配置的外部资源支持 Python 无法读取应用归档的分发方式。

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 提供方注册与配置资源路径。 |
| [`assets/office/SKILL.md`](assets/office/SKILL.md) | 技能正文：路由、环境、检查，以及渲染、转换与重算路径。 |
| [`assets/office/docx.md`](assets/office/docx.md)、[`assets/office/pptx.md`](assets/office/pptx.md)、[`assets/office/xlsx.md`](assets/office/xlsx.md) | 按需读取的各格式编写规则。 |
| [`assets/scripts/`](assets/scripts/) | 只读 OOXML 检查器。 |

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [skill 注册表](../skill/README.zh.md)——发现与优先级。
- [skill 工具](../tool-skill/README.zh.md)——模型可见目录与正文。
- [文件交付](../../deliverables/tool-present/README.zh.md)——当前源路径交付。
- [Office 读取](../../document/tool-office-read/README.zh.md)——无需转换器的 `office_read` 工具。
- [Office 工具](../../document/tool-document/README.zh.md)——基于共享 Office 服务的 `document_render`、`document_convert` 和 `document_recalculate`。

-----

<a id="model-experience"></a>
## 模型体验

通过 `qilin-tool-skill` 间接呈现，由其渲染目录项与选中的指令正文。

#### KV 缓存影响

挂载提供方会增加一个目录项；加载 skill 时，其正文进入既有 skill 工具的插入位置。提供方不另增提示词分区。

## 已知限制与暂缓事项

<a id="known-limitations-and-deferred-work"></a>

- 提供方依赖 LibreOffice Kit，但不安装 Python 或编写库。检查器要求 Python 3.9 或更高版本。
- 结构检查不判断分页、裁切、字体、图表外观或 Excel 重算。
- 检查器只接受 DOCX、PPTX 和 XLSX；传统格式、加密文件和启用宏的格式需要合适的其他工作流。
- **文档工具是可选的** — 技能提到 `document_render`、`document_convert` 和 `document_recalculate`，但未挂载文档工具的部署改走 LibreOffice Kit CLI 完成这些操作。
- **格式指导需要可读的技能目录** — 会话无法读取技能宿主目录的部署会失去 `docx.md`、`pptx.md` 和 `xlsx.md`；技能正文仍保留核心规则。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
