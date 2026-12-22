<script setup lang="ts">
import { ref } from 'vue'
import { state as s, api, download, chooseBook, execute, confirm, ok, nav, qs } from '../work'
import UiIcon from './Icon.vue'
import Mark from './Mark.vue'
const p = ref<any>(),
  name = ref(''),
  ack = ref(false)
let buffer: ArrayBuffer | undefined
function template() {
  execute(() => download('/transfer/template', '会员期初交接-' + s.me.team))
}
function preview() {
  execute(async () => {
    p.value = null
    buffer = undefined
    name.value = ''
    ack.value = false
    const item = await chooseBook()
    name.value = item.name
    buffer = item.bytes
    p.value = await api('/transfer/import', buffer, true)
  })
}
function submit() {
  execute(async () => {
    const r = p.value
    if (!buffer || !r || r.duplicate || r.errorCount) return
    if (
      !(await confirm(
        '确认新增 ' + r.members + ' 名会员？',
        s.me.teamName + ' · ' + r.rows + ' 条已核存货。导入后按业务记录保留，不会覆盖现有档案。',
        '导入'
      ))
    )
      return
    const info = await api(
      '/transfer/import?' + qs({ commit: 1, digest: r.digest, rev: r.rev, ack: ack.value ? 1 : 0 }),
      buffer,
      true
    )
    p.value = info
    buffer = undefined
    ok(info.duplicate ? '已经导入过' : '期初导入成功')
  })
}
</script>
<template>
  <view class="panel pad stack gap-16">
    <view class="section-heading">
      <UiIcon name="file-xls" />
      会员期初交接
    </view>
    <view class="hint">
      先下载本组模板，使用普通值填入会员档案与已核库存。每个会员编号代表一份独立档案。没有核实的产品不要填
      0。配送地址和片区可选，片区请用设置中的全名。旧模板仍可使用。
    </view>
    <view class="row wrap gap-8">
      <button class="btn" :disabled="s.saving" @click="template">
        <UiIcon name="download-simple" :size="18" />
        下载模板
      </button>
      <button class="btn primary" :disabled="s.saving" @click="preview">
        <UiIcon name="upload-simple" tone="w" :size="18" />
        {{ s.saving ? '正在处理' : '选择并预览' }}
      </button>
    </view>
    <view class="mini">
      仅接受 6 MB 以内的 .xlsx，单批最多 3,000 人、30,000 条库存。只新增未建档会员，请先核实群记录。
    </view>
    <text v-if="name" class="sub bold lines">{{ name }}</text>
    <template v-if="p">
      <view v-if="p.duplicate || p.committed" class="hint">
        {{ p.duplicate ? '这份文件已经导入，未重复新增。' : '导入成功，可以查询新会员。' }}
      </view>
      <view class="light">
        <view class="bold">{{ p.members }} 名会员　{{ p.rows }} 项存货</view>
        <view class="meta mt-6">统一截止 {{ p.cutoff || '未提供存货' }}</view>
        <view v-for="a in p.totals" :key="a.name" class="data-line sub">
          <text>{{ a.name }}</text>
          <text class="bold">{{ a.qty }}{{ a.unit }}</text>
        </view>
      </view>
      <view v-if="p.errorCount" class="alert bad stack gap-6">
        <text class="bold">{{ p.errorCount }} 个错误，请修正后重新预览</text>
        <text v-for="(msg, i) in p.errors" :key="i">{{ msg }}</text>
      </view>
      <view v-if="p.warningCount && !p.committed" class="alert stack gap-6">
        <text class="bold">{{ p.warningCount }} 个待核提示</text>
        <text v-for="(msg, i) in p.warnings" :key="i">{{ msg }}</text>
        <Mark v-model="ack" label="已核实共用电话，仍应按不同会员分别建档" />
      </view>
      <button
        v-if="!p.duplicate && !p.committed"
        class="btn primary"
        :disabled="s.saving || !!p.errorCount || (!!p.warningCount && !ack)"
        @click="submit"
      >
        确认导入
      </button>
      <button v-else class="btn" @click="nav('members')">查阅会员档案</button>
    </template>
  </view>
</template>
