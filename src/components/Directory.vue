<script setup lang="ts">
import { watch, ref, onUnmounted } from 'vue'
import { state as s, api, can, names, areaItems, move, nav, openMember, error, scrollTop } from '../work'
import Empty from './Empty.vue'
import UiIcon from './Icon.vue'
import Choice from './Choice.vue'
import Profile from './Profile.vue'
import Pager from './Pager.vue'
const view = ref<any>({ rows: [], page: 1, total: 0, size: 20 }),
  loading = ref(true)
let timer: ReturnType<typeof setTimeout>,
  seq = 0
async function load() {
  const n = ++seq
  loading.value = true
  try {
    const data = await api(
      '/members?q=' +
        encodeURIComponent(s.filter.trim()) +
        '&address=' +
        encodeURIComponent(s.addressFilter.trim()) +
        '&area=' +
        encodeURIComponent(s.areaFilter) +
        '&page=' +
        s.listPage +
        (s.archive ? '&archive=1' : '')
    )
    if (seq !== n) return
    if (!data.rows.length && s.listPage > 1) {
      s.listPage = 1
      load()
      return
    }
    view.value = data
    if (s.desktop && s.page === 'members') {
      const id = data.rows.some((r: any) => r.id === s.opened) ? s.opened : data.rows[0]?.id
      if (id) {
        await openMember(id, 'members', true)
      } else {
        s.opened = ''
        s.detail = null
      }
    }
  } catch (e) {
    if (seq === n) error(e)
  } finally {
    if (seq === n) loading.value = false
  }
}
function search() {
  clearTimeout(timer)
  s.listPage = 1
  load()
}
watch(
  () => [s.filter, s.addressFilter, s.areaFilter],
  () => {
    seq++
    clearTimeout(timer)
    timer = setTimeout(search, 240)
  }
)
watch(() => [s.refresh, s.desktop], load, { immediate: true })
onUnmounted(() => {
  clearTimeout(timer)
  seq++
})
function archive(on: boolean) {
  s.archive = on
  s.opened = ''
  s.detail = null
  clearFilters()
  search()
}
function clearFilters() {
  s.filter = ''
  s.addressFilter = ''
  s.areaFilter = ''
  s.listPage = 1
}
function add() {
  s.previous = 'members'
  move('new')
}
function page(n: number) {
  s.listPage = n
  load()
  scrollTop()
}
</script>
<template>
  <view class="directory">
    <view class="panel contacts">
      <view class="contacts-top stack gap-12">
        <view v-if="can('settings.write') && !s.me.config.products.length" class="hint stack gap-8">
          <text class="bold">从空白目录开始</text>
          <text>在工作设置里添加产品和库存单位。临时货物可以直接派送。</text>
          <button class="btn small" @click="nav('settings')">前往工作设置</button>
        </view>
        <view class="row between gap-8">
          <view class="row gap-8">
            <text class="strong">{{ s.archive ? '已归档' : '本组会员' }}</text>
            <text class="meta numeric">{{ view.total }} 人</text>
          </view>
          <button v-if="can('member.write')" class="btn primary small" @click="add">
            <UiIcon name="plus" tone="w" :size="16" />
            新增会员
          </button>
        </view>
        <view class="search">
          <UiIcon name="magnifying-glass" tone="m" />
          <input
            v-model="s.filter"
            confirm-type="search"
            :maxlength="80"
            placeholder="姓名、电话或会员编号"
            @confirm="search"
          />
          <button v-if="s.filter" aria-label="清空搜索" @click="s.filter = ''">
            <UiIcon name="x" tone="m" :size="17" />
          </button>
        </view>
        <view v-if="s.me.addressField" class="address-filters">
          <Choice
            v-model="s.areaFilter"
            :items="areaItems('', true)"
            label="筛选配送片区"
            empty="全部片区"
          />
          <view class="search">
            <UiIcon name="map-pin" :size="17" />
            <input
              v-model="s.addressFilter"
              :maxlength="160"
              placeholder="市、区县、镇或小区"
              confirm-type="search"
              @confirm="search"
            />
            <button v-if="s.addressFilter" aria-label="清空地址" @click="s.addressFilter = ''">
              <UiIcon name="x" tone="m" :size="15" />
            </button>
          </view>
        </view>
        <view class="row between gap-6">
          <button v-if="s.filter || s.addressFilter || s.areaFilter" class="link" @click="clearFilters">
            清空筛选
          </button>
          <text v-else class="mini">{{ loading ? '正在查询…' : '按最近更新排序' }}</text>
          <button v-if="can('member.archive')" class="archive-toggle" @click="archive(!s.archive)">
            <UiIcon :name="s.archive ? 'address-book' : 'archive'" :size="15" />
            {{ s.archive ? '返回在册' : '查看归档' }}
          </button>
          <text v-else class="pill gray">只读</text>
        </view>
      </view>
      <view class="contact-rows">
        <button
          v-for="(row, i) in view.rows"
          :key="row.id"
          class="contact"
          :class="{ active: s.desktop && s.opened === row.id }"
          @click="openMember(row.id, 'members')"
        >
          <view class="avatar" :class="'av' + (i % 5)">{{ row.name.slice(0, 1) }}</view>
          <view class="grow">
            <view class="row between gap-8">
              <text class="strong clip">{{ row.name }}</text>
              <text class="mini clip">{{ row.code }}</text>
            </view>
            <view class="row mt-6 gap-10 between">
              <text class="meta numeric no-shrink">{{ row.phone || '未填电话' }}</text>
              <text class="mini clip">{{ names(row.owners) }}</text>
            </view>
            <view v-if="row.areaName || row.address" class="contact-place row mt-6 gap-6">
              <text v-if="row.areaName" class="area-tag clip">{{ row.areaName }}</text>
              <text v-if="row.address" class="mini clip grow">{{ row.address }}</text>
            </view>
          </view>
          <UiIcon v-if="!s.desktop" name="caret-right" tone="m" :size="16" />
        </button>
        <Empty
          v-if="!view.rows.length"
          icon="magnifying-glass"
          :title="
            loading
              ? '正在查询…'
              : s.filter || s.addressFilter || s.areaFilter
                ? '没有匹配的会员'
                : '暂无档案'
          "
          :desc="
            s.areaFilter || s.addressFilter
              ? '可清空片区或缩短地址关键词'
              : s.filter
                ? '可尝试姓名或手机尾号'
                : ''
          "
        />
      </view>
      <Pager :page="view.page" :size="view.size" :total="view.total" @go="page" />
    </view>
    <view v-if="s.desktop" class="profile-side">
      <Profile v-if="s.detail" :key="s.detail.member.id" />
      <Empty
        v-else
        class="panel"
        icon="address-book"
        :title="loading ? '正在加载…' : '选择会员查看详情'"
        desc="可提存货、家中用量和交付记录将在这里显示"
      />
    </view>
  </view>
</template>
<style>
.address-filters {
  display: grid;
  grid-template-columns: minmax(96px, 38%) minmax(0, 1fr);
  gap: 8px;
}
.address-filters .search {
  padding: 0 9px;
  gap: 5px;
}
.address-filters .search input {
  font-size: 13px;
  min-width: 0;
}
.address-filters .select .native-choice,
.address-filters .select .pick-text {
  font-size: 13px;
  padding-left: 10px;
  padding-right: 25px;
}
.contact-place {
  max-width: 100%;
  text-align: left;
}
.area-tag {
  background: #e6f3ed;
  color: #176453;
  display: inline-block;
  font-size: 12px;
  border-radius: 5px;
  padding: 2px 6px;
  max-width: 50%;
  flex-shrink: 0;
}
@media (max-width: 350px) {
  .address-filters {
    grid-template-columns: minmax(0, 1fr);
  }
}

.desktop .directory {
  display: grid;
  grid-template-columns: minmax(295px, 32%) minmax(0, 1fr);
  gap: 22px;
  align-items: start;
}
.desktop .contacts {
  display: flex;
  flex-direction: column;
  max-height: calc(100vh - 128px);
  position: sticky;
  top: 18px;
  overflow: hidden;
}
.desktop .contact-rows {
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: #d1ded5 transparent;
}
.contacts-top {
  padding: 19px 18px 12px;
  border-bottom: 1px solid #e5ede7;
}
.archive-toggle {
  display: flex;
  gap: 4px;
  color: #3a725f;
  font-size: 12px;
  min-height: 24px;
}
.contact {
  display: flex;
  gap: 12px;
  width: 100%;
  align-items: center;
  justify-content: flex-start;
  text-align: left;
  padding: 17px 18px;
  border-radius: 0;
  position: relative;
  border-bottom: 1px solid #edf1ee;
}
.contact:last-child {
  border-bottom: 0;
}
.contact.active {
  background: #eaf5ee;
}
.contact.active:before {
  content: '';
  width: 3px;
  background: #22765c;
  border-radius: 0 3px 3px 0;
  position: absolute;
  top: 11px;
  bottom: 11px;
  left: 0;
}
.contact .mt-6 {
  margin-top: 4px;
}
.profile-side {
  min-width: 0;
}
@media (hover: hover) {
  .contact:not(.active):hover {
    background: #f6f9f6;
  }
}
@media (max-width: 1230px) {
  .desktop .directory {
    gap: 16px;
    grid-template-columns: 290px minmax(0, 1fr);
  }
  .contact {
    padding: 15px;
    gap: 10px;
  }
  .contacts-top {
    padding: 16px 15px 11px;
  }
}
@media (max-width: 390px) {
  .contact {
    padding: 15px 12px;
    gap: 9px;
  }
  .contacts-top {
    padding: 15px 13px 10px;
  }
}
.contacts {
  overflow: hidden;
}
.contacts-top {
  background: linear-gradient(180deg, #fafffb, #fff 80%);
}
.contacts-top .strong {
  font-size: 17px;
  letter-spacing: 0.3px;
}
.contacts-top .archive-toggle {
  font-size: 13px;
  min-height: 30px;
}
.contacts .contact .strong {
  font-size: 17px;
  font-weight: 600;
}
.contacts .contact .numeric {
  color: #485f55;
  font-size: 14px;
}
.contacts .contact .area-tag {
  border-radius: 6px;
  font-weight: 550;
}
.compact .contacts .contact .mini {
  font-size: 13px;
}
.contact .avatar {
  font-size: 18px;
  border-radius: 15px;
}
.contact .contact-place .mini {
  color: #546b5f;
}
@media (max-width: 365px) {
  .compact .contacts .contact .mini {
    font-size: 12px;
  }
  .contact .avatar {
    width: 38px;
    height: 38px;
  }
  .contacts .contact .numeric {
    font-size: 13px;
  }
}
</style>
