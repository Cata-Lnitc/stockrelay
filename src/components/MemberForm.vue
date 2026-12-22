<script setup lang="ts">
import { reactive, ref, computed } from 'vue'
import {
  state as s,
  api,
  cfg,
  areaItems,
  copy,
  uid,
  today,
  product,
  execute,
  confirm,
  goBack,
  openMember,
  nav,
  ok,
  integer,
  move
} from '../work'
import UiIcon from './Icon.vue'
import Mark from './Mark.vue'
import Choice from './Choice.vue'
import Day from './Day.vue'
const existing = s.page === 'edit'
const m = existing ? copy(s.detail!.member) : null
const model = reactive<any>({
  areaId: m?.areaId || '',
  name: m?.name || '',
  code: m?.code || '',
  phone: m?.phone || '',
  joined: m?.joined || '',
  owners: m?.owners || [],
  profile: m?.profile || {},
  consent: m?.consent || {},
  paused: m?.paused || false,
  last_contact: m?.last_contact || ''
})
const home = reactive<any[]>(
  existing
    ? s.detail!.positions.map((p: any) => ({
        sku: p.sku,
        days: p.home_days == null ? '' : String(p.home_days),
        observed: p.observed || ''
      }))
    : []
)
for (const c of cfg.value.channels) model.consent[c.id] ||= { allowed: false, evidence: '' }
for (const f of cfg.value.fields) model.profile[f.id] ||= ''
const addr = computed(() => cfg.value.fields.find((f: any) => f.id === s.me.addressField))
const regular = computed(() => cfg.value.fields.filter((f: any) => f.id !== s.me.addressField))
const requestId = uid(),
  ack = ref(false)
const owners = ref(s.me.staff.map((o) => ({ ...o, selected: model.owners.includes(o.id) })))
const lost = model.owners.filter((id: string) => !s.me.staff.some((a) => a.id === id))
function update(o: any) {
  o.selected = !o.selected
}
function homeChanged(p: any) {
  p.observed = p.days === '' ? '' : today()
}
function cancel() {
  if (existing) goBack()
  else nav('members')
}
function save() {
  execute(async () => {
    if (!model.name.trim()) throw Error('请填写会员姓名')
    if (model.phone && !/^\d{7,15}$/.test(model.phone)) throw Error('请输入 7 至 15 位联系电话')
    for (const ch of cfg.value.channels) {
      const c = model.consent[ch.id]
      if (c.allowed && !c.evidence.trim()) throw Error('请补充' + ch.name + '邀约的凭据')
    }
    for (const f of cfg.value.fields)
      if (f.required && !model.profile[f.id]?.trim()) throw Error('请填写' + f.name)
    const body = {
      ...model,
      owners: owners.value.filter((o) => o.selected).map((o) => o.id),
      requestId,
      joined: model.joined || null,
      last_contact: model.last_contact || null,
      rev: m?.rev,
      acknowledgePhone: ack.value,
      home: home.map((p) => ({
        sku: p.sku,
        days: p.days === '' ? null : integer(p.days, '剩余天数'),
        observed: p.days === '' ? null : p.observed || today()
      }))
    }
    const submit = () => api('/members' + (existing ? '/' + m.id : ''), body)
    let saved
    try {
      saved = await submit()
    } catch (e: any) {
      if (!e.message.includes('相同电话')) throw e
      if (
        !(await confirm(
          '已有相同号码',
          '如果是家属共用号码，可保留独立档案和存货。确认是不同的会员吗？',
          '分别建档'
        ))
      )
        return
      body.acknowledgePhone = true
      saved = await submit()
    }
    if (!existing) {
      s.archive = false
      s.listPage = 1
      s.filter = ''
      s.addressFilter = ''
      s.areaFilter = ''
      s.previous = 'members'
    }
    await openMember(saved.id, s.previous, true)
    s.refresh++
    move(s.desktop && s.previous === 'members' ? 'members' : 'view')
    ok(existing ? '会员资料已保存' : '已建立会员档案')
  })
}
</script>
<template>
  <view class="sheet stack gap-16 member-form">
    <view class="panel pad">
      <view class="section-heading">
        <UiIcon name="identification-card" :size="22" />
        基础资料
      </view>
      <view class="form-grid narrow space">
        <view class="field">
          <text>会员姓名 *</text>
          <input v-model="model.name" class="input" :maxlength="60" placeholder="填写姓名" />
        </view>
        <view class="field">
          <text>联系电话</text>
          <input
            v-model="model.phone"
            class="input"
            :maxlength="15"
            type="number"
            placeholder="电话可共用"
          />
        </view>
        <view class="field">
          <text>会员编号</text>
          <input
            v-model="model.code"
            class="input"
            :maxlength="32"
            :disabled="existing"
            placeholder="留空自动生成"
          />
        </view>
        <view class="field">
          <text>入会日期</text>
          <Day v-model="model.joined" :end="today()" label="入会日期" />
        </view>
        <view class="field fit-row">
          <text>负责业务员 · 可多选</text>
          <view class="row wrap gap-8">
            <button
              v-for="person in owners"
              :key="person.id"
              class="chip"
              :class="{ active: person.selected }"
              @click="update(person)"
            >
              <UiIcon v-if="person.selected" name="check" :size="15" />
              {{ person.name }}
            </button>
          </view>
          <view v-if="lost.length" class="alert">
            原有 {{ lost.length }} 名负责人已经离岗，保存时将移除，请核实新负责人。
          </view>
        </view>
      </view>
    </view>
    <view class="panel pad" v-if="addr">
      <view class="section-heading">
        <UiIcon name="map-pin" />
        配送地址
        <text v-if="addr.internal" class="pill gray">内部</text>
      </view>
      <view class="form-grid narrow space">
        <view class="field">
          <text>配送片区</text>
          <Choice v-model="model.areaId" :items="areaItems(m?.areaId)" empty="暂不指定" label="配送片区" />
        </view>
        <view class="field">
          <text>详细地址{{ addr.required ? ' *' : '' }}</text>
          <Choice
            v-if="addr.choices?.length"
            v-model="model.profile[addr.id]"
            :items="addr.choices"
            label="详细地址"
            empty="请选择"
          />
          <input
            v-else
            v-model="model.profile[addr.id]"
            class="input"
            :maxlength="500"
            placeholder="市、区县、乡镇、小区及门牌"
          />
        </view>
      </view>
      <view class="mini mt-10">片区用于筛选配送路线，详细地址可单独填写。只记录获准使用的地址。</view>
    </view>
    <view class="panel pad" v-if="regular.length">
      <view class="section-heading">
        <UiIcon name="note-pencil" />
        会员情况与服务记录
      </view>
      <view class="mini mt-6">
        只记录客户自愿提供的信息，不确定可留空。标注“内部”的资料仅授权人员可见。
      </view>
      <view class="form-grid narrow space">
        <view v-for="f in regular" :key="f.id" class="field" :class="{ 'fit-row': f.long }">
          <text>{{ f.name }}{{ f.required ? ' *' : '' }}{{ f.internal ? ' · 内部' : '' }}</text>
          <Choice
            v-if="f.choices?.length"
            v-model="model.profile[f.id]"
            :items="f.choices"
            :label="f.name"
            empty="请选择"
          />
          <textarea
            v-else-if="f.long"
            v-model="model.profile[f.id]"
            :maxlength="500"
            :placeholder="'填写' + f.name"
          />
          <input
            v-else
            v-model="model.profile[f.id]"
            class="input"
            :maxlength="500"
            :placeholder="'填写' + f.name"
          />
        </view>
      </view>
    </view>
    <view v-if="home.length" class="panel pad">
      <view class="section-heading">
        <UiIcon name="package" />
        家中余量反馈
      </view>
      <view class="mini mt-6">填写当天预计还能用几天，未知请留空。这里不会改变可提存货。</view>
      <view v-for="p in home" :key="p.sku" class="home-metric">
        <text class="sub bold">{{ product(p.sku).name }}</text>
        <input
          v-model="p.days"
          class="input"
          type="number"
          :maxlength="4"
          placeholder="天数"
          @input="homeChanged(p)"
        />
        <Day v-if="p.days !== ''" v-model="p.observed" :end="today()" label="反馈日期" />
        <text v-else class="mini">尚未核实</text>
      </view>
    </view>
    <view class="panel pad stack gap-16">
      <view class="section-heading">
        <UiIcon name="shield-check" />
        联系安排
      </view>
      <Mark v-model="model.paused" label="暂停所有邀约" />
      <view class="field">
        <text>最近一次联系</text>
        <Day v-model="model.last_contact" :end="today()" label="最近联系日期" />
      </view>
      <view v-for="c in cfg.channels" :key="c.id" class="field">
        <Mark v-model="model.consent[c.id].allowed" :label="'允许通过' + c.name + '邀约'" />
        <input
          v-model="model.consent[c.id].evidence"
          class="input"
          :maxlength="120"
          placeholder="注明许可或撤回依据、时间"
        />
      </view>
      <view class="hint">无许可或暂停联系时，不会派发该渠道的邀约。变更号码后请重新核实许可。</view>
    </view>
    <view v-if="s.error" class="alert bad">{{ s.error }}</view>
    <view class="bar-actions">
      <button class="btn" :disabled="s.saving" @click="cancel">取消</button>
      <button class="btn primary" :disabled="s.saving" @click="save">
        <UiIcon name="check" tone="w" :size="18" />
        {{ existing ? '保存修改' : '建立档案' }}
      </button>
    </view>
  </view>
</template>
<style>
.home-metric {
  display: grid;
  grid-template-columns: 1fr 100px 175px;
  gap: 12px;
  align-items: center;
  margin-top: 12px;
}
@media (max-width: 500px) {
  .home-metric {
    grid-template-columns: 1fr 65px 142px;
    gap: 7px;
  }
  .home-metric .date-box .date-in {
    font-size: 13px;
    padding-left: 5px;
  }
  .home-metric .date-box > .ico {
    display: none;
  }
}
@media (max-width: 360px) {
  .home-metric {
    grid-template-columns: 1fr 70px;
  }
  .home-metric .date-box {
    grid-column: 1 / -1;
  }
}
.member-form .section-heading {
  color: #153e31;
}
.member-form .home-metric {
  padding: 13px 0;
  border-top: 1px solid #e2ece5;
}
.member-form .panel:first-child {
  background: linear-gradient(155deg, #f7fcf8, #fff 42%);
}
</style>
