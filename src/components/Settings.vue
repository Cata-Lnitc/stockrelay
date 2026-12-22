<script setup lang="ts">
import { ref, computed } from 'vue'
import {
  state as s,
  release,
  api,
  can,
  ok,
  error,
  execute,
  confirm,
  logout,
  stamp,
  scrollTop,
  refreshUser,
  label
} from '../work'
import type { Row } from '../work'
import UiIcon from './Icon.vue'
import Transfer from './Transfer.vue'
import Choice from './Choice.vue'
import Mark from './Mark.vue'
import Areas from './Areas.vue'
import GoodsPresets from './GoodsPresets.vue'
import Policy from './Policy.vue'
const sections = [
  {
    key: 'areas',
    label: '配送片区',
    icon: 'map-pin',
    desc: '新增、改名、停用或删除配送地址选项',
    auth: 'settings.write'
  },
  {
    key: 'products',
    label: '产品与套装',
    icon: 'package',
    desc: '规格、单位、别名、包装与组合',
    auth: 'settings.write'
  },
  {
    key: 'quickGoods',
    label: '常用货物',
    desc: '维护派单页的其他货物快捷项，不扣库存',
    icon: 'folders',
    auth: 'settings.write'
  },
  {
    key: 'rules',
    label: '提醒与筛选',
    icon: 'bell',
    desc: '低量阈值、频购周期、可分派条件',
    auth: 'settings.write'
  },
  {
    key: 'team',
    label: '员工账号',
    icon: 'user-plus',
    desc: '按姓名邀请入组、验证或停用账号',
    auth: 'staff.write'
  },
  {
    key: 'config',
    label: '业务与权限',
    icon: 'gear-six',
    desc: '资料字段、库存操作与历史版本',
    auth: 'settings.write'
  },
  {
    key: 'import',
    label: '期初导入',
    icon: 'file-xls',
    desc: '下载交接模板、预览核对、批量新增',
    auth: 'import.write'
  },
  {
    key: 'audit',
    label: '操作记录',
    icon: 'list-checks',
    desc: '最近 120 项登录、查阅及业务操作',
    auth: 'audit.read'
  }
]
const opts = computed(() => sections.filter((i) => {
  // #ifdef APP-PLUS
  if (i.key === 'import') return false
  // #endif
  return can(i.auth)
}))
const choice = computed(() => opts.value.find((o) => o.key === s.section))
const users = ref<Row[]>([]),
  roles = ref<Row[]>([]),
  logs = ref<Row[]>([]),
  edit = ref<Row | null>(null),
  defaultRole = ref(''),
  waiting = ref(false)
async function select(k: string) {
  if (s.saving) return
  s.section = k
  s.error = ''
  edit.value = null
  scrollTop()
  waiting.value = true
  try {
    if (k === 'team') {
      if (!s.me.personal) {
        const conf = await api('/config')
        roles.value = conf.config.roles.filter((r: Row) => r.active)
        defaultRole.value = conf.config.rolesDefault
      }
      users.value = await api('/staff')
    }
    if (k === 'audit') logs.value = await api('/audit')
  } catch (e) {
    error(e)
  } finally {
    waiting.value = false
  }
}
function start(row?: Row) {
  edit.value = row
    ? { id: row.id, name: row.name, phone: row.phone, active: row.active, role: row.role }
    : { name: '', phone: '', role: defaultRole.value, active: true }
  scrollTop()
}
function save() {
  execute(async () => {
    const r = edit.value!
    if (!r.name.trim() || !/^1[0-9]{10}$/.test(r.phone)) throw Error('请填写姓名与 11 位手机号')
    if (
      !(await confirm(
        r.id ? '保存账号调整？' : '确认邀请账号？',
        r.name +
          ' · ' +
          (s.me.personal ? '业务员 · 会员查询、本人任务及配送' : label(roles.value, r.role)) +
          (r.active ? '' : ' · 停用') +
          '\n' +
          (r.id
            ? '已登录的会话将失效。'
            : '员工可凭小组编号和受邀手机号激活。' + (s.me.demo ? '在本机终端查看验证码。' : '')),
        '保存'
      ))
    )
      return
    const payload = { ...r }
    if (s.me.personal) delete payload.role
    await api('/staff', payload)
    edit.value = null
    users.value = await api('/staff')
    await refreshUser()
    ok('员工资料已保存')
  })
}
function leave() {
  execute(async () => {
    if (await confirm('退出当前账号？', '退出后需要重新登录。', '退出')) await logout()
  })
}
</script>
<template>
  <view class="settings sheet stack gap-16">
    <template v-if="!choice">
      <view class="panel pad user-info">
        <view class="row gap-14">
          <view class="avatar large">
            {{ s.me.name.slice(0, 1) }}
          </view>
          <view class="grow">
            <view class="big">{{ s.me.name }}</view>
            <view class="meta mt-6">{{ s.me.teamName }} · {{ s.me.roleName }} · {{ s.me.team }}</view>
          </view>
          <text v-if="s.me.demo" class="pill gold">本机演示</text>
        </view>
        <view class="hint space">
          {{
            s.me.demo
                ? '本机环境仅使用自拟内容。验证码显示在服务终端，提醒显示在工作台内。'
                : '权限由本组组长管理。'
          }}
        </view>
      </view>
      <view v-if="opts.length" class="config-menu">
        <button v-for="item in opts" :key="item.key" class="panel config-item" @click="select(item.key)">
          <view class="config-icon"><UiIcon :name="item.icon" :size="24" /></view>
          <view class="grow">
            <view class="strong">{{ item.label }}</view>
            <view class="mini mt-6">{{ item.desc }}</view>
          </view>
          <UiIcon name="caret-right" tone="m" :size="17" />
        </button>
      </view>
      <view v-else class="panel pad">
        <view class="bold">我的权限</view>
        <view class="meta mt-10">
          可查会员、分派配送、处理自己的任务。库存产品按实送扣减，其他货物只记录数量。修改档案请联系组长。
        </view>
      </view>
      <button class="btn full" :disabled="s.saving" @click="leave">
        <UiIcon name="sign-out" :size="18" />
        退出登录
      </button>
      <text class="mini row center">StockRelay · 会员配送　{{ release }}　规则 v{{ s.me.configRev }}</text>
    </template>
    <template v-else>
      <view class="row gap-12 between">
        <button class="link" @click="select('')">
          <UiIcon name="caret-left" :size="17" />
          全部设置
        </button>
        <text class="strong">{{ choice.label }}</text>
      </view>
      <view v-if="waiting" class="meta">正在加载…</view>
      <Areas v-else-if="s.section === 'areas'" />
      <GoodsPresets v-else-if="s.section === 'quickGoods'" />
      <Transfer v-else-if="s.section === 'import'" />
      <template v-else-if="s.section === 'team'">
        <view v-if="s.me.personal" class="hint">
          填写姓名和手机号即可邀请。首次验证后，业务员可查会员、处理本人任务及安排配送。全权账号单独配置。
        </view>
        <view v-if="edit" class="panel pad stack gap-16">
          <view class="section-heading">{{ edit.id ? '调整账号' : '邀请员工' }}</view>
          <view class="form-grid narrow">
            <view class="field">
              <text>姓名</text>
              <input v-model="edit.name" class="input" placeholder="员工姓名" />
            </view>
            <view class="field">
              <text>手机号</text>
              <input
                v-model="edit.phone"
                type="number"
                class="input"
                :maxlength="11"
                placeholder="受邀手机号"
              />
            </view>
            <view v-if="!s.me.personal" class="field">
              <text>角色</text>
              <Choice v-model="edit.role" :items="roles" label="角色" />
            </view>
            <Mark v-model="edit.active" label="启用账号" />
          </view>
          <view class="row end gap-8">
            <button class="btn" @click="edit = null">取消</button>
            <button class="btn primary" :disabled="s.saving" @click="save">
              {{ edit.id ? '保存调整' : '建立邀请' }}
            </button>
          </view>
        </view>
        <view class="panel pad">
          <view class="row between gap-8">
            <text class="bold">{{ s.me.teamName }} · {{ s.me.team }}</text>
            <button class="btn primary small" @click="start()">
              <UiIcon name="user-plus" tone="w" :size="18" />
              邀请员工
            </button>
          </view>
          <view v-for="u in users" :key="u.id" class="data-line">
            <view class="grow">
              <view class="row gap-8 wrap">
                <text class="bold">{{ u.name }}</text>
                <text v-if="u.owner || u.administrator || !s.me.personal" class="pill">
                  {{ u.owner ? '组长' : u.administrator ? '开发管理者' : label(roles, u.role) }}
                </text>
              </view>
              <view class="mini mt-6">
                {{ u.phone }} · {{ !u.active ? '已停用' : u.verified ? '已验证' : '待激活' }}
              </view>
            </view>
            <button v-if="!u.owner && !u.administrator" class="btn small" @click="start(u)">调整</button>
            <text v-else class="mini">最高权限</text>
          </view>
        </view>
      </template>
      <view v-else-if="s.section === 'audit'" class="panel pad">
        <view v-for="l in logs" :key="l.seq" class="data-line">
          <view class="grow">
            <view class="bold sub">{{ l.action }} · {{ l.name }}</view>
            <view class="mini clip">{{ l.target || '—' }}</view>
          </view>
          <text class="mini">{{ stamp(l.created) }}</text>
        </view>
      </view>
      <Policy v-else :key="s.section" :section="s.section" />
    </template>
  </view>
</template>
<style>
.config-menu {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}
.config-item {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 20px;
  text-align: left;
  justify-content: flex-start;
}
.config-icon {
  background: #e9f5ed;
  display: flex;
  justify-content: center;
  align-items: center;
  flex-shrink: 0;
  width: 45px;
  height: 45px;
  border-radius: 13px;
}
@media (hover: hover) {
  .config-item:hover {
    border-color: #7ea992;
  }
}
@media (max-width: 670px) {
  .config-menu {
    grid-template-columns: 1fr;
    gap: 12px;
  }
  .config-item {
    padding: 16px;
  }
}
.settings .user-info {
  background: linear-gradient(135deg, #edf7f0, #fff 75%);
}
.user-info .avatar.large {
  background: #165949;
  color: #ffedc7;
  font-size: 20px;
}
.settings .config-item .mini {
  font-size: 13px;
}
.settings .config-item {
  border-radius: 14px;
}
.settings .config-item:active {
  background: #edf6f1;
}
</style>
