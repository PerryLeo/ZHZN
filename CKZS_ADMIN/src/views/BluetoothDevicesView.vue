<template>
  <div class="table-page">
    <div class="toolbar device-toolbar">
      <div class="filter-group">
        <div class="search-box">
          <span class="search-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
              <circle cx="10.8" cy="10.8" r="6.3" />
              <path d="m16 16 4 4" />
            </svg>
          </span>
          <input v-model.trim="query.keyword" placeholder="搜索名称、编号或 MAC 地址" @keyup.enter="search">
        </div>
        <AppSearchSelect v-model="query.userId" class="owner-filter" label="所属用户" empty-label="全部用户" search-placeholder="搜索用户账号" :options="ownerOptions" @change="search" />
        <AppSearchSelect v-model="query.status" label="绑定状态" empty-label="全部绑定状态" :options="bindingOptions" @change="search" />
        <button class="secondary-btn" type="button" @click="search">查询</button>
        <button class="icon-btn" type="button" title="刷新当前页" aria-label="刷新当前页" :disabled="loading" @click="load(pageData.page)">
          <AppIcon name="refresh" :size="19" />
        </button>
      </div>
    </div>

    <div class="table-wrap">
      <div class="table-scroll">
        <table class="data-table">
          <thead><tr>
            <th>备注名称</th><th>设备初始名称</th><th>蓝牙 MAC 地址</th><th>设备编号</th>
            <th>所属用户</th><th>绑定状态</th><th>绑定时间</th><th>更新时间</th>
          </tr></thead>
          <tbody>
            <tr v-if="loading"><td colspan="8" class="empty-state">正在加载蓝牙设备…</td></tr>
            <tr v-else-if="!pageData.list.length"><td colspan="8" class="empty-state">{{ listError || '暂无符合条件的蓝牙设备' }}</td></tr>
            <template v-else>
              <tr v-for="item in pageData.list" :key="item.id">
                <td>{{ item.remarkName || '--' }}</td>
                <td>{{ item.deviceName || '--' }}</td>
                <td>{{ item.mac || '--' }}</td>
                <td>{{ item.deviceCode }}</td>
                <td>{{ item.owner?.username || '--' }}</td>
                <td><span class="tag" :class="item.status === 1 ? 'success' : 'neutral'">{{ item.status === 1 ? '已绑定' : '未绑定' }}</span></td>
                <td>{{ formatTime(item.bindAt) }}</td>
                <td>{{ formatTime(item.updatedAt) }}</td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>
      <AppPagination
        :page="pageData.page"
        :total="pageData.total"
        :total-pages="pageData.totalPages"
        :page-size="pageData.pageSize"
        :disabled="loading"
        @change="load"
        @page-size-change="load(1, $event)"
      />
    </div>
  </div>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue';
import AppIcon from '../components/AppIcon.vue';
import AppPagination from '../components/AppPagination.vue';
import AppSearchSelect from '../components/AppSearchSelect.vue';
import { api } from '../services/api.js';
import { formatTime } from '../utils/format.js';
import { showToast } from '../utils/toast.js';

const bindingOptions = [
  { value: '1', label: '已绑定' },
  { value: '0', label: '未绑定' },
];
const query = reactive({ keyword: '', userId: '', status: '' });
const pageData = reactive({ page: 1, pageSize: 10, list: [], total: 0, totalPages: 0 });
const ownerOptions = ref([]);
const loading = ref(false);
const listError = ref('');
let requestId = 0;
let filters = {};

const fetchAllUsers = async () => {
  const first = await api.get('/api/admin/users', { page: 1, pageSize: 100 });
  const list = [...first.list];
  for (let page = 2; page <= first.totalPages; page += 1) {
    const next = await api.get('/api/admin/users', { page, pageSize: 100 });
    list.push(...next.list);
  }
  return list;
};

const load = async (page, pageSize = pageData.pageSize) => {
  const id = ++requestId;
  loading.value = true;
  listError.value = '';
  try {
    const result = await api.get('/api/admin/bluetooth-devices', { ...filters, page, pageSize });
    if (id !== requestId) return;
    const lastPage = Math.max(1, result.totalPages);
    if (page > lastPage) return load(lastPage, pageSize);
    Object.assign(pageData, result);
  } catch (error) {
    if (id !== requestId) return;
    listError.value = `蓝牙设备查询失败（${error.message}）`;
    Object.assign(pageData, { page: 1, list: [], total: 0, totalPages: 0 });
  } finally {
    if (id === requestId) loading.value = false;
  }
};

const search = () => {
  filters = { ...query };
  return load(1);
};

onMounted(() => {
  search();
  fetchAllUsers()
    .then(users => { ownerOptions.value = users.map(user => ({ value: user.id, label: user.username })); })
    .catch(error => showToast(error.message || '用户列表加载失败', 'error'));
});
</script>

<style scoped>
.device-toolbar, .device-toolbar .filter-group { flex-wrap: wrap; }
.owner-filter { max-width: 200px; }
@media (max-width: 600px) {
  .device-toolbar .filter-group :deep(.search-select) {
    flex: 1 1 calc(50% - 4px);
    max-width: none;
  }
}
</style>
