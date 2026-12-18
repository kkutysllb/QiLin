# 已归档会话分页与 3.1.13 正式版发布

日期：2026-12-18。基线：`86658afbfd`。

## 1. 已归档会话分页

- 设置 →「已归档会话」每页显示 20 条；按归档时间由新到旧排列后分页。
- 页脚在多于 1 页时显示可见范围（如「第 1–20 条，共 45 条」）、上一页/下一页按钮与页码（「第 x / y 页」）。
- 搜索词变化回到第 1 页；取消归档或删除导致列表缩短时，当前页读取时收拢到最后一个非空页。
- 顶部「N 个已归档会话」计数仍表示归档总数；单页或无匹配时不显示分页控件。
- 中英文 locale 新增 pagination / pagePrevious / pageNext / pageInfo / pageRange；README 同步并重录配对。
- 单测覆盖：45 条分页（第 1/2/3 页内容与禁用态）、搜索回第 1 页、归档缩短后的页码收拢、单页无控件、原有无障碍名称与删除流程保持不变。

## 2. 3.1.13 正式版发布

1. 提交分页修改并推送 `main`。
2. 运行 `pnpm run release:qilin 3.1.13`：把全家族版本从 `3.1.13-rc.3` 提升为正式版 `3.1.13`，同步 lockfile，提交 `release(qilin): 3.1.13`，推送。
3. 打包前确认 `pnpm run release:verify --family qilin` 与必要构建/测试通过。
4. 创建 `v3.1.13` annotated tag 与 GitHub Release（正式版、非 prerelease、完整发布说明），推送 tag。
5. 通过 GitHub Actions 手动触发 `Release publish (qilin)`（ref `v3.1.13`）发布到 npm；等待 pack → publish 作业完成，并核对 `release:verify-published` 结果与 npm 上 `@qilin-agent/cli@3.1.13` 及全家族版本可解析、latest 指向正式版。
6. 本地打包桌面端 3.1.13 正式版（macOS arm64）：`pnpm --dir apps/desktop run package:mac:arm64`；如签名/公证凭据或网络不可用，记录实际失败点并以 `--skip-notarization`/`--unsigned` 的可见后缀产物作为本地可安装包，明确标注其资格状态。
7. 产物输出到 `~/kk_Projects/.artifacts/QiLin/`，核对 DMG/ZIP 文件名含 `3.1.13`、大小与版本元数据，并登记到最终回复。

## 3. 验证与交付

- 分页：`packages/client/ui-settings-unarchive-sessions/tests`、tsc、oxlint、i18n、README 配对。
- 发布：release verify、workflow 运行结论、npm registry 查询、GitHub Release URL。
- 桌面：打包命令退出码、ARTIFACTS 路径、产物清单与资格标注。
