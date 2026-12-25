---
description: "共享纹理能力缝：抽象 Host Cordis 服务、提供渲染桥的 Client 插件，以及桥接类型。"
kind: "package-group"
---

# packages/shared-texture

[English](README.md) | 中文

## 摘要

共享纹理把 GPU 支撑的帧从 Host 进程传给展示文档，而不经过 JavaScript 拷贝像素。本组定义抽象 Host `ctx.sharedTexture` 服务、提供渲染桥的 Client 插件（Client 侧 `ctx.sharedTexture`），以及 Host、preload 与浏览器插件共享的纯渲染桥类型。

## 目录

- [包](#packages)
- [相关文档](#related-documentation)
- [开发备注](#dev-note)

-----

<a id="packages"></a>
## 包

| 包 | 作用 | ctx 键 |
|---|---|---|
| [`shared-texture`](shared-texture/README.zh.md) | 抽象 Host 共享纹理服务、Client 桥插件与渲染桥类型 | `ctx.sharedTexture` |
| [`frame-forwarding`](frame-forwarding/README.zh.md) | 通过 Desktop 共享纹理为 Host 插件转发原生帧 | `ctx.frameForwarding` |

<a id="related-documentation"></a>
## 相关文档

- [共享纹理包](shared-texture/README.zh.md) — Host 认领生命周期、渲染桥类型与 Cordis API。
- [帧转发包](frame-forwarding/README.zh.md) — 接收通道与预览帧传输。
- [共享纹理子系统](../../docs/subsystems/shared-texture.zh.md) — 覆盖 Host 服务、Client 桥与帧转发的子系统总览。

<a id="dev-note"></a>
## 开发备注

无。
