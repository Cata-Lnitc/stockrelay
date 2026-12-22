import { createHmac } from 'node:crypto'
import { z } from 'zod'
import { Fault, hash, requireThat } from './core.ts'

type Requester = typeof fetch
type SmsConfig = {
  secretId: string
  secretKey: string
  region: string
  appId: string
  sign: string
  template: string
  fields: ('code' | 'minutes')[]
}
export type NoticeChannel = {
  template: string
  openid: (loginCode: string) => Promise<string>
  send: (openid: string, stamp: string, info?: { message: string; day: string }) => Promise<void>
}
export type Services = {
  origin?: string
  sendOtp?: (phone: string, code: string, minutes: number) => Promise<void>
  wx?: NoticeChannel
  taskWx?: NoticeChannel
}
function hmac(secret: Buffer | string, data: string) {
  return createHmac('sha256', secret).update(data).digest()
}
// TC3 V3 signs the byte-for-byte body, using the UTC date of this request.
export function signedSms(
  c: SmsConfig,
  phone: string,
  code: string,
  minutes: number,
  time = Math.floor(Date.now() / 1000)
) {
  const values = { code, minutes: String(minutes) }
  const action = 'SendSms',
    type = 'application/json; charset=utf-8',
    host = 'sms.tencentcloudapi.com'
  const payload = JSON.stringify({
    PhoneNumberSet: ['+86' + phone],
    SmsSdkAppId: c.appId,
    SignName: c.sign,
    TemplateId: c.template,
    TemplateParamSet: c.fields.map((k) => values[k])
  })
  const headers = ['content-type:' + type, 'host:' + host, 'x-tc-action:' + action.toLowerCase(), ''].join(
    '\n'
  )
  const signed = 'content-type;host;x-tc-action'
  const canonical = ['POST', '/', '', headers, signed, hash(payload)].join('\n')
  const date = new Date(time * 1000).toISOString().slice(0, 10),
    scope = date + '/sms/tc3_request'
  const source = ['TC3-HMAC-SHA256', String(time), scope, hash(canonical)].join('\n')
  const signature = hmac(
    hmac(hmac(hmac('TC3' + c.secretKey, date), 'sms'), 'tc3_request'),
    source
  ).toString('hex')
  return {
    url: 'https://' + host + '/',
    body: payload,
    headers: {
      'Content-Type': type,
      'X-TC-Action': action,
      'X-TC-Region': c.region,
      'X-TC-Version': '2021-01-11',
      'X-TC-Timestamp': String(time),
      Authorization:
        'TC3-HMAC-SHA256 Credential=' +
        c.secretId +
        '/' +
        scope +
        ', SignedHeaders=' +
        signed +
        ', Signature=' +
        signature
    }
  }
}
async function request(fetcher: Requester, url: string, body?: string, headers?: Record<string, string>) {
  try {
    const res = await fetcher(url, {
      method: body ? 'POST' : 'GET',
      headers: headers || (body ? { 'Content-Type': 'application/json' } : {}),
      body,
      signal: AbortSignal.timeout(7000),
      redirect: 'error'
    })
    if (!res.ok) throw Error()
    return (await res.json()) as any
  } catch {
    throw new Fault('外部服务响应异常，请稍后重试', 502)
  }
}
const wxFlow = z
  .object({
    appId: z.string().regex(/^wx[a-z0-9]{16}$/i),
    secret: z.string().min(16),
    template: z.string().min(5).max(150),
    data: z.record(z.string().regex(/^[a-z_]+\d+$/), z.string().min(1).max(100)),
    state: z.enum(['developer', 'trial', 'formal'])
  })
  .strict()
function wechat(c: z.infer<typeof wxFlow>, fetcher: Requester): NoticeChannel {
  let token = '',
    expires = 0
  async function getToken() {
    if (token && expires > Date.now()) return token
    const r = await request(
      fetcher,
      'https://api.weixin.qq.com/cgi-bin/stable_token',
      JSON.stringify({
        grant_type: 'client_credential',
        appid: c.appId,
        secret: c.secret,
        force_refresh: false
      })
    )
    requireThat(r.access_token && r.expires_in, '获取订阅凭据失败', 502)
    token = r.access_token
    expires = Date.now() + Math.max(0, Number(r.expires_in) - 300) * 1000
    return token
  }
  return {
    template: c.template,
    async openid(code: string) {
      const q = new URLSearchParams({
        appid: c.appId,
        secret: c.secret,
        js_code: code,
        grant_type: 'authorization_code'
      })
      const r = await request(fetcher, 'https://api.weixin.qq.com/sns/jscode2session?' + q)
      requireThat(typeof r.openid === 'string' && r.openid.length > 5, '无法核实微信身份，请重试', 409)
      return r.openid
    },
    async send(openid, stamp, info) {
      const data = Object.fromEntries(
        Object.entries(c.data).map(([key, value]) => [
          key,
          {
            value: value
              .replaceAll('{stamp}', stamp)
              .replaceAll('{task}', info?.message || '')
              .replaceAll('{day}', info?.day || '')
              .replaceAll('{date}', stamp.slice(0, 10))
              .replaceAll('{time}', stamp.slice(11))
          }
        ])
      )
      const token = await getToken()
      const r = await request(
        fetcher,
        'https://api.weixin.qq.com/cgi-bin/message/subscribe/send?access_token=' +
          encodeURIComponent(token),
        JSON.stringify({
          touser: openid,
          template_id: c.template,
          lang: 'zh_CN',
          page: info ? 'pages/home/index?inbox=tasks' : 'pages/home/index',
          miniprogram_state: c.state,
          data
        })
      )
      requireThat(r.errcode === 0, '订阅消息未被平台接受', 422)
    }
  }
}
export function companyServices(env: NodeJS.ProcessEnv, fetcher: Requester = fetch): Services {
  const read = (key: string) => z.string().trim().min(1).parse(env[key])
  const origin = new URL(read('PUBLIC_ORIGIN'))
  if (
    origin.protocol !== 'https:' ||
    origin.pathname !== '/' ||
    origin.search ||
    origin.hash ||
    origin.username ||
    origin.password
  )
    throw Error('PUBLIC_ORIGIN 需要 HTTPS 根域名')
  const sms: SmsConfig = {
    secretId: read('SMS_SECRET_ID'),
    secretKey: read('SMS_SECRET_KEY'),
    region: read('SMS_REGION'),
    appId: read('SMS_APP_ID'),
    sign: read('SMS_SIGN'),
    template: read('SMS_TEMPLATE'),
    fields: z
      .array(z.enum(['code', 'minutes']))
      .min(1)
      .max(5)
      .parse(
        read('SMS_PARAMETERS')
          .split(',')
          .map((s) => s.trim())
      )
  }
  if (!sms.fields.includes('code')) throw Error('短信模板必须包含验证码')
  const services: Services = {
    origin: origin.origin,
    async sendOtp(phone, code, minutes) {
      const req = signedSms(sms, phone, code, minutes)
      const response = await request(fetcher, req.url, req.body, req.headers)
      const sent = response?.Response?.SendStatusSet
      requireThat(sent?.length === 1 && sent[0].Code === 'Ok', '验证码未发出，请稍后重试或联系组长', 502)
    }
  }
  if (env.WX_SUBSCRIBE_ENABLED === 'true') {
    const cfg = wxFlow.parse({
      appId: read('WECHAT_APP_ID'),
      secret: read('WECHAT_SECRET'),
      template: read('WECHAT_TEMPLATE_ID'),
      data: JSON.parse(read('WECHAT_FIELDS_JSON')),
      state: read('WECHAT_RELEASE')
    })
    if (!Object.keys(cfg.data).length) throw Error('请按已获批的模板配置提醒字段')
    services.wx = wechat(cfg, fetcher)
  }
  if (env.WX_TASK_SUBSCRIBE_ENABLED === 'true') {
    const cfg = wxFlow.parse({
      appId: read('WECHAT_APP_ID'),
      secret: read('WECHAT_SECRET'),
      template: read('WECHAT_TASK_TEMPLATE_ID'),
      data: JSON.parse(read('WECHAT_TASK_FIELDS_JSON')),
      state: read('WECHAT_RELEASE')
    })
    if (!Object.keys(cfg.data).length || cfg.template === services.wx?.template)
      throw Error('请为任务通知单独配置有效的订阅模板')
    services.taskWx = wechat(cfg, fetcher)
  }
  return services
}
