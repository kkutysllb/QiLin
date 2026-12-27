---
kind: upgrade-guide
description: "Conversation 滚动容器只读取自身上的滚动标记；QiLin 没有 composer 覆盖层标记。"
---

# 在滚动容器上设置 Conversation 滚动标记

[English](guide.md) | 中文

## 变更

`conversation.view` 贡献过去可以在自己的元素上设置 `data-conversation-overscroll` 与 `data-conversation-scroll-anchor`。现在 View 内部的属性不再生效：ui-conversation 只在滚动容器（它的 `[data-conversation-scroll]` 元素）上读取这两个标记。Chat 内容在布局副作用里把它们设置到滚动容器上，并在清理时移除，因此下一个 View 不会继承它们。

QiLin 从未有过 `data-conversation-composer-overlay`。composer 的覆盖层锚点是输入栏 `conversation.input.overlay` 槽位上的 `data-composer-overlay`，它只负责让按压不落到覆盖层，与 Conversation 滚动标记无关，且保持不变。

## 迁移

1. 把 `data-conversation-overscroll` 与 `data-conversation-scroll-anchor` 移到滚动容器上。在布局副作用里用 `element.closest('[data-conversation-scroll]')` 找到它，并按原来的条件设置属性；在副作用的清理里移除。
2. 打开一个会话并显示该 View。在浏览器开发者工具中确认滚动容器带有你设置的标记，切换到其他 View 后标记消失。
