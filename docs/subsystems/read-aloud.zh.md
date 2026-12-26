# 朗读

[English](read-aloud.md) | 中文

实验性朗读把一条已完成的助手回复读出来。它有三个角色：[Service Definition](../../packages/experimental/text-to-speech/README.zh.md) 把文本路由到指定语音合成 Provider，[DeepSeek Provider](../../packages/experimental/text-to-speech-deepseek/README.zh.md) 以配置的 API Key 调用云端接口，[Remote 消费方](../../packages/experimental/read-aloud/README.zh.md) 为浏览器规划并合成回复。可选的 [Bundle](../../packages/experimental/read-aloud-bundle/README.zh.md) 把它们与[消息按钮](../../packages/experimental/client-ui-read-aloud/README.zh.md)组合在一起。

## 语音合成 Provider

`SynthesisProviderId` 以品牌化类型标识注册身份。`SynthesisProviderInfo` 携带显示名称、`host-local` 或 `cloud` 位置、Provider 的 16 位单声道 PCM 采样率、`maxCharacters`（单次调用接受的最长文本）以及 `voices`（Provider 使用的音色 id 列表）。`SynthesisRequest` 持有文本和可选音色；`resolve()` 应用配置的 Provider 与保存的音色，返回捕获该 Provider 实例与音色的 `SynthesisSpec`。缺少 Provider 与超长文本都显式失败，没有任何回退会把文本送别处。

`SynthesisProvider.synthesize()` 接收完整的 `SynthesisInput` 与 `AbortSignal`，以异步可迭代返回音频，其分块可以在字节流任意位置切开。Provider 通过带 `SynthesisFailureCode` 的 `SpeechSynthesisError` 报告已分类失败。`SynthesisAvailability` 为 `ready`、带原因的 `unavailable` 或带 Host 诊断的 `failed`；`SynthesisSnapshot` 把每个 Provider 的可用状态与配置的 id 配对。撤销注册会中止其流，只等待在途的 Provider 调用结束。

## 节奏控制

合成接口按提交的每个字符计费，而且合成远快于人声朗读，所以朗读从不提交听者尚未听到的文本。`ReadingPlan` 把回复的各段列为朗读文本的 `ReadingSegment` 区间，每段按 `segmentSeconds` 估算语音时长，并在句子结尾收段。一个 `SegmentRequest` 合成一段。客户端在持有的音频剩余播放时长不超过 `dispatchBelowMs` 时请求下一段，停止朗读会取消在途请求。因此提前停止只需为已请求的段付费，其后的段不产生费用。

## 音色

Provider 列出它的音色，第一个是默认音色。`SynthesisSelectionPatch` 把一个音色保存进注册表的 profile 条目，`SynthesisProviderView` 报告实际生效的音色：Provider 仍提供保存的音色时用它，否则用默认音色。合成接口从文本自动检测语言，也没有语速选择，所以两者都不是可选项。

配置的 Provider 已注册时，`ReadAloudStatus` 携带 `SynthesisFacts`：音色列表、保存的音色和采样率。Bundle 详情据此列出音色并保存 `VoiceSelection`。`ReadingPlan` 在生成时固定音色，每个 `SegmentRequest` 都重复它，所以一次朗读只用一个音色，之后的选择作用于下一次朗读。`SampleRequest` 用一个音色朗读 Host 固定的一句话，听者无需朗读一条回复即可比较音色。

## 浏览器与 Host 的所有权

Host 拥有文本与凭据。`ReadingTarget` 指明 Session 与消息；Host 在已存储的 Session 日志中找到该助手消息，把其 Markdown 化为朗读文本并分段。客户端收到的只有区间和 base64 PCM 的 `AudioFrame`，不是文本；Host 只接受确实是所指消息某一段的区间。控制器不在调用之间保存朗读状态。

浏览器拥有播放与节奏。每次朗读使用一个 `AudioContext`，帧首尾相接播放，其时钟决定下一段何时到期。同一时刻只有一次朗读；离开 Session 会停止其朗读。朗读不追加 Session 事件，也不改变模型输入。

`ReadAloudStatus` 报告朗读能否开始。只有状态为 `ready` 且当前 Peer 可以调用朗读方法（这些方法以各自的 Session 作为访问资源）时，消息按钮才会出现。

## 失败

某一段失败时，朗读在已收到的音频播放完之后结束。客户端在 toast 中显示失败类别。对于可以重试的失败，再次点击同一回复会从失败的那一段继续，已经听过的音频不会重复合成。配置变化后不再是消息某一段的区间，或 Provider 不再提供的音色，会以 `readAloud/stale-plan` 拒绝。

<!-- BEGIN GENERATED kylin-surface (gen-kylin-catalog.ts) — do not edit between markers -->

<a id="kylin-surface"></a>

## Cordis API

Generated from source by `scripts/gen-kylin-catalog.ts` (verified fresh by `pnpm run verify-kylin-catalog` in doc-sync; regenerate with `pnpm run gen-kylin-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../kylin-primer.zh.md#dispatch-modes), and the framework-inherited `ctx` API lives in [kylin-api/inherited.md](../kylin-api/inherited.md).

<a id="ctxreadaloud--readaloudcontroller"></a>

### `ctx.readAloud` — `ReadAloudController`

Read-aloud calls never activate, read from, or submit to an Agent, and append no Session event.

```ts cordis-catalog
/**
 * Follow whether a reading can start and which voices exist, so the Client offers the action only while it can and
 * shows the saved voice.
 * @param signal - Client observation lifetime.
 * @returns the current status, then each change of it.
 */
@Remote({ mode: 'stream' }) async *follow(signal: AbortSignal): AsyncIterable<ReadAloudStatus>

/**
 * Save the voice that readings started afterwards use.
 * @param selection - one of the voices `follow()` reports.
 */
@Remote async configure(selection: VoiceSelection): Promise<void>

/**
 * Locate one finalized assistant message and cut its readable text into segments.
 * @param target - Session and message to read.
 * @param signal - Client cancellation.
 * @returns the message's log position, its segments, the voice, and the pacing and audio facts; no text leaves the Host.
 */
@Remote({ resources: { session: target => target.sessionId } }) async plan(target: ReadingTarget, signal: AbortSignal): Promise<ReadingPlan>

/**
 * Synthesize one planned segment in the plan's voice. The range must be a segment of the message under the current
 * configuration, so a Client cannot have other text spoken.
 * @param request - message position, one segment of its plan, and the plan's voice.
 * @param signal - Client cancellation; it ends the provider request.
 * @returns frames of whole PCM samples in playback order.
 */
@Remote({ mode: 'stream', resources: { session: request => request.sessionId } }) async *synthesize(request: SegmentRequest, signal: AbortSignal): AsyncIterable<AudioFrame>

/**
 * Speak the Host's sample sentence in one voice, so a listener can choose between voices.
 * @param request - voice to hear and the language of the sentence.
 * @param signal - Client cancellation; it ends the provider request.
 * @returns frames of whole PCM samples in playback order, at `SynthesisFacts.sampleRate`.
 */
@Remote({ mode: 'stream' }) async *sample(request: SampleRequest, signal: AbortSignal): AsyncIterable<AudioFrame>
```

Source: [`packages/experimental/read-aloud/src/index.ts`](../../packages/experimental/read-aloud/src/index.ts)

<a id="ctxtexttospeech--texttospeech"></a>

### `ctx.textToSpeech` — `TextToSpeech`

Registry shared by all synthesis consumers in one Host composition.

```ts cordis-catalog
/**
 * Register one synthesizer; a duplicate id fails without replacing the original.
 * @param provider - synthesizer owned by the contributing fiber.
 * @returns idempotent disposer which rejects later pulls, cancels, and joins provider calls in flight.
 */
register(provider: SynthesisProvider): () => Promise<void>

/**
 * Read provider availability, the configured selection, and the voice preference together.
 * @returns one detached complete observation.
 */
snapshot(): SynthesisSnapshot

/**
 * Persist the voice preference into this plugin's profile entry. The configured provider must be registered and
 * offer the voice.
 * @param patch - voice that later syntheses use when they name none.
 * @returns after the profile write and the live update it applies.
 */
async configure(patch: SynthesisSelectionPatch): Promise<void>

/**
 * Observe complete snapshots; an observer that falls behind receives only the latest one.
 * @param caller - observer lifetime.
 * @returns an initial snapshot followed by one per change, ending when the observer or the service stops.
 */
async *follow(caller: AbortSignal): AsyncIterable<SynthesisSnapshot>

/**
 * Apply the configured provider and the voice preference, and capture both. A missing provider, a text over the
 * provider's limit, and a named voice the provider does not offer fail explicitly.
 * @param request - complete text to speak and optionally its voice.
 * @returns provider-pinned input for synthesize().
 */
resolve(request: SynthesisRequest): SynthesisSpec

/**
 * Speak through exactly the resolved provider; no fallback sends text elsewhere. A stream nobody pulls holds no
 * provider call: withdrawal aborts the provider's signal and joins only calls in flight.
 * @param spec - resolved input; a withdrawn or replaced registration is rejected.
 * @param signal - caller cancellation.
 * @returns the provider's audio; pulls after cancellation or withdrawal reject.
 */
synthesize(spec: SynthesisSpec, signal: AbortSignal): AsyncIterable<Uint8Array>
```

Source: [`packages/experimental/text-to-speech/src/index.ts`](../../packages/experimental/text-to-speech/src/index.ts)
<!-- END GENERATED kylin-surface -->
