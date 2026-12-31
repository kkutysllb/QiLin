/** Which localized copy each stable failure code receives. */
import { makeTranslate } from '@qilin-agent/client-test-runtime'
import { describe, expect, it } from 'vitest'
import { FAILURE_RULES, failureCopy } from '../src/client/chat/failure-copy.ts'
import { en, zh } from '../src/client/locale.ts'

const inChinese = makeTranslate(zh)

describe('failure copy', () => {
  it('states the cause and the next step', () => {
    expect(failureCopy('MISSING_CREDENTIAL', 'llm-deepseek: no API key', inChinese)).toEqual({
      cause: '尚未配置 API 密钥',
      message: '尚未配置 API 密钥，请在「设置 → 模型」中添加，或改选其他可用模型',
    })
    expect(failureCopy('RATE_LIMIT', '429 slow down', makeTranslate(en))).toEqual({
      cause: 'Too many requests',
      message: 'Too many requests. Wait a moment, then try again.',
      diagnostic: '429 slow down',
    })
  })

  it('points a signed-in user at the address, because the account sign-in is sent to one origin only', () => {
    expect(failureCopy('ACCOUNT_SIGN_IN_REQUIRED', 'Sign in to DeepSeek', inChinese)).toEqual({
      cause: '需要登录 DeepSeek 账号',
      message: '需要登录 DeepSeek 账号，请登录后重新发送；如已登录，请检查 API 地址',
    })
  })

  it('keeps the HTTP status of an unclassified provider answer', () => {
    expect(failureCopy('HTTP_404', 'not here', inChinese)).toEqual({
      cause: '模型服务拒绝了请求（HTTP 404）',
      message: '模型服务拒绝了请求（HTTP 404），请检查 API 地址和模型',
      diagnostic: 'not here',
    })
  })

  it.each([undefined, 'PLUGIN_EXPLODED', 'constructor'])('reads code %s as an internal error with its diagnostic', (code) => {
    expect(failureCopy(code, 'plugin exploded', inChinese)).toEqual({
      cause: 'QiLin 内部出错',
      message: 'QiLin 内部出错，请重新发送；多次出现时，请反馈并附上详情',
      diagnostic: 'plugin exploded',
    })
  })

  it.each(['AUTH', 'ACCOUNT_TOKEN_INVALID'])('never offers the text of a rejected credential for %s', (code) => {
    expect(failureCopy(code, 'bad key sk-secret', inChinese)).not.toHaveProperty('diagnostic')
  })

  it('omits an empty diagnostic', () => {
    expect(failureCopy('SERVER', '', inChinese)).not.toHaveProperty('diagnostic')
  })

  it.each(Object.entries({ zh, en }))('fills the HTTP status and joins the next step in %s', (_locale, dictionary) => {
    const { cause, message } = failureCopy('HTTP_404', '', makeTranslate(dictionary))
    expect(cause).toContain('HTTP 404')
    expect(message).toContain(cause)
    expect(message).toContain(dictionary['message.failureAction.checkAddressAndModel'])
  })

  it.each(Object.entries({ zh, en }))('never names the Continue button in %s', (_locale, dictionary) => {
    const t = makeTranslate(dictionary)
    expect([...FAILURE_RULES.keys()].filter(code => failureCopy(code, '', t).message.includes('\u25B6'))).toEqual([])
  })
})
