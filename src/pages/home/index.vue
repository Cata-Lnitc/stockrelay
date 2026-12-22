<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { onLoad, onBackPress, onResize, onShow, onHide } from '@dcloudio/uni-app'
import {
  state as s,
  can,
  nav,
  goBack,
  error,
  api,
  refreshUser,
  logout,
  fmtDay,
  weekday,
  today,
  confirm
} from '../../work'
import UiIcon from '../../components/Icon.vue'
import SignIn from '../../components/SignIn.vue'
import Directory from '../../components/Directory.vue'
import Profile from '../../components/Profile.vue'
import MemberForm from '../../components/MemberForm.vue'
import { upgradeDrafts } from '../../posting'
import Ledger from '../../components/Ledger.vue'
import TaskCenter from '../../components/TaskCenter.vue'
import Delivery from '../../components/Delivery.vue'
import Roster from '../../components/Roster.vue'
import Daybook from '../../components/Daybook.vue'
import Settings from '../../components/Settings.vue'
const items = [
  { key: 'members', name: '会员档案', short: '会员', icon: 'address-book', auth: 'member.read' },
  { key: 'roster', name: '邀约安排', short: '邀约', icon: 'users-three', auth: 'roster.read' },
  { key: 'report', name: '配送日报', short: '日报', icon: 'clipboard-text', auth: 'report.read' },
  { key: 'tasks', name: '我的任务', short: '任务', icon: 'calendar-check', auth: 'task.read' },
  { key: 'settings', name: '工作设置', short: '我的', icon: 'gear-six', auth: '' }
]
const names: Record<string, string> = {
  delivery: '配送任务',
  view: '会员详情',
  new: '新增会员',
  edit: '编辑资料',
  entry: '登记业务',
  done: '登记完成'
}
const options = computed(() => items.filter((i) => !i.auth || can(i.auth)))
const main = computed(() => options.value.some((i) => i.key === s.page))
const title = computed(() =>
  s.page === 'delivery'
    ? ({ new: '安排配送', edit: '调整配送', receive: '确认配送' } as Record<string, string>)[
        s.dispatch.mode
      ]
    : names[s.page] || options.value.find((i) => i.key === s.page)?.name
)
const current = computed(() => (main.value ? s.page : s.previous))
const ready = ref(false)
const disconnected = ref(false)
const syncing = ref(false)
function showInbox() {
  if (s.saving) return
  s.taskMode = 'notices'
  s.taskDay = ''
  nav('tasks')
}
watch(
  () => s.session,
  () => {
    disconnected.value = false
  }
)
function resize(w: number) {
  // #ifdef H5
  const desktop = w >= 1000
  if (!desktop && s.desktop && s.page === 'members') {
    s.detail = null
    s.opened = ''
  }
  if (desktop && s.page === 'view' && s.previous === 'members') s.page = 'members'
  s.desktop = desktop
  // #endif
}
onResize((e: any) => resize(e.size.windowWidth))
function size() {
  const win = uni.getSystemInfoSync()
  resize(win.windowWidth)
  // #ifdef APP-PLUS
  s.safeTop = Number(win.statusBarHeight || 0)
  // #endif
  // #ifdef MP-WEIXIN
  const capsule = uni.getMenuButtonBoundingClientRect()
  s.safeTop = Number(win.statusBarHeight || 0)
  s.navRight = Number(win.windowWidth - capsule.left + 8)
  // #endif
}
async function back() {
  if (s.saving) return
  if (
    ['edit', 'new', 'entry', 'delivery'].includes(s.page) &&
    !(s.page === 'delivery' && s.dispatch.settled) &&
    !(await confirm(
      '离开编辑？',
      s.page === 'entry' ? '已填写的配送草稿保留在本机，尚未提交。' : '未保存的改动将丢失。',
      '离开'
    ))
  )
    return
  goBack()
}
async function change(key: string) {
  if (
    !main.value &&
    ['edit', 'new', 'entry', 'delivery'].includes(s.page) &&
    !(s.page === 'delivery' && s.dispatch.settled) &&
    !(await confirm(
      '离开编辑？',
      s.page === 'entry' ? '当前草稿尚未提交。' : '未保存的改动将丢失。',
      '离开'
    ))
  )
    return
  nav(key)
}
onBackPress(() => {
  if (s.token && !main.value) {
    back()
    return true
  }
  return false
})
let timer: ReturnType<typeof setInterval>
let visible = true,
  checking = false
function viewedMember() {
  return (s.page === 'view' || (s.desktop && s.page === 'members')) && s.detail?.member.id === s.opened
    ? s.opened
    : ''
}
async function sync() {
  if (!s.token || s.boot || !s.me.id || checking || !visible) return
  const session = s.session
  const member = viewedMember()
  checking = true
  syncing.value = true
  try {
    const pulse = await api('/pulse' + (member ? '?member=' + encodeURIComponent(member) : ''))
    if (session !== s.session || !visible) return
    disconnected.value = false
    s.taskUnread = pulse.taskUnread || 0
    if (s.me.owner) s.notice = !!pulse.notice && !pulse.notice.seen
    if (s.page === 'tasks' && can('task.read') && !s.saving && pulse.taskStamp !== s.taskStamp) s.refresh++
    if (s.page === 'report' && !s.saving && pulse.taskStamp && pulse.taskStamp !== s.taskStamp) {
      s.taskStamp = pulse.taskStamp
      s.refresh++
    }
    if (pulse.rev !== s.me.configRev || pulse.areaRev !== s.me.areaRev || pulse.now !== s.me.now) {
      if (['edit', 'entry', 'new', 'delivery'].includes(s.page)) {
        s.error = '小组规则或日期已更新，请核对草稿并返回重新加载。'
      } else {
        if (pulse.now !== s.me.now) {
          s.taskDay = ''
          s.rosterDay = ''
          s.reportDay = ''
        }
        await refreshUser()
        s.rosterCat = ''
        s.rosterSku = ''
        s.rosterFilter = ''
        s.rosterPage = 1
        nav('members')
      }
    } else if (
      member &&
      !s.saving &&
      viewedMember() === member &&
      (pulse.watchedRev !== s.detail?.member.rev ||
        (pulse.watchedDelivery || '') !== (s.detail?.deliveryStamp || ''))
    ) {
      if (pulse.watchedRev == null) {
        nav('members')
        return
      }
      const fresh = await api('/members/' + encodeURIComponent(member))
      // Never replace edits or a newly selected member with a late background reply.
      if (
        session === s.session &&
        visible &&
        !s.saving &&
        viewedMember() === member &&
        (fresh.member.rev > (s.detail?.member.rev || 0) ||
          (fresh.member.rev === s.detail?.member.rev &&
            (fresh.deliveryStamp || '') !== (s.detail?.deliveryStamp || '')))
      )
        s.detail = fresh
    }
  } catch (e) {
    if (s.token && session === s.session) disconnected.value = true
  } finally {
    checking = false
    syncing.value = false
  }
}
function resume() {
  clearInterval(timer)
  const seconds = s.me.workflow.foregroundSeconds
  if (visible && ready.value && seconds) timer = setInterval(sync, seconds * 1000)
}
watch(
  () => s.me.id,
  () => upgradeDrafts(s.me, s.me.config?.operations),
  { immediate: true }
)
watch(() => s.me.workflow.foregroundSeconds, resume)
onLoad((params) => {
  if (params?.inbox === 'tasks') s.taskLanding = true
})
onShow(() => {
  visible = true
  if (ready.value) {
    resume()
    sync()
  }
})
function pause() {
  visible = false
  clearInterval(timer)
}
onHide(pause)
onUnmounted(pause)
onMounted(async () => {
  size()
  try {
    if (s.token) await refreshUser()
  } catch (e) {
    error(e)
  } finally {
    s.boot = false
    ready.value = true
    resume()
    sync()
  }
})
async function leave() {
  if (await confirm('退出当前账号？', '退出后需要重新登录。', '退出'))
    try {
      await logout()
    } catch (e) {
      error(e)
    }
}
</script>
<template>
  <view class="viewport" :style="{ paddingTop: s.safeTop + 'px' }">
    <view v-if="s.boot" class="empty"><text class="bold">正在载入工作台…</text></view>
    <SignIn v-else-if="!s.me.id" />
    <view v-else class="shell" :class="{ desktop: s.desktop, compact: !s.desktop }">
      <view v-if="s.desktop" class="rail">
        <view class="tiny-brand">
          <UiIcon name="package" tone="g" :size="29" />
          <text>StockRelay</text>
        </view>
        <view class="rail-group">
          <text>{{ s.me.teamName }}</text>
          <text class="team-code">{{ s.me.team }}</text>
        </view>
        <view class="rail-menu">
          <button
            v-for="item in options"
            :key="item.key"
            :class="{ picked: current === item.key }"
            @click="change(item.key)"
          >
            <UiIcon :name="item.icon" tone="w" :size="21" />
            <text class="grow">{{ item.name }}</text>
            <view
              v-if="(s.notice && item.key === 'roster') || (s.taskUnread > 0 && item.key === 'tasks')"
              class="dot"
            />
          </button>
        </view>
        <view class="grow" />
        <view v-if="s.me.demo" class="trial-block">
          <text class="bold">本机工作区</text>
          <view class="mt-6">请使用自拟内容，勿录入个人资料。</view>
        </view>
        <view class="row gap-10 rail-profile">
          <view class="avatar">{{ s.me.name.slice(0, 1) }}</view>
          <view class="grow">
            <view class="bold">{{ s.me.name }}</view>
            <text class="team-code">{{ s.me.roleName }}</text>
          </view>
          <button class="sign-out" aria-label="退出" @click="leave">
            <UiIcon name="sign-out" tone="w" :size="21" />
          </button>
        </view>
      </view>
      <view class="app-main" :class="{ tabbed: main }">
        <view class="topline" :style="{ paddingRight: s.navRight ? s.navRight + 'px' : '' }">
          <button v-if="!main" class="back-control" aria-label="返回" @click="back">
            <UiIcon name="arrow-left" :size="23" />
          </button>
          <view v-if="main && !s.desktop" class="mobile-logo"><UiIcon name="plant" :size="26" /></view>
          <view class="top-title">{{ title }}</view>
          <view class="grow" />
          <view v-if="s.desktop" class="row gap-10 meta">
            <UiIcon name="calendar-blank" tone="m" :size="17" />
            {{ fmtDay(today()) }}　{{ weekday(today()) }}
          </view>
          <button v-else-if="main" class="header-role" @click="change('settings')">
            {{
              s.me.teamName + ' · ' + (s.me.personal ? s.me.name : s.me.roleName)
            }}
          </button>
          <view v-if="main && s.me.demo && !s.desktop && !s.navRight" class="pill gold">
            本机
          </view>
          <button v-if="s.me.owner && main" class="bell" aria-label="晚会提醒" @click="change('roster')">
            <UiIcon name="bell" :size="21" />
            <view v-if="s.notice" class="dot" />
          </button>
        </view>
        <view class="inside">
          <view v-if="disconnected" class="alert row between gap-8 mb-12">
            <text>同步暂时中断，当前显示上次数据。</text>
            <button class="link" @click="sync" :disabled="syncing">
              {{ syncing ? '重连中…' : '重新连接' }}
            </button>
          </view>
          <button
            v-if="main && s.page === 'members' && s.taskUnread > 0 && can('task.read')"
            class="incoming-task full row between mb-12"
            @click="showInbox"
          >
            <view class="row gap-8">
              <UiIcon name="bell" :size="19" />
              <text class="bold">有 {{ s.taskUnread }} 条任务提醒</text>
            </view>
            <text>去查看 ›</text>
          </button>
          <button
            v-if="main && s.notice && s.me.owner && s.page !== 'roster'"
            class="hint full row between mb-12"
            @click="change('roster')"
          >
            <text>晚会提醒 · 次日名单待复核</text>
            <UiIcon name="caret-right" :size="17" />
          </button>
          <view v-if="s.error" class="alert bad row between gap-10">
            <text>{{ s.error }}</text>
            <button aria-label="关闭" @click="s.error = ''"><UiIcon name="x" tone="r" :size="17" /></button>
          </view>
          <Directory v-if="s.page === 'members'" />
          <Profile v-else-if="s.page === 'view' && s.detail" />
          <MemberForm v-else-if="s.page === 'edit' || s.page === 'new'" />
          <Ledger v-else-if="s.page === 'entry' || s.page === 'done'" />
          <Roster v-else-if="s.page === 'roster' && can('roster.read')" />
          <TaskCenter v-else-if="s.page === 'tasks' && can('task.read')" />
          <Delivery v-else-if="s.page === 'delivery' && can('delivery.assign')" />
          <Daybook v-else-if="s.page === 'report' && can('report.read')" />
          <Settings v-else-if="s.page === 'settings'" />
          <view v-else class="empty">
            <button class="btn" @click="nav('members')">返回会员档案</button>
          </view>
        </view>
      </view>
      <view v-if="!s.desktop && main" class="bottom-nav">
        <button
          v-for="item in options"
          :key="item.key"
          :class="{ picked: s.page === item.key }"
          @click="change(item.key)"
        >
          <UiIcon :name="item.icon" :tone="item.key === s.page ? '' : 'm'" :size="23" />
          <text>{{ item.short }}</text>
          <view
            v-if="(s.notice && item.key === 'roster') || (s.taskUnread > 0 && item.key === 'tasks')"
            class="dot"
          />
        </button>
      </view>
    </view>
  </view>
</template>
<style>
.viewport {
  min-height: 100vh;
  background: #f5f7f5;
}
.shell {
  min-height: 100vh;
}
.rail {
  position: fixed;
  top: 0;
  bottom: 0;
  left: 0;
  width: 216px;
  background: #103f37;
  color: #fff;
  padding: 30px 16px 24px;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
}
.tiny-brand {
  padding: 0 16px;
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 27px;
  letter-spacing: 2px;
  font-weight: 650;
}
.rail-group {
  margin: 23px 13px 32px;
  padding: 15px 0;
  border-top: 1px solid #336056;
  border-bottom: 1px solid #336056;
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 14px;
  color: #d5e7df;
}
.team-code {
  color: #a5c6ba;
  font-size: 12px;
}
.rail-menu {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.rail-menu button {
  padding: 14px 16px;
  width: 100%;
  gap: 13px;
  border-radius: 10px;
  font-size: 15px;
  color: #e1ede7;
  text-align: left;
  opacity: 0.85;
  justify-content: flex-start;
  min-height: 50px;
}
.rail-menu button.picked {
  background: #206351;
  color: #fff;
  opacity: 1;
  font-weight: 600;
}
.rail-menu button:hover {
  background: #1a5548;
  opacity: 1;
}
.rail-profile {
  padding: 21px 7px 0;
  border-top: 1px solid #336056;
  margin-top: 24px;
}
.rail-profile .avatar {
  width: 39px;
  height: 39px;
  background: #d5eade;
  font-size: 16px;
}
.sign-out {
  width: 30px;
  opacity: 0.78;
  height: 38px;
}
.trial-block {
  margin: 24px 7px 0;
  color: #bbd4ca;
  font-size: 12px;
  line-height: 1.65;
}
.trial-block .bold {
  color: #f4dbaa;
}
.desktop .app-main {
  padding-left: 216px;
}
.topline {
  display: flex;
  align-items: center;
  gap: 13px;
  max-width: 1430px;
  margin: 0 auto;
  padding: 29px 36px 23px;
}
.top-title {
  font-size: 27px;
  letter-spacing: -0.5px;
  font-weight: 650;
}
.bell,
.back-control {
  width: 39px;
  height: 39px;
  border-radius: 12px;
  background: white;
  border: 1px solid #e1e9e3;
  position: relative;
}
.bell .dot {
  position: absolute;
  right: 6px;
  top: 5px;
}
.dot {
  height: 8px;
  width: 8px;
  border-radius: 50%;
  background: #eaa44c;
}
.inside {
  max-width: 1430px;
  margin: 0 auto;
  padding: 0 36px 32px;
}
.compact .app-main {
  background: linear-gradient(180deg, #e9f4ec 0, #f3f6f3 235px);
  min-height: 100vh;
}
.compact .inside {
  padding: 0 14px calc(15px + env(safe-area-inset-bottom));
  max-width: 760px;
}
.compact .tabbed .inside {
  padding-bottom: calc(85px + env(safe-area-inset-bottom));
}
.compact .topline {
  padding: 14px 16px 16px;
  gap: 9px;
  min-height: 62px;
  max-width: 760px;
}
.compact .top-title {
  font-size: 21px;
  letter-spacing: 0;
  color: #123b30;
  white-space: nowrap;
}
.compact .header-role {
  flex: 0 1 auto;
  min-width: 0;
  font-size: 12px;
  color: #456258;
  display: block;
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
}
.compact .bell,
.compact .back-control {
  border: 1px solid #d9e8de;
  background: #ffffffad;
  width: 36px;
  height: 36px;
  flex-shrink: 0;
}
.mobile-logo {
  display: flex;
  align-items: center;
}
.bottom-nav {
  position: fixed;
  z-index: 25;
  background: #fff;
  bottom: 0;
  left: 0;
  right: 0;
  padding: 6px 9px calc(6px + env(safe-area-inset-bottom));
  display: flex;
  align-items: center;
  justify-content: center;
  border-top: 1px solid #dae6dc;
  box-shadow: 0 -6px 18px rgba(25, 58, 44, 0.035);
}
.bottom-nav button {
  flex: 1;
  max-width: 170px;
  color: #576e64;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  min-height: 49px;
  position: relative;
}
.bottom-nav button.picked {
  font-weight: 650;
  color: #0b6049;
  background: #eaf5ee;
  border-radius: 13px;
}
.bottom-nav .dot {
  position: absolute;
  top: 2px;
  left: calc(50% + 9px);
  background: #c54e35;
  box-shadow: 0 0 0 2px #fff;
}
@media (min-width: 1000px) and (max-width: 1240px) {
  .rail {
    width: 185px;
    padding-left: 12px;
    padding-right: 12px;
  }
  .desktop .app-main {
    padding-left: 185px;
  }
  .inside,
  .topline {
    padding-left: 22px;
    padding-right: 22px;
  }
}
@media (max-width: 365px) {
  .compact .topline {
    gap: 7px;
    padding-left: 13px;
    padding-right: 13px;
  }
  .compact .inside {
    padding-left: 10px;
    padding-right: 10px;
  }
  .compact .top-title {
    font-size: 19px;
  }
  .compact .header-role {
    font-size: 11px;
  }
}
.incoming-task {
  background: #fff4dd;
  color: #75511b;
  padding: 13px 15px;
  border: 1px solid #eedab4;
  border-radius: 13px;
  font-size: 14px;
}
</style>
