---
description: "面向显式 hostId 工作区文件操作的执行宿主注册表与字节区间宿主文件视图。"
kind: "package-reference"
---

# @qilin-agent/fs-exec-host

[English](README.md) | 中文

## 概述

执行宿主注册表（`ctx.execHosts`）声明 Session 可定位的宿主、保存把 Session 路由到某一宿主的存活期绑定，并把每个宿主解析到它的文件访问。`ExecHostFileView` 以按字节区间解码的文本流式读取提供宿主读能力，使远程连接不必持有整个文件；`unavailableMessage` 把不可达宿主归一为一条可上报消息。

## 目录

- [使用本包](#use-this-package)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

在配置中声明宿主；每个宿主携带非空唯一 id 与绝对根目录。带远程传输的组合在加载时附加宿主的文件系统视图；未附加的宿主解析到以声明根为基准的宿主自身文件系统。`workspaceFiles` 读取本注册表以授权 `hostId` 目标并打开宿主文件视图；客户端把存活 Session 绑定到一个宿主即可把其文件操作路由到该宿主。绑定是存活期状态，没有持久记录承载它们。

```yaml
- name: '@qilin-agent/fs-exec-host'
  config:
    hosts:
      - id: build-1
        rootDir: /srv/build
```

生成的[配置目录](../../../docs/config-catalog.zh.md)是每个字段及其 JSDoc 的穷尽来源。

-----

<a id="model-experience"></a>
## 模型体验

### 宿主授权与可用性失败

#### 模型所见

工作区文件服务与其驱动的文件预览是本包的间接消费者。服务读取本注册表以授权每个操作的 `hostId`，并打开预览据以流式读取的宿主文件视图，因此本包的决策以用户可见失败而非内容的形式呈现：未声明或未绑定的宿主以 `workspace-file/host-not-authorized` 拒绝操作，不可达的宿主在预览失败行中报告归一后的可用性消息。注册表、存活绑定与流式页面背后的字节区间窗口保持内部；预览承载与本地读取相同的文本与字节。

#### Token 影响

无；本包不贡献提示词段落，也不追加 Session 事件。

#### KV Cache 影响

无直接失效；具名消费者拥有任何请求前缀变化。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **绑定不持久** — Session 的宿主绑定保存在注册表内存中并随之消失；Host 重启后需客户端重新绑定才能恢复路由。
- **不附带传输** — 本包只拥有身份、绑定与视图；SSH 传输是按宿主附加文件视图的组合，本包尚未附带。
- **文本流只按字节区间读取** — 视图的 `streamText` 不委托宿主自带的流式读取，缺少 `readByteRange` 的传输无法经此视图提供预览。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>

-----
