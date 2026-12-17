/** The official connectors the Connectors tab offers, in display order. */

/** Dictionary prefix of one connector's title and description: its package name without the scope prefix. */
export type ConnectorId = 'feishu' | 'wecom' | 'dingtalk' | 'tencent-meeting' | 'notion' | 'tencent-docs' | 'linear'

/** One official connector bundle. */
export interface Connector {
  /** Dictionary prefix of its title and description. */
  readonly id: ConnectorId
  /** npm package name of its bundle, released with DSH at the same version. */
  readonly packageName: string
}

/** Every official connector, in display order. */
export const CONNECTORS: readonly Connector[] = [
  { id: 'feishu', packageName: '@qilin-agent/feishu' },
  { id: 'wecom', packageName: '@qilin-agent/wecom' },
  { id: 'dingtalk', packageName: '@qilin-agent/dingtalk' },
  { id: 'tencent-meeting', packageName: '@qilin-agent/tencent-meeting' },
  { id: 'notion', packageName: '@qilin-agent/notion' },
  { id: 'tencent-docs', packageName: '@qilin-agent/tencent-docs' },
  { id: 'linear', packageName: '@qilin-agent/linear' },
]
