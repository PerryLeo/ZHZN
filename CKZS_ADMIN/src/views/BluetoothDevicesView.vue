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
        <AppSearchSelect v-model="query.deviceType" label="设备类型" empty-label="全部类型" :options="deviceTypeOptions" @change="search" />
        <AppSearchSelect v-model="query.status" label="绑定状态" placeholder="绑定状态" empty-label="全部绑定状态" :options="bindingOptions" @change="search" />
        <AppSearchSelect v-model="query.macStatus" label="蓝牙地址" placeholder="蓝牙地址" empty-label="全部蓝牙地址" :options="macStatusOptions" @change="search" />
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
            <th :aria-sort="getAriaSort('remarkName')">
              <button
                class="table-sort-btn"
                :class="{ active: query.sortBy === 'remarkName' }"
                type="button"
                :title="getSortTitle('remarkName')"
                @click="toggleSort('remarkName')"
              >
                <span>设备信息</span>
                <span class="sort-caret" aria-hidden="true">
                  <i class="up" :class="{ active: query.sortBy === 'remarkName' && query.sortOrder === 'asc' }"></i>
                  <i class="down" :class="{ active: query.sortBy === 'remarkName' && query.sortOrder === 'desc' }"></i>
                </span>
              </button>
            </th>
            <th>设备初始名称</th><th>设备类型</th><th>蓝牙 MAC 地址</th>
            <th>所属用户</th><th>绑定状态</th><th>绑定时间</th><th>更新时间</th><th>操作</th>
          </tr></thead>
          <tbody>
            <tr v-if="loading"><td colspan="9" class="empty-state">正在加载蓝牙设备…</td></tr>
            <tr v-else-if="!pageData.list.length"><td colspan="9" class="empty-state">{{ listError || '暂无符合条件的蓝牙设备' }}</td></tr>
            <template v-else>
              <tr v-for="item in pageData.list" :key="item.id">
                <td>
                  <div class="device-cell">
                    <span class="device-thumb device-asset-thumb" aria-hidden="true">
                      <AppIcon name="bluetooth" :size="20" />
                    </span>
                    <div><strong>{{ item.remarkName || '--' }}</strong><span>{{ item.deviceCode }}</span></div>
                  </div>
                </td>
                <td>{{ item.deviceName || '--' }}</td>
                <td><span class="tag" :class="item.deviceType === 'bluetooth' ? 'neutral' : 'info'">{{ formatDeviceType(item.deviceType) }}</span></td>
                <td>
                  <span v-if="item.mac">{{ item.mac }}</span>
                  <span v-else class="missing-mac-label">未登记蓝牙地址</span>
                </td>
                <td>{{ item.owner?.username || '--' }}</td>
                <td><span class="tag" :class="item.status === 1 ? 'success' : 'neutral'">{{ item.status === 1 ? '已绑定' : '未绑定' }}</span></td>
                <td>{{ formatTime(item.bindAt) }}</td>
                <td>{{ formatTime(item.updatedAt) }}</td>
                <td>
                  <div class="row-actions">
                    <button class="text-btn" type="button" @click="openAction('detail', item)">查看详情</button>
                    <button class="text-btn" type="button" @click="openAction('edit', item)">编辑</button>
                    <button v-if="item.status === 1" class="text-btn danger" type="button" @click="openAction('unbind', item)">解绑</button>
                    <template v-else>
                      <button class="text-btn" type="button" @click="openAction('bind', item)">绑定</button>
                      <button class="text-btn danger" type="button" @click="openAction('delete', item)">删除</button>
                    </template>
                  </div>
                </td>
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

  <AppModal
    :model-value="modal.visible"
    :title="action.title"
    :confirm-text="action.confirm"
    :danger="modal.type === 'unbind' || modal.type === 'delete'"
    :show-cancel="modal.type !== 'detail'"
    :loading="submitting"
    @update:model-value="closeAction"
    @confirm="submitAction"
  >
    <template v-if="device">
      <dl class="device-info">
        <dt>设备初始名称</dt><dd>{{ device.deviceName || '--' }}</dd>
        <dt>设备类型</dt><dd>{{ formatDeviceType(device.deviceType) }}</dd>
        <dt>蓝牙 MAC 地址</dt><dd><span v-if="device.mac">{{ device.mac }}</span><span v-else class="missing-mac-label">未登记蓝牙地址</span></dd>
        <dt>设备编号</dt><dd>{{ device.deviceCode }}</dd>
        <template v-if="modal.type !== 'edit'">
          <dt>备注名称</dt><dd>{{ device.remarkName || '--' }}</dd>
        </template>
        <template v-if="modal.type === 'detail'">
          <dt>所属用户</dt><dd>{{ device.owner?.username || '--' }}</dd>
          <dt>绑定状态</dt><dd>{{ device.status === 1 ? '已绑定' : '未绑定' }}</dd>
          <dt>绑定时间</dt><dd>{{ formatTime(device.bindAt) }}</dd>
          <dt>更新时间</dt><dd>{{ formatTime(device.updatedAt) }}</dd>
        </template>
      </dl>
      <div v-if="modal.type === 'edit'" class="form-field">
        <label for="bt-remark">备注名称</label>
        <input id="bt-remark" v-model.trim="modal.remarkName" class="form-control" maxlength="100" placeholder="请输入备注名称">
      </div>
      <div v-else-if="modal.type === 'bind'" class="form-field">
        <label for="bt-user">目标用户</label>
        <AppSearchSelect id="bt-user" v-model="modal.userId" label="目标用户" placeholder="请选择用户" search-placeholder="搜索用户账号" :options="ownerOptions" full-width />
      </div>
      <p v-else-if="modal.type === 'unbind'" class="confirm-copy">
        确认解除此设备与用户 <strong>{{ device.owner?.username || device.userId }}</strong> 的绑定吗？{{ device.deviceType !== 'bluetooth' ? '该 4G 设备与 4G 列表共用同一条记录，解绑后将同步清除账号归属与分组，保留设备编码和蓝牙地址。' : '解绑后将移出用户分组，保留设备登记记录。' }}
      </p>
      <p v-else-if="modal.type === 'delete'" class="confirm-copy">{{ device.deviceType !== 'bluetooth' ? '该 4G 设备与 4G 列表共用同一条记录，确认永久删除其登记记录吗？删除后无法恢复。' : '确认永久删除这台蓝牙设备的登记记录吗？删除后无法恢复。' }}</p>
    </template>
  </AppModal>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import AppModal from '../components/AppModal.vue';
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
const deviceTypeOptions = [
  { value: 'dtu', label: '4G 设备' },
  { value: 'bluetooth', label: '纯蓝牙设备' },
];
const macStatusOptions = [
  { value: 'registered', label: '已登记蓝牙地址' },
  { value: 'missing', label: '未登记蓝牙地址' },
];
const formatDeviceType = (type) => (type === 'bluetooth' ? '纯蓝牙设备' : '4G 设备');
const query = reactive({ keyword: '', userId: '', deviceType: '', status: '', macStatus: '', sortBy: '', sortOrder: '' });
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
  if (!filters.sortBy) {
    delete filters.sortBy;
    delete filters.sortOrder;
  }
  return load(1);
};

const toggleSort = (field) => {
  if (query.sortBy !== field) {
    query.sortBy = field;
    query.sortOrder = 'asc';
  } else if (query.sortOrder === 'asc') {
    query.sortOrder = 'desc';
  } else {
    query.sortBy = '';
    query.sortOrder = '';
  }
  search();
};

const getAriaSort = (field) => {
  if (query.sortBy !== field) return 'none';
  return query.sortOrder === 'desc' ? 'descending' : 'ascending';
};

const getSortTitle = (field) => {
  if (query.sortBy !== field) return '点击按名称升序排列';
  return query.sortOrder === 'asc' ? '当前升序，点击切换为降序' : '当前降序，点击恢复默认排序';
};

const actions = {
  detail: { title: '蓝牙设备详情', confirm: '关闭' },
  edit: { title: '编辑蓝牙设备', confirm: '保存', success: '设备信息已更新' },
  bind: { title: '绑定蓝牙设备', confirm: '确认绑定', success: '设备已绑定' },
  unbind: { title: '解绑蓝牙设备', confirm: '确认解绑', success: '设备已解绑' },
  delete: { title: '删除蓝牙设备', confirm: '确认删除', success: '设备已删除' },
};
const modal = reactive({ visible: false, type: 'detail', userId: '', remarkName: '' });
const action = computed(() => actions[modal.type]);
const device = ref(null);
const submitting = ref(false);

const openAction = async (type, item) => {
  if (type === 'bind') {
    try {
      await loadUsers();
      if (!ownerOptions.value.length) return showToast('暂无可分配的平台用户', 'error');
    } catch (error) {
      return showToast(error.message || '用户列表加载失败', 'error');
    }
  }
  if (modal.visible || submitting.value || !pageData.list.includes(item)) return;
  device.value = item;
  Object.assign(modal, { visible: true, type, userId: '', remarkName: item.remarkName || '' });
};

const closeAction = () => {
  if (!submitting.value) modal.visible = false;
};

const submitAction = async () => {
  if (!modal.visible || submitting.value || !device.value) return;
  if (modal.type === 'detail') return closeAction();
  if (modal.type === 'bind' && !modal.userId) return showToast('请选择目标用户', 'error');

  const path = `/api/admin/devices/${device.value.id}`;
  submitting.value = true;
  try {
    switch (modal.type) {
      case 'edit': await api.put(path, { remarkName: modal.remarkName }); break;
      case 'bind': await api.post(`${path}/bind`, { userId: modal.userId }); break;
      case 'unbind': await api.post(`${path}/unbind`); break;
      case 'delete': await api.delete(path); break;
      default: return;
    }
    modal.visible = false;
    showToast(action.value.success);
    await load(pageData.page);
  } catch (error) {
    showToast(error.message || '设备操作失败', 'error');
  } finally {
    submitting.value = false;
  }
};

const loadUsers = async () => {
  const users = await fetchAllUsers();
  ownerOptions.value = users.map(user => ({ value: user.id, label: user.username }));
};

onMounted(() => {
  search();
  loadUsers()
    .catch(error => showToast(error.message || '用户列表加载失败', 'error'));
});
</script>

<style scoped>
.row-actions { white-space: nowrap; }
.device-info { display: grid; grid-template-columns: auto 1fr; gap: 12px 20px; margin: 0 0 20px; font-size: 14px; }
.device-info dt { color: #7e8798; }
.device-info dd { margin: 0; overflow-wrap: anywhere; }
.device-toolbar, .device-toolbar .filter-group { flex-wrap: wrap; }
.owner-filter { max-width: 200px; }
.tag.info { color: #2b59c3; background: #edf3ff; }
.missing-mac-label { color: #b45309; font-size: 13px; }
@media (max-width: 600px) {
  .device-toolbar .filter-group :deep(.search-select) {
    flex: 1 1 calc(50% - 4px);
    max-width: none;
  }
}
</style>
