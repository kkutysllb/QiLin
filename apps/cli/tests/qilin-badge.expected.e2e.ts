import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { LOADER_SMOKE_TEST_TIMEOUT_MS, runLoaderSmoke } from '@qilin-agent/loader-smoke'
const binScript = fileURLToPath(new URL('./fixtures/qilin-badge/snapshot.ts', import.meta.url))
const configPath = fileURLToPath(new URL('./fixtures/qilin-badge/cordis.yml', import.meta.url))
const defaultConfigPath = fileURLToPath(new URL('./fixtures/qilin-badge/default.cordis.yml', import.meta.url))
const tsconfigPath = fileURLToPath(new URL('../../../tsconfig.json', import.meta.url))
const badgeAssetsPath = fileURLToPath(new URL('../../../packages/experimental/skill-badge/assets/', import.meta.url))
/** The opt-in bundle that inserts the skill row; the base composition ships none. */
const badgeBundlePatch = fileURLToPath(new URL('../../../packages/experimental/badge-skill-bundle/cordis.patch.yml', import.meta.url))

describe('qilin badge assembled snapshot', () => {
  it('advertises and loads the opt-in bundled skill through the shipped app', async () => {
    const disabled = await runLoaderSmoke({
      label: 'disabled qilin badge skill snapshot',
      tempDirPrefix: 'headless-snapshot-qilin-badge-disabled-',
      binScript,
      libBinScript: binScript,
      configPath: defaultConfigPath,
      tsconfigPath,
    })
    const enabled = await runLoaderSmoke({
      label: 'qilin badge skill snapshot',
      tempDirPrefix: 'headless-snapshot-qilin-badge-',
      binScript,
      libBinScript: binScript,
      configPath,
      binArgs: [configPath, badgeBundlePatch],
      tsconfigPath,
    })
    // The Windows base composition ships the sandbox ACL diagnostic skill; every
    // other platform ships no bundled skill row. Strip that platform row so one
    // expected catalog reads the same on every platform.
    interface CatalogEntry { text?: unknown }
    const catalogOf = (snapshot: unknown): CatalogEntry[] | undefined => {
      if (typeof snapshot !== 'object' || snapshot === null) return undefined
      const catalog = (snapshot as { catalog?: CatalogEntry[] | null }).catalog
      return Array.isArray(catalog) ? catalog : undefined
    }
    const stripPlatformSkill = (snapshot: unknown): unknown => {
      if (process.platform !== 'win32') return snapshot
      const catalog = catalogOf(snapshot)
      if (catalog === undefined) return snapshot
      return {
        ...(snapshot as object),
        catalog: catalog.map(entry => typeof entry?.text === 'string'
          ? { ...entry, text: entry.text.replace(/^- `diagnose-windows-sandbox-acl`[^\n]*\n?/mu, '') }
          : entry),
      }
    }
    const disabledSnapshot: unknown = JSON.parse(disabled.stdout)
    // Replace the assets path on parsed strings: raw JSON escapes Windows backslashes.
    const parsedEnabled: unknown = JSON.parse(enabled.stdout, (_key, value: unknown) =>
      typeof value === 'string' ? value.replaceAll(badgeAssetsPath, '{{badgeAssetsPath}}') : value)
    const enabledSnapshot = stripPlatformSkill(parsedEnabled)

    expect(disabled.stderr).toBe('')
    expect(enabled.stderr).toBe('')
    const expectedBaseCatalog = process.platform === 'win32' ? catalogOf(disabledSnapshot) : null
    if (process.platform === 'win32') {
      expect(expectedBaseCatalog).toHaveLength(1)
      expect(JSON.stringify(expectedBaseCatalog)).toContain('diagnose-windows-sandbox-acl')
    }
    expect(disabledSnapshot).toEqual({
      catalog: expectedBaseCatalog,
      'result': {
        'content': [
          {
            text: 'Error: skill "qilin-badge" is unknown or no longer available',
            'type': 'text',
          },
        ],
        'error': {
          message: 'skill "qilin-badge" is unknown or no longer available',
        },
        'isError': true,
      },
      'summary': null,
    })
    expect(enabledSnapshot).toMatchInlineSnapshot(`
      {
        "catalog": [
          {
            "text": "<system-reminder>
      A skill is a reusable set of task-specific instructions. The following skills are available in this session:

      <available_skills>
      - \`qilin-badge\`: Add the official “powered by qilin” badge to documents, pull requests, merge requests, and other content produced with QiLin. Use whenever creating a pull request or merge request. Also use when the user asks for a qilin badge, powered-by-qilin attribution, or a reusable qilin badge asset or snippet.
      </available_skills>

      If the user names a skill, or the task clearly matches a skill's description, call the \`skill\` tool with the exact skill name before taking task actions. Load all applicable skills, then follow their full instructions. This catalog contains summaries only; do not infer or follow a skill's instructions until it has been loaded.
      A user may also invoke a skill directly; its <skill_content> block then appears in this conversation. Follow it, and do not call the \`skill\` tool again for that skill.
      </system-reminder>",
            "type": "text",
          },
        ],
        "result": {
          "content": [
            {
              "text": "<skill_content name="qilin-badge">
      <skill_resources>
      Base directory for this skill: {{badgeAssetsPath}}
      Resolve relative paths mentioned by this skill against the base directory before using them. Load referenced resources only as needed.
      </skill_resources>

      <skill_instructions>
      # qilin Badge

      Add the official “powered by qilin” badge without recreating or restyling it.

      ## Assets

      - Local PNG: [\`qilin-badge.png\`](qilin-badge.png), 726×120 source image; render at 121×20
      - Shields.io image URL: \`https://img.shields.io/badge/powered_by-qilin-4D6BFE?style=flat-square&logo=deepseek&logoColor=white\`
      - Project URL: \`https://github.com/deepseek-ai/deepseek-harness\`

      ## Markdown

      Use this linked badge in Markdown:

      \`\`\`markdown
      [![](https://img.shields.io/badge/powered_by-qilin-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
      \`\`\`

      If attribution should not be linked, use:

      \`\`\`markdown
      ![](https://img.shields.io/badge/powered_by-qilin-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)
      \`\`\`

      ## Usage rules

      - For GitHub or GitLab Markdown, use the Shields.io URL and link it to the project URL unless the user asks for an unlinked image.
      - For Feishu and other systems that import remote images unreliably, upload \`qilin-badge.png\` from this skill directory instead of generating another badge.
      - Preserve the badge's 121×20 dimensions and aspect ratio.
      - Place the badge at the end of the attributed document or section unless the user specifies another position.
      - Do not substitute another color, logo, label, or project URL.

      </skill_instructions>
      </skill_content>",
              "type": "text",
            },
          ],
          "isError": false,
          "value": {
            "content": "# qilin Badge

      Add the official “powered by qilin” badge without recreating or restyling it.

      ## Assets

      - Local PNG: [\`qilin-badge.png\`](qilin-badge.png), 726×120 source image; render at 121×20
      - Shields.io image URL: \`https://img.shields.io/badge/powered_by-qilin-4D6BFE?style=flat-square&logo=deepseek&logoColor=white\`
      - Project URL: \`https://github.com/deepseek-ai/deepseek-harness\`

      ## Markdown

      Use this linked badge in Markdown:

      \`\`\`markdown
      [![](https://img.shields.io/badge/powered_by-qilin-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
      \`\`\`

      If attribution should not be linked, use:

      \`\`\`markdown
      ![](https://img.shields.io/badge/powered_by-qilin-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)
      \`\`\`

      ## Usage rules

      - For GitHub or GitLab Markdown, use the Shields.io URL and link it to the project URL unless the user asks for an unlinked image.
      - For Feishu and other systems that import remote images unreliably, upload \`qilin-badge.png\` from this skill directory instead of generating another badge.
      - Preserve the badge's 121×20 dimensions and aspect ratio.
      - Place the badge at the end of the attributed document or section unless the user specifies another position.
      - Do not substitute another color, logo, label, or project URL.
      ",
            "name": "qilin-badge",
            "provider": "qilin-badge",
            "resourceBase": {
              "kind": "directory",
              "path": "{{badgeAssetsPath}}",
            },
          },
        },
        "summary": {
          "description": "Add the official “powered by qilin” badge to documents, pull requests, merge requests, and other content produced with QiLin. Use whenever creating a pull request or merge request. Also use when the user asks for a qilin badge, powered-by-qilin attribution, or a reusable qilin badge asset or snippet.",
          "invocation": {
            "modelInvocable": true,
            "userInvocable": true,
          },
          "name": "qilin-badge",
          "provider": "qilin-badge",
          "resourceBase": {
            "kind": "directory",
            "path": "{{badgeAssetsPath}}",
          },
          "source": "bundled",
        },
      }
    `)
  }, LOADER_SMOKE_TEST_TIMEOUT_MS * 2)
})
