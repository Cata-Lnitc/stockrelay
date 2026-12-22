<script setup lang="ts">
import { onMounted, onUnmounted, ref, computed } from 'vue'
import { api, state, execute, refreshUser, error, ok } from '../work'
import UiIcon from './Icon.vue'

const team = ref('')
const phone = ref('')
const code = ref('')
const ready = ref(false)
const loading = ref(false)
const local = ref(false)
const wait = ref(0)
const baseValid = computed(() => team.value.trim().length > 0 && /^1\d{10}$/.test(phone.value.trim()))
let timer: ReturnType<typeof setInterval>

async function load() {
  if (loading.value) return
  loading.value = true
  state.error = ''
  try {
    const options = await api('/auth/options')
    local.value = Boolean(options.local)
    ready.value = true
  } catch (e) { error(e) }
  finally { loading.value = false }
}
onMounted(load)
onUnmounted(() => clearInterval(timer))
function credentials() {
  return { team: team.value.trim(), phone: phone.value.trim() }
}
function send() {
  if (!ready.value || state.saving || wait.value || !baseValid.value) return
  execute(async () => {
    const result = await api('/auth/code', credentials())
    code.value = ''
    ok(local.value ? '请在本机服务终端查看验证码' : '请查收验证码')
    wait.value = result.wait
    clearInterval(timer)
    timer = setInterval(() => {
      if (--wait.value <= 0) clearInterval(timer)
    }, 1000)
  })
}
function login() {
  if (!ready.value || state.saving || !baseValid.value || !/^\d{6}$/.test(code.value.trim())) return
  execute(async () => {
    const result = await api('/auth/verify', { ...credentials(), code: code.value.trim() })
    code.value = ''
    await refreshUser(result.token)
  })
}
</script>
<template>
  <view class="welcome">
    <view class="cover">
      <view class="row gap-10 brand"><UiIcon name="package" tone="g" :size="30" />StockRelay</view>
      <view class="statement">从安排配送，<br />到签收核存。</view>
      <view class="intro">团队共用一本库存记录，按实送数量更新。</view>
      <view class="steps">
        <view><UiIcon name="clipboard-text" tone="w" :size="22" />派单</view>
        <view class="track" />
        <view><UiIcon name="truck" tone="w" :size="22" />送达</view>
        <view class="track" />
        <view><UiIcon name="check" tone="w" :size="22" />核存</view>
      </view>
    </view>
    <view class="access">
      <view class="form stack gap-16">
        <view class="kicker">STOCKRELAY　/　WORKSPACE</view>
        <view class="title">登录工作区</view>
        <view v-if="loading" class="meta">正在连接服务…</view>
        <button v-else-if="!ready" class="btn" @click="load">重新连接</button>
        <template v-else>
          <view class="hint">{{ local ? '本机开发模式。请使用自拟登录编号，验证码仅显示在启动服务的终端。' : '使用管理员已邀请的手机号登录。' }}</view>
          <label><text>工作区编号</text>
            <input class="input" v-model="team" :maxlength="32" :disabled="state.saving" placeholder="输入工作区编号" />
          </label>
          <label><text>{{ local ? '登录编号' : '手机号' }}</text>
            <input class="input" v-model="phone" type="number" :maxlength="11" :disabled="state.saving" :placeholder="local ? '以 1 开头的 11 位编号' : '输入受邀手机号'" />
          </label>
          <label><text>验证码</text>
            <view class="row gap-8">
              <input v-model="code" class="input grow" type="number" :maxlength="6" placeholder="6 位数字" :disabled="state.saving" @confirm="login" />
              <button class="btn" :disabled="state.saving || wait > 0 || !baseValid" @click="send">{{ wait ? wait + ' 秒' : '获取验证码' }}</button>
            </view>
          </label>
          <button class="btn primary wide" :disabled="state.saving || !baseValid || code.length !== 6" @click="login">验证并登录</button>
        </template>
        <view v-if="state.error" class="alert bad" role="alert">{{ state.error }}</view>
      </view>
    </view>
  </view>
</template>
<style scoped>
.welcome { display:flex; min-height:100vh; background:#f8faf8; }
.cover { display:flex; flex:1; flex-direction:column; background:#0d4036; color:#fff; padding:6vw; justify-content:center; }
.brand { font-size:27px; font-weight:700; letter-spacing:-.6px; }
.statement { font-size:clamp(34px,4.7vw,76px); font-weight:700; line-height:1.32; margin:9vh 0 20px; }
.intro { font-size:16px; line-height:1.6; color:#cce4da; }
.steps { display:flex; align-items:center; gap:16px; margin-top:9vh; max-width:430px; }
.steps view { display:flex; flex-direction:column; align-items:center; gap:7px; }
.track { flex:1; height:1px; background:#83b7a5; }
.access { flex:1; display:flex; align-items:center; justify-content:center; padding:44px 6vw; }
.form { width:100%; max-width:392px; }
.title { font-size:28px; font-weight:700; }
.kicker { font-size:11px; color:#28725f; font-weight:700; letter-spacing:1.8px; }
.form label { display:block; font-size:14px; font-weight:600; }
.form label>text { display:block; margin-bottom:7px; }
.form .input { min-width:0; font-weight:400; }
@media(max-width:760px){
  .welcome { display:block; }
  .cover { padding:32px 24px 29px; }
  .statement,.steps,.kicker { display:none; }
  .intro { margin-top:12px; font-size:14px; }
  .access { padding:26px 22px 40px; }
  .title { font-size:23px; }
}
</style>
