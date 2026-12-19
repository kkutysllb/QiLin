# 团队协作与内置上下文修复及 3.1.14 正式版发布

日期：2026-12-19。基线：`a98a156a07`。

## 1. 两项紧急修复

- **团队协作中途启用**：会话进行中通过 `setEnabled` 开启团队协作后，下一次真实模型请求的 runtime-context 消息会明确宣告 Agent Teams 已启用并列出可用 Team 工具，即使 coding preset 顶层工具仍只有 `run_code`。V8 会话格式校验接受 `team/mode` 的 `source: 'user'`。团队协作开关从模型菜单迁移到 composer 权限控件右侧（`permission → team → plan`），改为图标 + 标签 + Switch，保留禁用确认弹窗与失败重试。
- **内置上下文接入环境面板**：`ui-context` 注册 `conversation.session.panel.section`（id `context`、order `10`），在 Environment 区域展示紧凑摘要卡：当前占用与窗口百分比、上下文组成条、最近 20 个请求的增量柱图、工具/命令/技能/子 Agent 计数与折叠。摘要、时间线和计数控件通过 `uiConversation.openView(sessionId, 'context', focus)` 跳转；`openView` 新增可选聚焦标识，`ContextView` 消费一次性 `viewRequest`，按需切到增量时间线并滚动目标分栏后确认完成。

## 2. 发布流程与结果

1. 提交修复：`7f921eb606 fix: 修复团队协作中途启用并接入内置上下文环境面板`，推送 `main`。
2. 运行 `pnpm run release:qilin 3.1.14`：全家族 399 个发布成员从 `3.1.13` 提升为 `3.1.14`，同步 `pnpm-lock.yaml`，生成并推送提交 `7cec2e7768 release(qilin): 3.1.14`。
3. `pnpm run release:verify --family qilin`：版本族与发布顺序通过（399 members，0 unordered peer declarations）。
4. 创建并推送 annotated tag `v3.1.14`（tag 对象 `3c9b394c6f5ea04055f8fe15346c07d516e32e2c`，指向 `7cec2e7768`）；创建 GitHub Release <https://github.com/kkutysllb/QiLin/releases/tag/v3.1.14>，标题 `QiLin 3.1.14`，`isDraft=false`、`isPrerelease=false`。
5. 手动触发 `Release publish (qilin)`（ref `v3.1.14`）：<https://github.com/kkutysllb/QiLin/actions/runs/50500561819>。
   - attempt 1：`Pack npm tarballs` 成功；`Publish to npm` 的 `Publish tarballs` 成功；`Verify published resolution` 在 3 个刚发布的包传播完成前报告 `sdk-client`、`session-snapshot`、`subagent-acp` 缺失，以及 `subagent-qilin-sdk` 的 peer 无法解析（`396 member(s) present`）。
   - 确认三个包均已可解析后执行 `gh run rerun 50500561819 --failed`；attempt 2 整体 `conclusion: success`。最终日志：`release publish: family qilin, 399 member(s), 0 published, 399 already present`、`release verify-published: 399 member(s) present on the registry`、`release verify-published: every declared @qilin-agent range resolves`。
6. npm 注册表核对：`@qilin-agent/cli`、`agent-team`、`client-ui-context`、`desktop-host`、`tool-agent-team` 的 `dist-tags.latest` 均为 `3.1.14`；`@3.1.14` 可解析。
7. GitHub Release 说明（保存于 `~/kk_Projects/.artifacts/QiLin/RELEASE_NOTES-3.1.14.md`）记录两项修复、质量验证与本地桌面端产物哈希。

## 3. 本地自用桌面端打包

- 命令：`pnpm --dir apps/desktop run package:mac:arm64 -- --skip-notarization`，退出码 0。
- 签名：Developer ID Application: Bing Li (DHV5D72JNF)，启用 Hardened Runtime；`codesign --verify --deep --strict` 通过（valid on disk / satisfies its Designated Requirement）；DMG 也通过 `codesign --verify`。`spctl` 为 `Unnotarized Developer ID`（按本地自用流程跳过公证/装订，不用于对外分发）。
- 打包内冒烟通过：CLI 离线插件安装/卸载、DOCX/XLSX/PPTX 转 PDF、skill CLI 发现。`QiLin Desktop.app` 的 `CFBundleShortVersionString` 与 `CFBundleVersion` 均为 `3.1.14`。
- 产物目录：`/Users/libing/kk_Projects/.artifacts/QiLin/`
  - `QiLin-3.1.14-mac-arm64-unnotarized.dmg`，359,933,269 字节，SHA-256 `c5e89978d345a9a544f6f5d0ecda81546ea64b42cfa4c267c84f21f1d19fccb8`；
  - `QiLin-3.1.14-mac-arm64-unnotarized.zip`，450,630,242 字节，SHA-256 `2c9fb6022401e910af303ff979c3d9e9b488f5d9929f1454d5083d3de4e99666`；
  - `QiLin-3.1.14-mac-arm64-unnotarized.zip.blockmap`，467,543 字节，SHA-256 `4f2ca9cff9d809f9ce0437d779c9fa738cf837962786fbe2af334a926eee4c3d`；
  - 解包应用 `mac-arm64/QiLin Desktop.app`。

## 4. 验证摘要

- 修复提交前：21 个聚焦测试文件共 399 项测试通过；`pnpm run typecheck` 通过；`verify-client-ui-i18n`、`verify-client-catalog`、相关双语配对与 `git diff --check` 通过；真实浏览器探针验证环境面板卡片与团队开关位置/切换。
- 发布：`release:verify` 通过；npm publish workflow attempt 2 全绿，`release:verify-published` 通过；GitHub Release 非草稿、非预发布、latest 指向 3.1.14。
- 桌面：打包命令成功；签名、版本元数据与产物哈希已核对。
