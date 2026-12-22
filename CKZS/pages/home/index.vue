<template>
  <view class="page-wrapper">
    <!-- 顶部区域 -->
    <view class="mask-content">
      <view class="header">
        <view class="header-main">
          <text class="page-title">设备控制中心</text>
          <view class="header-actions">
            <view class="refresh-btn" @click="goMine">我的</view>
            <view class="refresh-btn" @click="handleManualRefresh">刷新</view>
          </view>
        </view>
        <text class="page-subtitle">我的设备共 {{ formatSummaryValue(deviceSummary.total) }} 台</text>
      </view>
      <view class="summary-board">
        <view class="summary-item">
          <text class="num">{{ formatSummaryValue(deviceSummary.total) }}</text>
          <text class="label">已绑定</text>
        </view>
        <view class="summary-item border-line">
          <text class="num highlight">{{ formatSummaryValue(deviceSummary.online) }}</text>
          <text class="label">在线</text>
        </view>
        <view class="summary-item">
          <text class="num warning">{{ formatSummaryValue(deviceSummary.offline) }}</text>
          <text class="label">离线</text>
        </view>
      </view>
    </view>

    <view class="device-tabs" :class="{ 'bluetooth-active': activeTab === 'bluetooth' }">
      <view class="device-tab" :class="{ active: activeTab === 'bound' }" @click="switchTab('bound')">
        <view class="tab-signal"><view></view><view></view><view></view><view></view></view>
        <text>4G设备</text>
      </view>
      <view class="device-tab" :class="{ active: activeTab === 'bluetooth' }" @click="switchTab('bluetooth')">
        <text class="iconfont icon-lanya tab-bluetooth"></text>
        <text>蓝牙设备</text>
      </view>
    </view>

    <view class="main-scroll" :key="isBluetoothTab ? 'bluetooth-' + bluetoothPage : activeTab">
      <view class="scroll-inner">
        <!-- 两个设备页共用分组操作栏，各自保存分组和选中状态 -->
        <view class="section device-section">
          <view class="device-controls" :class="{ 'bluetooth-controls': isBluetoothTab }">
            <view class="section-actions">
              <view class="group-select" :class="{ open: groupDropdownVisible }" @click.stop="toggleGroupDropdown">
                <text class="group-select-text">{{ selectedGroupName }}</text>
                <view class="group-select-arrow"></view>
                <view class="group-dropdown" v-if="groupDropdownVisible" @click.stop>
                  <view
                    class="group-option"
                    :class="{ selected: selectedGroupId === 'all' }"
                    @click="selectDeviceGroup('all')"
                  >
                    <text class="group-option-name">全部设备</text>
                    <text class="group-option-count">{{ groupDeviceTotal }}</text>
                  </view>
                  <view
                    class="group-option"
                    :class="{ selected: selectedGroupId === group.id }"
                    v-for="group in deviceGroups"
                    :key="group.id"
                    @click="selectDeviceGroup(group.id)"
                  >
                    <text class="group-option-name">{{ group.name }}</text>
                    <text class="group-option-count">{{ group.deviceCount }}</text>
                  </view>
                  <view class="group-option-empty" v-if="!groupLoading && deviceGroups.length === 0">
                    暂无分组
                  </view>
                </view>
              </view>
              <view class="device-checking-hint" v-if="!isBluetoothTab && isBoundStatusChecking">
                <view class="device-checking-spinner"></view>
                <text>检测中</text>
              </view>
              <text class="group-total" v-else-if="!isBluetoothTab && !boundLoading">{{ boundTotal }} 台</text>
              <view class="group-actions">
                <view v-if="selectedGroup" class="section-add-btn group-edit-btn" @click.stop="openGroupModal(selectedGroup)">编辑分组</view>
                <view class="section-add-btn" @click.stop="openGroupModal()">
                  <view class="section-add-icon"></view>
                  <text>新建分组</text>
                </view>
              </view>
            </view>
            <view class="group-dropdown-mask" v-if="groupDropdownVisible" @click="groupDropdownVisible = false"></view>
            <text class="loading-text" v-if="!isBluetoothTab && boundLoading">加载中...</text>
            <view class="batch-row" v-if="!isBluetoothTab && !boundLoading && filteredBoundDevices.length > 0">
              <view class="batch-btn" :class="{ disabled: batchCommandLoading }" @click="turnAllOn">
                <text class="batch-btn-text">{{ batchCommandLoading ? '执行中...' : '全部开始' }}</text>
              </view>
              <view class="batch-btn batch-btn-off" :class="{ disabled: batchCommandLoading }" @click="turnAllOff">
                <text class="batch-btn-text">{{ batchCommandLoading ? '执行中...' : '全部暂停' }}</text>
              </view>
              <view class="batch-btn batch-btn-translate" :class="{ disabled: batchCommandLoading }" @click="translateAll">
                <text class="batch-btn-text">{{ batchCommandLoading ? '执行中...' : '全部平移' }}</text>
              </view>
            </view>
          </view>
        </view>
        <view v-if="!isBluetoothTab">
          <view class="bound-grid" v-if="!boundLoading && filteredBoundDevices.length > 0">
            <view
              class="bound-card"
              :class="{ 'is-disabled': item.statusLoading || item.online !== 1 }"
              v-for="item in filteredBoundDevices"
              :key="item.id"
              @click="toBoundDevice(item)"
              @longpress.stop="showDeviceActions(item)"
            >
              <view class="bound-head">
                <view class="bound-icon" :class="{ online: item.online === 1, checking: item.statusLoading }">
                  <text class="iconfont icon-online bound-device-icon"></text>
                  <view class="connection-dot" :class="{ online: item.online === 1, checking: item.statusLoading }"></view>
                </view>
                <view class="device-control">
                  <view class="device-state-info">
                    <text class="device-state-caption">状态</text>
                    <text class="device-state-value" :class="item.runState">{{ item.runStateLabel }}</text>
                  </view>
                  <view v-if="item.tripProgress && item.tripProgress !== '--'" class="device-trip-fraction" :class="item.runState" aria-label="完成度">
                    <text>{{ getTripProgressPart(item.tripProgress, 0) }}</text>
                    <view class="device-trip-bar"></view>
                    <text>{{ getTripProgressPart(item.tripProgress, 1) }}</text>
                  </view>
                  <text v-else class="device-trip-empty" :class="item.runState">--</text>
                  <view
                    class="device-action-button"
                    :class="{
                      disabled: item.online !== 1 || item.statusLoading || item.switchLoading || item.runState === 'unknown' || item.runState === 'returning'
                    }"
                    @click.stop="handleDeviceAction(item)"
                  >
                    <text>{{ getDeviceActionLabel(item) }}</text>
                  </view>
                </view>
              </view>
              <view class="bound-info">
                <text class="bound-name">{{ item.remarkName || '--' }}</text>
              </view>
              <view class="bound-metrics">
                <view class="bound-metric">
                  <text class="metric-label">信号</text>
                  <view class="signal-icon bound-signal-icon">
                    <view class="signal-bar" :style="{ backgroundColor: item.csqSignalLevel >= 1 ? getSignalColor(item.csqSignalLevel) : '#E0E0E0' }"></view>
                    <view class="signal-bar" :style="{ backgroundColor: item.csqSignalLevel >= 2 ? getSignalColor(item.csqSignalLevel) : '#E0E0E0' }"></view>
                    <view class="signal-bar" :style="{ backgroundColor: item.csqSignalLevel >= 3 ? getSignalColor(item.csqSignalLevel) : '#E0E0E0' }"></view>
                  </view>
                </view>
                <view class="metric-divider"></view>
                <view class="bound-metric">
                  <text class="metric-label">电量</text>
                  <text class="metric-value">{{ formatBatteryLevel(item.battery) }}</text>
                </view>
                <view class="metric-divider"></view>
                <view class="bound-metric">
                  <text class="metric-label">充电电流</text>
                  <text :class="['metric-value', getMetricValueClass(item.current, 'current')]">{{ formatMetric(item.current, 'A') }}</text>
                </view>
              </view>
              <view class="mode-row">
                <text class="mode-label">异常状态</text>
                <text class="mode-value" :class="{ abnormal: item.hasAlarm }">{{ item.abnormalStatus }}</text>
              </view>
            </view>
          </view>
          <view class="bound-empty" v-if="!boundLoading && filteredBoundDevices.length === 0">
            <text>{{ selectedGroupId === 'all' ? '暂无已绑定设备' : '该分组暂无设备' }}</text>
          </view>
        </view>

        <!-- ====== 附近蓝牙设备 ====== -->
        <view v-else>
          <view class="section-header">
            <view v-if="scanning" class="device-checking-hint">
              <view class="device-checking-spinner"></view>
              <text>正在搜索附近设备</text>
            </view>
            <text v-else-if="bluetoothLoading" class="section-count">正在获取绑定设备</text>
            <text v-else class="section-count">可连接 {{ connectableCount }} 台</text>
            <text class="section-count" v-if="!bluetoothLoading">共 {{ filteredBluetoothDevices.length }} 台</text>
          </view>

          <uni-swipe-action>
            <view class="bluetooth-grid">
              <view class="bluetooth-cell" v-for="item in pagedBluetoothDevices" :key="item.deviceCode">
                <uni-swipe-action-item
                  :right-options="swipeOptions"
                  :show="item.show"
                  @change="item.show = $event"
                  @click="onSwipeClick($event, item)"
                >
                  <view
                    class="device-card"
                    @click="toDeviceDetail(item)"
                    @longpress.stop="showDeviceActions(item)"
                  >
                    <view class="bluetooth-head">
                      <view class="device-icon-box">
                        <text class="iconfont icon-lanya device-bt-icon"></text>
                      </view>
                      <text class="abnormal-tag" v-if="item.isAbnormal">异常</text>
                      <view class="device-action" v-if="item.canConnect">
                        <view class="signal-icon">
                          <view
                            v-for="level in 4"
                            :key="level"
                            class="signal-bar"
                            :style="{ backgroundColor: item.signalLevel >= level ? item.signalColor : '#E0E0E0' }"
                          ></view>
                        </view>
                        <text class="d-status">可连接</text>
                      </view>
                    </view>
                    <text class="d-name">{{ item.remarkName || '未知设备' }}</text>
                    <text v-if="item.mac" class="d-id">MAC: {{ item.mac }}</text>
                    <text v-else class="d-id missing-mac">点击补录 MAC 地址</text>
                  </view>
                </uni-swipe-action-item>
              </view>
            </view>
          </uni-swipe-action>
        </view>

        <view class="bound-pagination" v-if="showDevicePagination">
          <view
            class="pagination-btn"
            :class="{ disabled: devicePage <= 1 }"
            @click.stop="changeDevicePage(devicePage - 1)"
          >上一页</view>
          <text class="pagination-info">第 {{ devicePage }} / {{ deviceTotalPages }} 页</text>
          <view
            class="pagination-btn"
            :class="{ disabled: devicePage >= deviceTotalPages }"
            @click.stop="changeDevicePage(devicePage + 1)"
          >下一页</view>
        </view>

        <view class="empty-tip" v-if="activeTab === 'bluetooth' && !bluetoothLoading && filteredBluetoothDevices.length === 0">
          <text>{{ selectedGroup ? '该分组暂无设备，点击编辑分组添加' : '暂无设备，点击下方按钮添加' }}</text>
        </view>
      </view>
    </view>

    <!-- 底部按钮 -->
    <view class="footer-action">
      <button v-if="activeTab === 'bluetooth'" class="add-btn" @click="addDevice">
        <text class="plus">+</text>
        <text>添加蓝牙设备</text>
      </button>
      <text class="company-text">APP版本: {{ appVersion }}</text>
    </view>

    <!-- 编辑名称弹窗 -->
    <view class="custom-modal-mask" :class="{ 'show': editModalVisible }" @click="closeEditModal">
      <view class="custom-modal" @click.stop :class="{ 'slide-up': editModalVisible }">
        <view class="modal-header">
        <text class="modal-title">修改备注名称</text>
        </view>
        <view class="modal-body">
          <view class="input-wrap">
            <input class="modern-input" v-model="editDeviceName" :focus="editModalVisible"
              placeholder="请输入备注名称" placeholder-style="color: #ccc;" />
          </view>
        </view>
        <view class="modal-footer">
          <button class="btn btn-cancel" @click="closeEditModal">取消</button>
          <button class="btn btn-confirm" @click="confirmEdit">确定</button>
        </view>
      </view>
    </view>

    <!-- 设备操作与解绑确认，沿用参数页运行模式弹窗样式 -->
    <view class="custom-modal-mask device-action-mask" :class="{ show: deviceActionsVisible || unbindDialogVisible }" @click="closeDeviceActions">
      <view class="custom-modal device-action-modal" :class="{ 'slide-up': deviceActionsVisible || unbindDialogVisible }" @click.stop>
        <view class="modal-header">
          <text class="modal-title">{{ unbindDialogVisible ? '确认解绑' : '设备操作' }}</text>
        </view>
        <view class="modal-body device-action-body">
          <text class="device-action-name">{{ selectedUnbindDevice?.remarkName || selectedUnbindDevice?.deviceCode || '' }}</text>
          <text v-if="unbindDialogVisible" class="device-action-description">确定要解绑此设备吗？</text>
        </view>
        <view class="device-action-list">
          <button class="device-action-option" :disabled="unbindingDevice" @click="unbindDialogVisible ? unbindSelectedDevice() : confirmUnbindDevice()">{{ unbindingDevice ? '解绑中...' : unbindDialogVisible ? '确认解绑' : '解绑' }}</button>
        </view>
        <view class="modal-footer">
          <button class="btn-cancel" :disabled="unbindingDevice" @click="closeDeviceActions">取消</button>
        </view>
      </view>
    </view>

    <!-- 新建设备分组弹窗 -->
    <view class="group-modal-mask" v-if="groupModalVisible" @click="closeGroupModal">
      <view class="group-modal" @click.stop>
        <view class="group-modal-header">
          <view>
            <text class="group-modal-title">{{ editingGroup ? '编辑分组' : '新建设备分组' }}</text>
            <text class="group-modal-subtitle">{{ editingGroup ? '勾选加入，取消勾选移出，设备仍保持绑定' : '设置名称并选择需要加入的设备' }}</text>
          </view>
          <view class="group-modal-close" @click="closeGroupModal">×</view>
        </view>
        <view class="group-modal-body">
          <text class="group-field-label">分组名称</text>
          <view class="group-name-input-wrap">
            <input
              class="group-name-input"
              v-model="groupName"
              :disabled="groupSubmitting"
              maxlength="50"
              placeholder="请输入分组名称"
              placeholder-style="color: #B5BAC4;"
            />
          </view>
          <view class="group-device-title-row">
            <text class="group-field-label">选择设备</text>
            <text class="group-selected-count">已选 {{ selectedGroupDeviceIds.length }} 台</text>
          </view>
          <scroll-view scroll-y class="group-device-list" :key="groupCandidatePage">
            <text class="group-device-loading" v-if="groupCandidateLoading">加载中...</text>
            <view
              class="group-device-item"
              :class="{ selected: isGroupDeviceSelected(device.id) }"
              v-for="device in groupCandidateDevices"
              :key="device.id"
              @click="toggleGroupDevice(device.id)"
            >
              <view class="group-device-icon" :class="{ online: isBluetoothTab ? device.canConnect : device.online === 1 }">
                <text class="iconfont" :class="isBluetoothTab ? 'icon-lanya' : 'icon-online'"></text>
              </view>
              <view class="group-device-info">
                <text class="group-device-name">{{ device.remarkName || device.deviceName || device.deviceCode }}</text>
                <text class="group-device-code">{{ isBluetoothTab ? (device.mac || '待补录 MAC') : device.deviceCode }}</text>
              </view>
              <view class="group-device-check" :class="{ checked: isGroupDeviceSelected(device.id) }">
                <view class="group-device-checkmark"></view>
              </view>
            </view>
            <view v-if="groupCandidateError" class="group-device-empty" @click="fetchGroupCandidateDevices">加载失败，点击重试</view>
            <view class="group-device-empty" v-else-if="!groupCandidateLoading && groupCandidateDevices.length === 0">暂无可选设备</view>
          </scroll-view>
          <view class="group-device-pagination" v-if="groupCandidateTotalPages > 1">
            <view
              class="group-page-btn"
              :class="{ disabled: groupCandidatePage <= 1 }"
              @click="changeGroupCandidatePage(groupCandidatePage - 1)"
            >上一页</view>
            <text class="group-page-info">{{ groupCandidatePage }} / {{ groupCandidateTotalPages }}</text>
            <view
              class="group-page-btn"
              :class="{ disabled: groupCandidatePage >= groupCandidateTotalPages }"
              @click="changeGroupCandidatePage(groupCandidatePage + 1)"
            >下一页</view>
          </view>
        </view>
        <view class="group-modal-footer">
          <button v-if="editingGroup" class="group-delete-btn" :disabled="groupSubmitting" @click="confirmDeleteGroup">删除分组</button>
          <button class="group-cancel-btn" @click="closeGroupModal">取消</button>
          <button class="group-create-btn" :disabled="groupSubmitting || groupCandidateLoading || groupCandidateError" @click="saveDeviceGroup">
            {{ editingGroup ? '保存修改' : '创建分组' }}
          </button>
        </view>
      </view>
    </view>
    <app-update-popup page-route="pages/home/index" />
  </view>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { onLoad, onShow, onHide } from '@dcloudio/uni-app';
import { sortBluetoothDevices } from '@/common/bluetoothDeviceSort.js';
import { fetchAccountDevices, importCachedBluetoothDevices, normalizeMac } from '@/common/accountBluetooth.js';
import http from '@/common/request.js';

// ============ 已绑定设备 ============
const activeTab = ref('bound');
onLoad(options => {
  if (options.tab === 'bluetooth') activeTab.value = 'bluetooth';
});
const scanning = ref(false);
let pageVisible = false;
const DEVICE_PAGE_SIZE = 10;
const boundDevices = ref([]);
const boundLoading = ref(false);
const batchCommandLoading = ref(false);
const manualRefreshLoading = ref(false);
let boundStatusQueue = Promise.resolve();
const boundPage = ref(1);
const boundTotal = ref(0);
const allBoundTotal = ref(0);
const boundTotalPages = ref(0);
const createEmptyDeviceSummary = () => ({ total: null, online: null, offline: null });
const deviceSummary = ref(createEmptyDeviceSummary());
const isBluetoothTab = computed(() => activeTab.value === 'bluetooth');
const createGroupState = url => ({ url, list: [], selectedId: 'all', loading: false, request: 0 });
const groups = ref({
  bound: createGroupState('/api/device-groups'),
  bluetooth: createGroupState('/api/bluetooth-device-groups')
});
const currentGroups = computed(() => groups.value[activeTab.value]);
const deviceGroups = computed(() => currentGroups.value.list);
const groupLoading = computed(() => currentGroups.value.loading);
const selectedGroupId = computed(() => currentGroups.value.selectedId);
const groupDeviceTotal = computed(() => isBluetoothTab.value ? devices.value.length : allBoundTotal.value);
const groupDropdownVisible = ref(false);
const groupModalVisible = ref(false);
const groupName = ref('');
const selectedGroupDeviceIds = ref([]);
const groupSubmitting = ref(false);
const groupCandidateDevices = ref([]);
const groupCandidateLoading = ref(false);
const groupCandidatePage = ref(1);
const groupCandidateTotalPages = ref(0);

const editingGroup = ref(null);
const groupCandidateError = ref(false);
const selectedGroup = computed(() => deviceGroups.value.find(group => group.id === selectedGroupId.value));
const selectedGroupName = computed(() => selectedGroup.value?.name || '全部设备');

const filteredBoundDevices = computed(() => {
  return boundDevices.value;
});

const isBoundStatusChecking = computed(() => boundDevices.value.some(device => device.statusLoading));

const toggleGroupDropdown = () => {
  groupDropdownVisible.value = !groupDropdownVisible.value;
};

const selectDeviceGroup = async (groupId, tab = activeTab.value) => {
  groups.value[tab].selectedId = groupId;
  if (activeTab.value === tab) groupDropdownVisible.value = false;
  if (tab === 'bluetooth') {
    requestedBluetoothPage.value = 1;
    return;
  }
  boundPage.value = 1;
  await fetchBoundDevices();
};

const fetchDeviceGroups = async (throwOnError = false, tab = 'bound') => {
  const state = groups.value[tab];
  const request = ++state.request;
  state.loading = true;
  try {
    const list = await http.get(state.url);
    if (request !== state.request) return;
    state.list = Array.isArray(list) ? list : [];
    if (state.selectedId !== 'all' && !state.list.some(group => group.id === state.selectedId)) {
      await selectDeviceGroup('all', tab);
    }
  } catch (error) {
    if (throwOnError) throw error;
    if (tab === 'bluetooth' && isBluetoothTab.value) {
      uni.showToast({ title: '蓝牙分组获取失败，请刷新重试', icon: 'none' });
    }
  } finally {
    if (request === state.request) state.loading = false;
  }
};

const fetchDeviceSummary = async (throwOnError = false) => {
  try {
    const result = await http.get('/api/users/devices/summary');
    deviceSummary.value = {
      total: Number(result?.total) || 0,
      online: Number(result?.online) || 0,
      offline: Number(result?.offline) || 0
    };
  } catch (error) {
    deviceSummary.value = createEmptyDeviceSummary();
    if (throwOnError) throw error;
  }
};

const formatSummaryValue = (value) => Number.isFinite(value) ? String(value) : '--';

let candidateRequest = 0;
const fetchGroupCandidateDevices = async () => {
  const request = ++candidateRequest;
  groupCandidateDevices.value = [];
  groupCandidateError.value = false;
  groupCandidateLoading.value = true;
  try {
    if (isBluetoothTab.value) {
      // 蓝牙页已加载全部设备，固定原始顺序，避免扫描时跨页跳动。
      const start = (groupCandidatePage.value - 1) * DEVICE_PAGE_SIZE;
      groupCandidateDevices.value = devices.value.slice(start, start + DEVICE_PAGE_SIZE);
      groupCandidateTotalPages.value = Math.ceil(devices.value.length / DEVICE_PAGE_SIZE);
      return;
    }
    const result = await http.get('/api/users/devices', {
      page: groupCandidatePage.value,
      pageSize: DEVICE_PAGE_SIZE
    });
    if (request !== candidateRequest) return;
    groupCandidateDevices.value = Array.isArray(result?.list) ? result.list : [];
    groupCandidateTotalPages.value = Number(result?.totalPages) || 0;
  } catch (error) {
    if (request === candidateRequest) groupCandidateError.value = true;
  } finally {
    if (request === candidateRequest) groupCandidateLoading.value = false;
  }
};

const changeGroupCandidatePage = async (page) => {
  if (groupCandidateLoading.value || page < 1 || page > groupCandidateTotalPages.value) return;
  groupCandidatePage.value = page;
  await fetchGroupCandidateDevices();
};

const openGroupModal = async (group = null) => {
  groupDropdownVisible.value = false;
  if (groupLoading.value || (isBluetoothTab.value ? bluetoothLoading.value : boundLoading.value)) {
    uni.showToast({ title: '设备加载中，请稍后', icon: 'none' });
    return;
  }
  if (!group && groupDeviceTotal.value === 0) {
    uni.showToast({ title: '暂无可分组设备', icon: 'none' });
    return;
  }
  editingGroup.value = group;
  groupName.value = group?.name || '';
  selectedGroupDeviceIds.value = (group?.deviceIds || []).map(Number);
  groupCandidatePage.value = 1;
  groupCandidateTotalPages.value = 0;
  groupModalVisible.value = true;
  await fetchGroupCandidateDevices();
};

const closeGroupModal = () => {
  if (groupSubmitting.value) return;
  candidateRequest++;
  groupModalVisible.value = false;
  editingGroup.value = null;
  groupName.value = '';
  selectedGroupDeviceIds.value = [];
};

const isGroupDeviceSelected = (deviceId) => {
  return selectedGroupDeviceIds.value.includes(Number(deviceId));
};

const toggleGroupDevice = (deviceId) => {
  if (groupSubmitting.value) return;
  const id = Number(deviceId);
  const index = selectedGroupDeviceIds.value.indexOf(id);
  if (index === -1) selectedGroupDeviceIds.value.push(id);
  else selectedGroupDeviceIds.value.splice(index, 1);
};

const submitGroupChange = async (action, message) => {
  if (groupSubmitting.value) return;
  const tab = activeTab.value;
  const state = groups.value[tab];
  groupSubmitting.value = true;
  uni.showLoading({ title: '处理中...', mask: true });
  try {
    const group = await action();
    // 使用接口返回的完整成员列表，避免旧请求覆盖本次修改。
    state.request++;
    state.loading = false;
    if (!group) {
      state.list = state.list.filter(item => item.id !== editingGroup.value.id);
    } else if (editingGroup.value) {
      state.list = state.list.map(item => item.id === group.id ? group : item);
    } else {
      state.list.unshift(group);
    }
    groupSubmitting.value = false;
    closeGroupModal();
    await selectDeviceGroup(group?.id || 'all', tab);
    uni.hideLoading();
    uni.showToast({ title: message, icon: 'success' });
  } catch (error) {
    groupSubmitting.value = false;
    uni.hideLoading();
    const title = typeof error === 'string' ? error.replace(/^HTTP \d+:\s*/, '') : '操作失败，请重试';
    uni.showToast({ title, icon: 'none' });
  }
};

const saveDeviceGroup = () => {
  if (groupCandidateLoading.value || groupCandidateError.value) return;
  const name = groupName.value.trim();
  const id = editingGroup.value?.id;
  if (!name) return uni.showToast({ title: '请输入分组名称', icon: 'none' });
  if (!id && !selectedGroupDeviceIds.value.length) {
    return uni.showToast({ title: '请至少选择一台设备', icon: 'none' });
  }
  const data = { name, deviceIds: [...selectedGroupDeviceIds.value] };
  return id
    ? submitGroupChange(() => http.put(`${currentGroups.value.url}/${id}`, data), '分组已更新')
    : submitGroupChange(() => http.post(currentGroups.value.url, data), '分组创建成功');
};

const confirmDeleteGroup = () => {
  const group = editingGroup.value;
  if (!group || groupSubmitting.value) return;
  uni.showModal({
    title: '删除分组',
    content: `确定删除“${group.name}”吗？组内设备仍保留在“全部设备”中，其他分组不受影响。`,
    confirmText: '删除',
    confirmColor: '#FF4D4F',
    success: res => {
      if (!res.confirm || editingGroup.value?.id !== group.id) return;
      submitGroupChange(async () => {
        await http.delete(`${currentGroups.value.url}/${group.id}`);
        return null;
      }, '分组已删除');
    }
  });
};

const DEVICE_ACTION_COMMANDS = {
  start: '$h=1',
  pause: '$h=0'
};

const findMetricValue = (rawData, names) => {
  const raw = String(rawData || '');
  const match = raw.match(new RegExp(`(?:^|[|\\r\\n])(?:${names.join('|')})\\s*[:=]\\s*(-?\\d+(?:\\.\\d+)?)`, 'i'));
  return match ? Number(match[1]) : null;
};

const getCsqSignalLevel = (value) => {
  const csq = Number(value);
  if (!Number.isFinite(csq) || csq < 0 || csq > 31) return 0;
  if (csq >= 24) return 3;
  if (csq >= 17) return 2;
  if (csq >= 13) return 1;
  return 0;
};

const getTripProgressPart = (value, index) => String(value || '--').split('/')[index] || '--';

const parseRunState = (rawData) => {
  const raw = String(rawData || '');
  const carMatch = raw.match(/(?:^|[|\r\n])\s*Car\s*:\s*([^|\r\n]+)/i);
  const carState = carMatch ? carMatch[1].trim() : '';
  const stateMatch = carState.match(/^(Unreturn|Pause|Wait|Waiting|Running|Return|Returning|Returnning|Idle|A-B|B-A)(?=$|[\s(:])/i);
  const stateKeyword = stateMatch ? stateMatch[1].toLowerCase() : '';
  if (stateKeyword === 'pause') {
    return { runState: 'paused', runStateLabel: '暂停' };
  }
  if (stateKeyword === 'wait' || stateKeyword === 'waiting') {
    return { runState: 'running', runStateLabel: '等待中' };
  }
  if (stateKeyword === 'running' || stateKeyword === 'a-b' || stateKeyword === 'b-a') {
    return { runState: 'running', runStateLabel: '运行中' };
  }
  if (stateKeyword === 'idle' || stateKeyword === 'unreturn') {
    return { runState: 'idle', runStateLabel: '空闲' };
  }
  if (stateKeyword === 'return' || stateKeyword === 'returning' || stateKeyword === 'returnning') {
    return { runState: 'returning', runStateLabel: '归位中' };
  }
    return { runState: 'unknown', runStateLabel: '未知' };
};

const formatAbnormalStatus = (rawData) => {
  const batteryAlarmMap = {
    0: '正常', 1: '电池已充满', 2: '电流过高', 3: '电池已拔出', 4: '电压过高', 5: '电流过低', 6: '电池电压过低', 7: '充电失控', 8: '充电失控'
  };
  const fanAlarmMap = {
    0: '正常', 1: '风扇1低于阈值', 2: '风扇2低于阈值', 3: '双风扇低于阈值', 5: '风扇异常', 6: '充电器异常'
  };
  const batteryAlarm = findMetricValue(rawData, ['BatAlarm']);
  const fanAlarm = findMetricValue(rawData, ['FanAlarm']);
  if (batteryAlarm === null || fanAlarm === null) {
    return { abnormalStatus: '--', hasAlarm: false };
  }
  const alarms = [];
  if (batteryAlarm !== 0) alarms.push(batteryAlarmMap[batteryAlarm] || `未知(${batteryAlarm})`);
  if (fanAlarm !== 0) alarms.push(fanAlarmMap[fanAlarm] || `未知(${fanAlarm})`);
  return {
    abnormalStatus: alarms.length > 0 ? alarms.join('；') : '无异常',
    hasAlarm: alarms.length > 0
  };
};

const parseDeviceMetrics = (result) => {
  const rawData = typeof result?.data === 'string' ? result.data : '';
  const tripMatch = rawData.match(/(?:^|[|\r\n])\s*Trip\s*:\s*([^|\r\n]+)/i);
  return {
    battery: findMetricValue(rawData, ['BatLevel']),
    current: findMetricValue(rawData, ['I_Chg']),
    csq: findMetricValue(rawData, ['CSQ']),
    tripProgress: tripMatch ? tripMatch[1].trim() : '--',
    ...formatAbnormalStatus(rawData),
    ...parseRunState(rawData),
    rawData,
    timestamp: result?.timestamp || ''
  };
};

const fetchBoundDeviceStatuses = async (devices) => {
  const currentDevices = Array.isArray(devices) ? devices : [];
  if (currentDevices.length === 0) return;

  currentDevices.forEach(device => {
    device.statusLoading = true;
    device.statusError = '';
    device.csq = null;
    device.csqSignalLevel = 0;
    device.tripProgress = '--';
    if (device.abnormalStatus === '异常') {
      device.abnormalStatus = '--';
      device.hasAlarm = false;
    }
  });

  const queryStatus = async () => {
    try {
      const result = await http.post('/api/devices/batchQueryStatus', {
        deviceCodes: currentDevices.map(device => device.deviceCode),
        timeout: 5000
      }, { timeout: 8000 });
      const statusMap = new Map((result?.results || []).map(item => [item.deviceCode, item]));

      currentDevices.forEach(device => {
        const status = statusMap.get(device.deviceCode);
        if (!status?.success) {
          device.online = 0;
          device.statusError = status?.error || '设备状态获取失败';
          device.runState = 'unknown';
          device.runStateLabel = '未知';
          return;
        }
        device.online = 1;
        const metrics = parseDeviceMetrics(status);
        device.battery = metrics.battery;
        device.current = metrics.current;
        device.csq = metrics.csq;
        device.csqSignalLevel = getCsqSignalLevel(metrics.csq);
        device.abnormalStatus = metrics.abnormalStatus;
        device.hasAlarm = metrics.hasAlarm;
        device.runState = metrics.runState;
        device.runStateLabel = metrics.runStateLabel;
        device.tripProgress = metrics.tripProgress;
        device.rawStatusData = metrics.rawData;
        device.statusTimestamp = metrics.timestamp;
      });
    } catch (error) {
      currentDevices.forEach(device => {
        device.online = 0;
        device.runState = 'unknown';
        device.runStateLabel = '未知';
        device.statusError = typeof error === 'string' ? error : '设备状态获取失败';
      });
    } finally {
      currentDevices.forEach(device => {
        device.statusLoading = false;
      });
    }
  };

  const request = boundStatusQueue.then(queryStatus, queryStatus);
  boundStatusQueue = request.catch(() => {});
  return request;
};

const getDeviceActionLabel = (device) => {
  if (device.switchLoading) return '操作中';
  if (device.runState === 'returning' || device.runState === 'unknown') return '不可操作';
  if (device.runState === 'running') return '暂停';
  return device.runState === 'paused' ? '继续' : '开始';
};

const handleDeviceAction = async (device) => {
  if (device.online !== 1) {
    uni.showToast({ title: '设备离线，无法操作', icon: 'none' });
    return;
  }
  if (device.statusLoading || device.runState === 'unknown' || device.runState === 'returning') {
    uni.showToast({ title: device.runState === 'returning' ? '设备归位中，请稍后操作' : '设备状态未确认，暂不可操作', icon: 'none' });
    return;
  }
  if (device.switchLoading) return;

  const action = device.runState === 'running' ? 'pause' : 'start';
  const command = DEVICE_ACTION_COMMANDS[action];

  device.switchLoading = true;
  try {
    await http.post('/api/devices/command', {
      deviceCode: device.deviceCode,
      type: 'send',
      params: { data: command },
      timeout: 10000
    }, { timeout: 12000 });
    device.runState = action === 'start' ? 'running' : 'paused';
    device.runStateLabel = action === 'start' ? '运行中' : '暂停';
    await fetchBoundDeviceStatuses([device]);
    uni.showToast({ title: action === 'start' ? '已下发开始指令' : '已下发暂停指令', icon: 'success' });
  } catch (error) {
    uni.showToast({
      title: typeof error === 'string' ? error : '操作失败',
      icon: 'none'
    });
  } finally {
    device.switchLoading = false;
  }
};

const formatMetric = (value, unit) => {
  if (value === null || value === undefined || value === '') return '--';
  return unit ? `${value} ${unit}` : String(value);
};

const formatBatteryLevel = (value) => {
  if (value === null || value === undefined || value === '') return '--';
  return `${value}%`;
};

const getMetricValueClass = (value, type) => {
  if (value === null || value === undefined || value === '') return '';

  const metric = Number(value);
  if (!Number.isFinite(metric)) return '';

  if (type === 'current') {
    if (metric < 5) return 'metric-value-danger';
    if (metric < 10) return 'metric-value-warning';
  } else if (type === 'voltage' && metric < 180) {
    return 'metric-value-danger';
  }

  return 'metric-value-success';
};

let boundRequest = 0;
const fetchBoundDevices = async ({ throwOnError = false, refreshSummaryAfterStatus = true } = {}) => {
  const request = ++boundRequest;
  boundLoading.value = true;
  try {
    const params = {
      page: boundPage.value,
      pageSize: DEVICE_PAGE_SIZE
    };
    const groupId = groups.value.bound.selectedId;
    if (groupId !== 'all') params.groupId = groupId;

    const result = await http.get('/api/users/devices', params);
    if (request !== boundRequest) return;
    boundTotal.value = Number(result?.total) || 0;
    if (groupId === 'all') allBoundTotal.value = boundTotal.value;
    boundTotalPages.value = Number(result?.totalPages) || 0;
    boundDevices.value = (Array.isArray(result?.list) ? result.list : []).map(device => ({
      ...device,
      online: 0,
      battery: null,
      current: null,
      csq: null,
      csqSignalLevel: 0,
      abnormalStatus: '--',
      hasAlarm: false,
      statusLoading: true,
      statusError: '',
      rawStatusData: '',
      statusTimestamp: '',
      runState: 'unknown',
      runStateLabel: '检测中',
      tripProgress: '--',
      switchLoading: false
    }));
    // 卡片先显示，再异步查询当前页设备的实时状态；查询结果会同步回顶部汇总。
    if (refreshSummaryAfterStatus) {
      fetchBoundDeviceStatuses(boundDevices.value).finally(fetchDeviceSummary);
    } else {
      fetchBoundDeviceStatuses(boundDevices.value);
    }
  } catch (e) {
    if (request !== boundRequest) return;
    boundDevices.value = [];
    boundTotal.value = 0;
    boundTotalPages.value = 0;
    if (!throwOnError) deviceSummary.value = createEmptyDeviceSummary();
    if (throwOnError) throw e;
  } finally {
    if (request === boundRequest) boundLoading.value = false;
  }
};

// ============ 蓝牙扫描（copy from index.vue）============
const editModalVisible = ref(false);
const editDeviceName = ref('');
const editingItem = ref(null);
const devices = ref([]);
const appVersion = ref('');

const BluetoothAdapter = plus.android.importClass("android.bluetooth.BluetoothAdapter");
const BluetoothDevice = plus.android.importClass("android.bluetooth.BluetoothDevice");
const IntentFilter = plus.android.importClass('android.content.IntentFilter');
let BAdapter = null;
let receiver = null;
let isConnecting = false;
let isRequestingBluetoothPermission = false;

const waitForDiscoveryStopped = (timeout = 1500) => new Promise(resolve => {
  const startedAt = Date.now();
  const check = () => {
    let isDiscovering = false;
    try { isDiscovering = BAdapter && BAdapter.isDiscovering(); } catch (e) { }
    if (!isDiscovering || Date.now() - startedAt >= timeout) return resolve();
    setTimeout(check, 100);
  };
  check();
});

const getConnectErrorMessage = (error) => {
  const message = String(error?.message || error || '');
  if (/permission|securityexception/i.test(message)) return '蓝牙权限不足，请检查系统授权';
  if (/timeout|timed out|read failed|socket might closed/i.test(message)) return '连接超时，请确认设备可连接后重试';
  return '连接失败，请确认设备已配对且在附近';
};

const getSignalLevel = (rssi) => {
  if (rssi >= -50) return 4;
  if (rssi >= -70) return 3;
  if (rssi >= -85) return 2;
  if (rssi < 0) return 1;
  return 0;
};

const getSignalColor = (level) => {
  if (level >= 3) return '#52C41A';
  if (level === 2) return '#FAAD14';
  if (level === 1) return '#FF4D4F';
  return '#E0E0E0';
};

const toBluetoothDevice = device => {
  const name = device.deviceName || device.deviceCode;
  return {
    id: device.id, name, initialName: name, deviceCode: device.deviceCode,
    remarkName: device.remarkName || name,
    mac: device.mac,
    canConnect: false,
    isAbnormal: name.startsWith('HF-SPP') || name.startsWith('JDY'),
    rssi: 0, signalLevel: 0, signalColor: '#E0E0E0',
    show: 'none'
  };
};

const filteredBluetoothDevices = computed(() => {
  const { selectedId, list } = groups.value.bluetooth;
  if (selectedId === 'all') return devices.value;
  const ids = new Set(list.find(group => group.id === selectedId)?.deviceIds || []);
  return devices.value.filter(device => ids.has(device.id));
});
// 扫描和统计覆盖整个分组，先按可连接状态和名称排序，再取当前页。
const requestedBluetoothPage = ref(1);
const bluetoothTotalPages = computed(() => Math.ceil(filteredBluetoothDevices.value.length / DEVICE_PAGE_SIZE));
const bluetoothPage = computed(() => Math.min(requestedBluetoothPage.value, bluetoothTotalPages.value || 1));
const pagedBluetoothDevices = computed(() => {
  const start = (bluetoothPage.value - 1) * DEVICE_PAGE_SIZE;
  return sortBluetoothDevices(filteredBluetoothDevices.value).slice(start, start + DEVICE_PAGE_SIZE);
});
const connectableCount = computed(() => filteredBluetoothDevices.value.filter(d => d.canConnect).length);

const startSilentScan = () => {
  if (isRequestingBluetoothPermission) return;
  if (!BAdapter) BAdapter = BluetoothAdapter.getDefaultAdapter();
  if (!BAdapter) return;
  if (!BAdapter.isEnabled()) return uni.showToast({ title: '请开启蓝牙', icon: 'none' });

  // 与“添加蓝牙设备”页面保持一致：Android 11 及以下需要开启定位服务。
  const BuildVersion = plus.android.importClass('android.os.Build$VERSION');
  const sdkVersion = Number(BuildVersion.SDK_INT);
  if (sdkVersion < 31) {
    const Context = plus.android.importClass('android.content.Context');
    const LocationManager = plus.android.importClass('android.location.LocationManager');
    const main = plus.android.runtimeMainActivity();
    const locationService = main.getSystemService(Context.LOCATION_SERVICE);
    if (!locationService.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
      uni.showModal({
        title: '提示',
        content: '请在系统设置中开启定位服务(GPS)后搜索',
        showCancel: false
      });
      return;
    }
  }

  const permissions = sdkVersion >= 31
    ? ['android.permission.BLUETOOTH_SCAN', 'android.permission.BLUETOOTH_CONNECT']
    : ['android.permission.ACCESS_FINE_LOCATION'];

  isRequestingBluetoothPermission = true;
  plus.android.requestPermissions(
    permissions,
    e => {
      isRequestingBluetoothPermission = false;
      if (!pageVisible || activeTab.value !== 'bluetooth') return;
      if (e.deniedPresent.length > 0 || e.deniedAlways.length > 0) {
        uni.showToast({ title: sdkVersion >= 31 ? '需附近设备权限' : '需定位权限', icon: 'none' });
        return;
      }
      waitForDiscoveryStopped().then(() => {
        if (pageVisible && activeTab.value === 'bluetooth' && !receiver && !isConnecting) doScan();
      });
    },
    e => {
      isRequestingBluetoothPermission = false;
      if (!pageVisible || activeTab.value !== 'bluetooth') return;
      console.error('[蓝牙权限申请失败]', e);
      uni.showToast({ title: '蓝牙权限申请失败', icon: 'none' });
    }
  );
};

const doScan = () => {
  receiver = plus.android.implements('io.dcloud.android.content.BroadcastReceiver', {
    onReceive: (context, intent) => {
      plus.android.importClass(intent);
      const action = intent.getAction();
      if (action === BluetoothDevice.ACTION_FOUND) {
        const device = intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE);
        const name = device.getName();
        const mac = device.getAddress();
        const isTarget = name && (
          name.startsWith('HF-SPP') ||
          name.startsWith('LY-SPP') ||
          name.startsWith('JDY')
        );
        if (isTarget) {
          const match = devices.value.find(d => normalizeMac(d.mac) === normalizeMac(mac));
          if (!match) return;
          const rssi = intent.getShortExtra(BluetoothDevice.EXTRA_RSSI, 0);
          match.canConnect = true;
          match.rssi = rssi;
          match.signalLevel = getSignalLevel(rssi);
          match.signalColor = getSignalColor(match.signalLevel);
        }
      } else if (action === BluetoothAdapter.ACTION_DISCOVERY_FINISHED && !BAdapter.isDiscovering()) {
        stopSilentScan();
      }
    }
  });

  const filter = new IntentFilter();
  filter.addAction(BluetoothDevice.ACTION_FOUND);
  filter.addAction(BluetoothAdapter.ACTION_DISCOVERY_FINISHED);
  plus.android.runtimeMainActivity().registerReceiver(receiver, filter);
  scanning.value = !!BAdapter.startDiscovery();
  if (!scanning.value) {
    stopSilentScan();
    uni.showToast({ title: '蓝牙搜索启动失败，请重试', icon: 'none' });
  }
};

const stopSilentScan = () => {
  scanning.value = false;
  if (!receiver) return;
  try { plus.android.runtimeMainActivity().unregisterReceiver(receiver); } catch (e) { }
  receiver = null;
  try { if (BAdapter?.isDiscovering()) BAdapter.cancelDiscovery(); } catch (e) { }
};

const handleBoundDeviceNameUpdated = (payload) => {
  const device = boundDevices.value.find(item => item.deviceCode === payload?.deviceCode);
  if (device) device.remarkName = payload.remarkName || null;
};

onMounted(() => {
  uni.$on('UPDATE_NETWORK_DEVICE_NAME', handleBoundDeviceNameUpdated);
  uni.getSystemInfo({
    success: (res) => { appVersion.value = res.appWgtVersion; }
  });
});

const bluetoothLoading = ref(false);
const devicePage = computed(() => isBluetoothTab.value ? bluetoothPage.value : boundPage.value);
const deviceTotalPages = computed(() => isBluetoothTab.value ? bluetoothTotalPages.value : boundTotalPages.value);
const showDevicePagination = computed(() => isBluetoothTab.value
  ? !bluetoothLoading.value && bluetoothTotalPages.value > 0
  : !boundLoading.value && boundTotal.value > 0);

const changeDevicePage = async page => {
  if (!showDevicePagination.value || page < 1 || page > deviceTotalPages.value) return;
  if (isBluetoothTab.value) {
    pagedBluetoothDevices.value.forEach(device => { device.show = 'none'; });
    requestedBluetoothPage.value = page;
    return;
  }
  boundPage.value = page;
  await fetchBoundDevices();
};

let bluetoothRequest = 0;
const refreshBluetooth = async () => {
  const request = ++bluetoothRequest;
  fetchDeviceGroups(false, 'bluetooth');
  bluetoothLoading.value = true;
  stopSilentScan();
  devices.value = [];
  try {
    const list = await fetchAccountDevices();
    if (request !== bluetoothRequest || !pageVisible || activeTab.value !== 'bluetooth') return;
    devices.value = list.map(toBluetoothDevice);
    if (list.some(item => item.mac)) startSilentScan();
  } catch {
    if (request === bluetoothRequest && pageVisible) uni.showToast({ title: '蓝牙设备列表获取失败', icon: 'none' });
  } finally {
    if (request === bluetoothRequest) bluetoothLoading.value = false;
  }
};

const switchTab = tab => {
  if (activeTab.value === tab || groupModalVisible.value) return;
  groupDropdownVisible.value = false;
  activeTab.value = tab;
  if (tab === 'bluetooth') refreshBluetooth();
  else stopSilentScan();
};

let importStarted = false;
onShow(() => {
  pageVisible = true;
  const initialList = fetchBoundDevices();
  if (!importStarted) {
    importStarted = true;
    // 迁移与首屏加载并行，完成后只刷新一次。
    Promise.all([initialList, importCachedBluetoothDevices()]).then(([, changed]) => {
      if (!changed || !pageVisible) return;
      fetchBoundDevices();
      if (activeTab.value === 'bluetooth' && !isConnecting) refreshBluetooth();
    }).catch(error => console.warn('历史蓝牙设备导入失败', error?.message));
  }
  fetchDeviceSummary();
  fetchDeviceGroups();
  // 从设备详情返回时释放旧连接
  try { getApp().globalData?.sppSocket?.close(); getApp().globalData.sppSocket = null; } catch (e) { }
  if (activeTab.value === 'bluetooth') refreshBluetooth();
});

onHide(() => {
  pageVisible = false;
  stopSilentScan();
});
onUnmounted(() => {
  pageVisible = false;
  stopSilentScan();
  uni.$off('UPDATE_NETWORK_DEVICE_NAME', handleBoundDeviceNameUpdated);
});

// ============ 滑动操作 ============
const swipeOptions = ref([
  { text: '编辑', style: { backgroundColor: '#FF8C00', fontSize: '14px' } },
  { text: '解绑', style: { backgroundColor: '#FF4D4F', fontSize: '14px' } }
]);

const onSwipeClick = (e, item) => {
  if (e.index === 1) {
    item.show = 'none';
    selectedUnbindDevice.value = item;
    confirmUnbindDevice();
  } else if (e.index === 0) {
    editingItem.value = item; editDeviceName.value = item.remarkName || ''; editModalVisible.value = true; item.show = 'none';
  }
};

const closeEditModal = () => { editModalVisible.value = false; devices.value.forEach(d => d.show = 'none'); };

const confirmEdit = async () => {
  const item = editingItem.value;
  const newName = editDeviceName.value.trim() || item.initialName;
  try {
    await http.post('/api/users/updateDeviceRemark', { deviceCode: item.deviceCode, remarkName: newName });
    item.remarkName = newName;
    handleBoundDeviceNameUpdated({ deviceCode: item.deviceCode, remarkName: newName });
  } catch (error) {
    uni.showToast({ title: typeof error === 'string' ? error : '备注名称保存失败', icon: 'none' });
    return;
  }
  uni.showToast({ title: '备注名称已保存', icon: 'success' });
  closeEditModal();
};

const toDeviceDetail = item => {
  if (shouldIgnoreCardClick()) return;
  if (!item.mac) return addDevice();
  if (!item.canConnect) return uni.showToast({ title: '设备不可连', icon: 'none' });
  if (isConnecting) return;
  isConnecting = true;
  stopSilentScan();
  uni.showLoading({ title: '正在连接...', mask: true });
  waitForDiscoveryStopped().then(() => {
    let socket = null;
    try {
      try { getApp().globalData?.sppSocket?.close(); } catch (e) { }
      getApp().globalData.sppSocket = null;
      if (!BAdapter) BAdapter = BluetoothAdapter.getDefaultAdapter();
      const remoteDevice = BAdapter.getRemoteDevice(item.mac);
      plus.android.importClass(remoteDevice);
      const UUID = plus.android.importClass("java.util.UUID");
      socket = remoteDevice.createRfcommSocketToServiceRecord(UUID.fromString("00001101-0000-1000-8000-00805F9B34FB"));
      plus.android.importClass(socket);
      socket.connect();
      if (!socket.isConnected()) throw new Error('Socket 未连接');
      getApp().globalData.sppSocket = socket;
      uni.navigateTo({ url: `/pages/deviceState/index?name=${encodeURIComponent(item.remarkName || '未知设备')}&initialName=${encodeURIComponent(item.initialName || item.name)}&remarkName=${encodeURIComponent(item.remarkName || '')}&account=1&source=bound&deviceCode=${encodeURIComponent(item.deviceCode || '')}&mac=${item.mac}` });
    } catch (e) {
      console.error('[蓝牙连接失败]', e);
      try { socket?.close(); } catch (closeError) { }
      uni.showToast({ title: getConnectErrorMessage(e), icon: 'none' });
    } finally {
      isConnecting = false;
      uni.hideLoading();
    }
  });
};

const goMine = () => { uni.navigateTo({ url: '/pages/mine/index' }); };

const addDevice = () => { stopSilentScan(); uni.navigateTo({ url: '/pages/index/bluetooth?account=1' }); };

const handleManualRefresh = async () => {
  if (activeTab.value === 'bluetooth') return refreshBluetooth();
  if (manualRefreshLoading.value) return;
  manualRefreshLoading.value = true;
  uni.showLoading({ title: '正在刷新...', mask: true });
  try {
    const results = await Promise.allSettled([
      fetchBoundDevices({ throwOnError: true, refreshSummaryAfterStatus: false }),
      fetchDeviceSummary(true),
      fetchDeviceGroups(true),
    ]);
    const failedNames = ['设备列表', '设备统计', '设备分组'].filter((name, index) => results[index].status === 'rejected');
    if (failedNames.length === 0) uni.showToast({ title: '刷新成功', icon: 'success' });
    else uni.showToast({ title: `${failedNames.join('、')}刷新失败`, icon: 'none' });
  } catch (error) {
    uni.showToast({ title: '刷新失败', icon: 'none' });
  } finally {
    uni.hideLoading();
    manualRefreshLoading.value = false;
  }
};

const fetchAllSelectedBoundDeviceCodes = async () => {
  const baseParams = { page: 1, pageSize: 100 };
  if (groups.value.bound.selectedId !== 'all') baseParams.groupId = groups.value.bound.selectedId;

  const firstPage = await http.get('/api/users/devices', baseParams);
  const devices = Array.isArray(firstPage?.list) ? [...firstPage.list] : [];
  const totalPages = Number(firstPage?.totalPages) || 0;

  for (let page = 2; page <= totalPages; page += 1) {
    const result = await http.get('/api/users/devices', { ...baseParams, page });
    if (Array.isArray(result?.list)) devices.push(...result.list);
  }

  return [...new Set(devices.map(device => String(device?.deviceCode || '').trim()).filter(Boolean))];
};

const sendBatchDeviceCommand = async (command, actionLabel) => {
  if (batchCommandLoading.value) return;

  batchCommandLoading.value = true;
  uni.showLoading({ title: `正在全部${actionLabel}...`, mask: true });
  let message;
  try {
    const deviceCodes = await fetchAllSelectedBoundDeviceCodes();
    if (deviceCodes.length === 0) throw new Error('暂无可操作设备');
    const result = await http.post('/api/devices/batchCommand', {
      deviceCodes,
      type: 'send',
      // 批量透传按协议原样下发，不附加换行符。
      params: { data: command }
    });
    const summary = [`已提交 ${result.total} 台`];
    if (result.failedCount) summary.push(`失败 ${result.failedCount} 台`);
    if (result.upgradingCount) summary.push(`升级中跳过 ${result.upgradingCount} 台`);
    message = summary.join('，');
  } catch (error) {
    message = typeof error === 'string' ? error : error?.message || `全部${actionLabel}失败`;
  } finally {
    batchCommandLoading.value = false;
    uni.hideLoading();
  }
  uni.showToast({ title: message, icon: 'none' });
};

const turnAllOn = () => sendBatchDeviceCommand('$h=1\n', '开始');

const turnAllOff = () => sendBatchDeviceCommand('$h=0\n', '暂停');

const translateAll = () => sendBatchDeviceCommand('$r', '平移');

const unbindDialogVisible = ref(false);
const deviceActionsVisible = ref(false);
const unbindingDevice = ref(false);
const selectedUnbindDevice = ref(null);
let suppressCardClickUntil = 0;
const shouldIgnoreCardClick = () => deviceActionsVisible.value || unbindDialogVisible.value || unbindingDevice.value || Date.now() < suppressCardClickUntil;

const closeDeviceActions = () => {
  if (unbindingDevice.value) return;
  deviceActionsVisible.value = false;
  unbindDialogVisible.value = false;
  selectedUnbindDevice.value = null;
  suppressCardClickUntil = Date.now() + 800;
};

const showDeviceActions = (item) => {
  suppressCardClickUntil = Date.now() + 800;
  if (deviceActionsVisible.value || unbindDialogVisible.value || unbindingDevice.value) return;
  if (!item?.deviceCode) {
    uni.showToast({ title: '设备编号缺失', icon: 'none' });
    return;
  }
  selectedUnbindDevice.value = item;
  deviceActionsVisible.value = true;
};

const confirmUnbindDevice = () => {
  deviceActionsVisible.value = false;
  unbindDialogVisible.value = true;
};

const unbindSelectedDevice = async () => {
  if (unbindingDevice.value || !selectedUnbindDevice.value?.deviceCode) return;
  const deviceCode = selectedUnbindDevice.value.deviceCode;
  unbindingDevice.value = true;
  try {
    await http.post('/api/users/unbindDevice', { deviceCode });
  } catch (error) {
    unbindingDevice.value = false;
    uni.showToast({ title: typeof error === 'string' ? error : '解绑失败', icon: 'none' });
    return;
  }
  devices.value = devices.value.filter(device => device.deviceCode !== deviceCode);
  boundDevices.value = boundDevices.value.filter(device => device.deviceCode !== deviceCode);
  boundPage.value = 1;
  const results = await Promise.allSettled([
    fetchBoundDevices({ throwOnError: true }),
    fetchDeviceSummary(true),
    fetchDeviceGroups(true),
    ...(isBluetoothTab.value ? [fetchDeviceGroups(true, 'bluetooth')] : [])
  ]);
  unbindingDevice.value = false;
  closeDeviceActions();
  const refreshFailed = results.some(result => result.status === 'rejected');
  uni.showToast({ title: refreshFailed ? '已解绑，请刷新列表' : '已解绑', icon: refreshFailed ? 'none' : 'success' });
};

const toBoundDevice = (item) => {
  if (shouldIgnoreCardClick()) return;
  if (item?.statusLoading) {
    uni.showToast({ title: '正在检测设备状态，请稍后进入', icon: 'none' });
    return;
  }
  if (item?.online !== 1) {
    uni.showToast({ title: '设备离线，无法进入详情', icon: 'none' });
    return;
  }
  if (!item?.deviceCode) {
    uni.showToast({ title: '设备编号缺失', icon: 'none' });
    return;
  }

  const name = item.remarkName || '--';
  uni.navigateTo({
    url: `/pages/networkDeviceState/index?from=device-list&deviceCode=${encodeURIComponent(item.deviceCode)}&name=${encodeURIComponent(name)}&remarkName=${encodeURIComponent(item.remarkName || '')}`
  });
};
</script>

<style lang="scss" scoped>
.page-wrapper {
  display: flex;
  flex-direction: column;
  height: 100vh;
  width: 100%;
  background-color: #F6F7FB;
  overflow: hidden;
}

/* ===== 顶部（copy from index.vue）===== */
.mask-content {
  position: relative;
  z-index: 100;
  flex-shrink: 0;
  padding: 0 30rpx;
  box-sizing: border-box;
  padding-top: calc(var(--status-bar-height) + 40rpx);
  background: radial-gradient(circle at top right, $primary-color, $primary-dark);
  border-radius: 0 0 60rpx 60rpx;
  box-shadow: 0 10rpx 40rpx rgba($primary-color, 0.2);
}

.header {
  margin-bottom: 40rpx;
}

.header-main {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12rpx;
}

.header-actions {
  display: flex;
  align-items: center;
}

.header-actions .refresh-btn {
  margin-left: 10rpx;
}

.page-title {
  font-size: 48rpx;
  font-weight: 700;
  color: #FFFFFF;
  letter-spacing: 2rpx;
}

.refresh-btn {
  font-size: 28rpx;
  font-weight: 600;
  color: #fff;
  padding: 10rpx 28rpx;
  background: rgba(255, 255, 255, 0.25);
  border-radius: 30rpx;
}

.page-subtitle {
  font-size: 24rpx;
  color: rgba(255, 255, 255, 0.8);
}

.summary-board {
  background-color: #FFFFFF;
  border-radius: 32rpx;
  padding: 40rpx 0;
  display: flex;
  box-shadow: 0 15rpx 35rpx rgba(0, 0, 0, 0.08);
  margin-bottom: -15rpx;
  position: relative;
  z-index: 10;
}

.summary-item {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  position: relative;
}

.summary-item.border-line::before,
.summary-item.border-line::after {
  content: '';
  position: absolute;
  top: 20%;
  bottom: 20%;
  width: 2rpx;
  background-color: #F2F2F2;
}

.summary-item.border-line::before { left: 0; }
.summary-item.border-line::after { right: 0; }

.num {
  font-size: 40rpx;
  font-weight: 700;
  color: #333;
  margin-bottom: 8rpx;
}

.num.highlight { color: $primary-color; }
.num.warning { color: #FF4D4F; }

.label {
  font-size: 22rpx;
  color: #999;
}

.device-tabs {
  position: relative;
  display: flex;
  flex-shrink: 0;
  margin: 46rpx 30rpx 0;
  padding: 8rpx;
  border-radius: 26rpx;
  background: #FFFFFF;
  box-shadow: 0 6rpx 20rpx rgba(45, 49, 57, 0.05);

  &::before {
    content: '';
    position: absolute;
    top: 8rpx;
    bottom: 8rpx;
    left: 8rpx;
    width: calc(50% - 8rpx);
    border-radius: 20rpx;
    background: linear-gradient(135deg, $primary-color, $primary-dark);
    box-shadow: 0 3rpx 10rpx rgba($primary-color, 0.22);
    transition: transform 0.2s ease-out;
  }

  &.bluetooth-active::before { transform: translateX(100%); }
}

.device-tab {
  position: relative;
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 76rpx;
  color: #5E6166;
  font-size: 30rpx;
  font-weight: 500;
  transition: color 0.2s ease-out;

  &.active {
    color: #FFFFFF;
    font-weight: 700;
  }
}

.tab-signal {
  display: flex;
  align-items: flex-end;
  margin-right: 12rpx;

  view {
    width: 5rpx;
    border-radius: 2rpx;
    background: currentColor;

    & + view { margin-left: 3rpx; }
    &:nth-child(1) { height: 9rpx; }
    &:nth-child(2) { height: 15rpx; }
    &:nth-child(3) { height: 21rpx; }
    &:nth-child(4) { height: 27rpx; }
  }
}

.tab-bluetooth {
  margin-right: 8rpx;
  font-size: 36rpx;
}

/* ===== 滚动区域 ===== */
.main-scroll {
  flex: 1;
  height: 0;
  overflow-y: auto;
  padding: 0 30rpx;
  box-sizing: border-box;
}

.scroll-inner {
  padding-bottom: 20rpx;
}

/* ===== 通用区块 ===== */
.section {
  margin-top: 22rpx;
}

.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 20rpx;
}

.device-section {
  position: relative;
}

.device-controls {
  margin-bottom: 24rpx;
  padding: 16rpx 22rpx 22rpx;
  border-radius: 28rpx;
  background: #FFFFFF;
  box-shadow: 0 6rpx 20rpx rgba(45, 49, 57, 0.04);
}

.bluetooth-controls {
  padding-bottom: 16rpx;
  margin-bottom: 16rpx;
}

.section-actions {
  display: flex;
  align-items: center;
}

.group-total {
  flex-shrink: 0;
  margin-left: 18rpx;
  font-size: 24rpx;
  color: #858C99;
}

.group-select {
  position: relative;
  min-width: 0;
  max-width: 48%;
  height: 68rpx;
  display: flex;
  align-items: center;

  &.open {
    z-index: 1002;
    .group-select-text { color: $primary-color; }

    .group-select-arrow {
      transform: rotate(225deg);
      margin-top: 5rpx;
    }
  }
}

.group-select-text {
  flex: 1;
  min-width: 0;
  font-size: 30rpx;
  font-weight: 600;
  line-height: 40rpx;
  color: #2D3139;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.group-select-arrow {
  width: 10rpx;
  height: 10rpx;
  flex-shrink: 0;
  margin-left: 12rpx;
  margin-top: -5rpx;
  border-right: 3rpx solid #969CA7;
  border-bottom: 3rpx solid #969CA7;
  transform: rotate(45deg);
  transition: transform 0.18s ease, margin-top 0.18s ease;
}

.group-dropdown {
  position: absolute;
  left: 0;
  top: 70rpx;
  width: 340rpx;
  max-height: 420rpx;
  padding: 10rpx;
  border: 1rpx solid #ECEEF2;
  border-radius: 20rpx;
  background: #FFFFFF;
  box-sizing: border-box;
  overflow-y: auto;
  box-shadow: 0 16rpx 40rpx rgba(45, 49, 57, 0.14);
  z-index: 1003;
}

.group-option {
  min-height: 68rpx;
  padding: 0 18rpx;
  border-radius: 14rpx;
  display: flex;
  align-items: center;
  justify-content: space-between;

  &.selected {
    background: #FFF4E6;

    .group-option-name,
    .group-option-count {
      color: $primary-color;
      font-weight: 600;
    }
  }

  &:active {
    background: #F6F7F9;
  }
}

.group-option-name {
  flex: 1;
  min-width: 0;
  font-size: 24rpx;
  color: #4A4E55;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.group-option-count {
  margin-left: 16rpx;
  font-size: 21rpx;
  color: #AAB0BB;
}

.group-option-empty {
  padding: 24rpx 16rpx;
  text-align: center;
  font-size: 22rpx;
  color: #AAB0BB;
}

.group-dropdown-mask {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 1000;
}

.batch-row {
  display: flex;
  margin-top: 14rpx;
}

.batch-btn {
  flex: 1;
  height: 76rpx;
  background: linear-gradient(135deg, $primary-color, $primary-dark);
  border-radius: 18rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 6rpx 20rpx rgba($primary-color, 0.2);
  margin-right: 16rpx;

  &:last-child { margin-right: 0; }

  .batch-btn-text {
    font-size: 26rpx;
    font-weight: 600;
    color: #FFFFFF;
  }

  &.batch-btn-off {
    background: #F0F1F5;
    box-shadow: none;

    .batch-btn-text { color: #5E6166; }
  }

  &.batch-btn-translate {
    background: $primary-light;
    box-shadow: inset 0 0 0 2rpx rgba($primary-color, 0.3);

    .batch-btn-text { color: $primary-dark; }
  }

  &:active { opacity: 0.85; transform: scale(0.98); }

  &.disabled {
    opacity: 0.5;
    pointer-events: none;
  }
}

.section-count {
  font-size: 24rpx;
  color: #AAB0BB;
}

.group-actions {
  display: flex;
  flex-shrink: 0;
  margin-left: auto;
}

.group-edit-btn {
  margin-right: 16rpx;
}

.section-add-btn {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  margin-left: auto;
  padding-left: 12rpx;
  height: 68rpx;
  font-size: 26rpx;
  font-weight: 500;
  color: $primary-dark;

  &:active {
    opacity: 0.82;
    transform: scale(0.94);
  }
}

.section-add-icon {
  position: relative;
  margin-right: 8rpx;
  width: 22rpx;
  height: 22rpx;

  &::before,
  &::after {
    content: '';
    position: absolute;
    left: 50%;
    top: 50%;
    border-radius: 3rpx;
    background: currentColor;
    transform: translate(-50%, -50%);
  }

  &::before {
    width: 22rpx;
    height: 4rpx;
  }

  &::after {
    width: 4rpx;
    height: 22rpx;
  }
}

.loading-text {
  font-size: 26rpx;
  color: #B0B5C1;
  padding: 20rpx 0;
  display: block;
}

.bound-empty {
  padding: 52rpx 0 58rpx;
  text-align: center;

  text {
    font-size: 25rpx;
    color: #AAB0BB;
  }
}

.bound-pagination {
  margin-top: 4rpx;
  display: flex;
  align-items: center;
  justify-content: center;
}

.pagination-btn {
  min-width: 112rpx;
  height: 58rpx;
  padding: 0 20rpx;
  border: 1rpx solid #E5E8ED;
  border-radius: 18rpx;
  background: #FFFFFF;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 23rpx;
  color: #565B64;

  &.disabled {
    background: #F3F4F6;
    color: #B9BEC7;
  }
}

.pagination-info {
  min-width: 100rpx;
  margin: 0 18rpx;
  text-align: center;
  font-size: 23rpx;
  color: #8B919B;
}

/* ===== 已绑定设备 ===== */
.bound-grid {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
}

.bound-card {
  width: calc(50% - 12rpx);
  margin-bottom: 24rpx;
  background: #FFFFFF;
  border: 1rpx solid rgba(45, 49, 57, 0.04);
  border-radius: 24rpx;
  padding: 20rpx;
  box-sizing: border-box;
  box-shadow: 0 5rpx 20rpx rgba(45, 49, 57, 0.05);
  transition: transform 0.18s ease, box-shadow 0.18s ease;

  &:active {
    transform: scale(0.985);
    box-shadow: 0 3rpx 14rpx rgba(45, 49, 57, 0.04);
  }
}

.device-checking-hint {
  display: inline-flex;
  align-items: center;
  margin-left: 12rpx;
  color: #6E8DF4;
  font-size: 20rpx;
  white-space: nowrap;
}

.device-checking-spinner {
  width: 16rpx;
  height: 16rpx;
  margin-right: 6rpx;
  border: 2rpx solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: online-status-spin .8s linear infinite;
}

.bound-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.bound-icon {
  position: relative;
  width: 64rpx;
  height: 64rpx;
  flex-shrink: 0;
  border-radius: 18rpx;
  background: #F2F4F7;
  display: flex;
  align-items: center;
  justify-content: center;

  .iconfont {
    font-size: 38rpx;
    color: #B0B5C1;
  }

  &.online {
    background: linear-gradient(145deg, #FFF5E9, #FFE8CC);

    .iconfont {
      color: $primary-color;
    }
  }

  &.checking {
    background: #EEF2FF;

    .iconfont {
      color: #6E8DF4;
    }
  }
}

.connection-dot {
  position: absolute;
  right: -3rpx;
  bottom: -3rpx;
  width: 14rpx;
  height: 14rpx;
  border: 3rpx solid #FFFFFF;
  border-radius: 50%;
  background: #C7CCD5;
  box-sizing: content-box;

  &.online {
    background: #52C41A;
  }

  &.checking {
    background: #6E8DF4;
    animation: online-status-pulse 1s ease-in-out infinite;
  }
}

.device-control {
  display: flex;
  align-items: center;
  flex-shrink: 0;
}

.device-state-info {
  min-width: 64rpx;
  height: 40rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
}

.device-state-caption {
  margin-bottom: 3rpx;
  font-size: 17rpx;
  line-height: 1;
  color: #98A2B3;
}

.device-state-value {
  max-width: 100rpx;
  font-size: 20rpx;
  line-height: 1;
  font-weight: 600;
  color: #6B7280;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;

  &.running {
    color: #E58A13;
  }

  &.paused {
    color: #3A8DFF;
  }

  &.returning {
    color: #C88124;
  }

  &.unknown {
    color: #98A2B3;
  }
}

.device-trip-fraction {
  margin-left: 8rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4rpx;
  min-width: 24rpx;
  height: 52rpx;
  color: #6B7280;
  font-size: 20rpx;
  line-height: 20rpx;
}

.device-trip-fraction.running,
.device-trip-empty.running {
  color: #E58A13;
}

.device-trip-fraction.paused,
.device-trip-empty.paused {
  color: #3A8DFF;
}

.device-trip-fraction.returning,
.device-trip-empty.returning {
  color: #C88124;
}

.device-trip-fraction.unknown,
.device-trip-empty.unknown {
  color: #98A2B3;
}

.device-trip-fraction text {
  min-width: 24rpx;
  text-align: center;
}

.device-trip-bar {
  width: 24rpx;
  height: 1rpx;
  background: currentColor;
}

.device-trip-empty {
  margin-left: 8rpx;
  color: #6B7280;
  font-size: 20rpx;
  line-height: 1;
}

.device-action-button {
  min-width: 74rpx;
  height: 44rpx;
  margin-left: 14rpx;
  flex-shrink: 0;
  padding: 0 16rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 12rpx;
  background: $primary-color;
  box-sizing: border-box;
  color: #FFFFFF;
  font-size: 21rpx;
  font-weight: 600;
  transition: background 0.2s ease, color 0.2s ease, opacity 0.2s ease;

  &.disabled {
    background: #D7DCE5;
    color: #8B95A3;
    opacity: 0.7;
  }

  &:active:not(.disabled) {
    opacity: 0.8;
  }
}

.bound-info {
  min-width: 0;
  margin-top: 14rpx;
}

.bound-name {
  font-size: 27rpx;
  font-weight: 700;
  color: #2D3139;
  display: block;
  line-height: 38rpx;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@keyframes online-status-spin {
  to {
    transform: rotate(360deg);
  }
}

@keyframes online-status-pulse {
  50% {
    opacity: 0.35;
    transform: scale(0.82);
  }
}

.bound-metrics {
  margin-top: 16rpx;
  padding: 14rpx 4rpx;
  border-radius: 16rpx;
  background: #F7F8FA;
  display: flex;
  align-items: center;
}

.bound-metric {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.metric-label {
  font-size: 19rpx;
  color: #9CA3AF;
  margin-bottom: 6rpx;
}

.metric-value {
  font-size: 25rpx;
  line-height: 32rpx;
  font-weight: 700;
  color: #2D3139;
}

.metric-value-success {
  color: #52C41A;
}

.metric-value-warning {
  color: #FA8C16;
}

.metric-value-danger {
  color: #FF4D4F;
}

.metric-divider {
  width: 1rpx;
  height: 40rpx;
  background: #E4E7EC;
}

.mode-row {
  margin-top: 12rpx;
  padding: 11rpx 13rpx;
  border-radius: 14rpx;
  background: #FFF8EF;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.mode-label {
  font-size: 19rpx;
  color: #A98257;
}

.mode-value {
  max-width: 210rpx;
  font-size: 22rpx;
  line-height: 30rpx;
  font-weight: 700;
  color: $primary-color;
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: right;
  white-space: normal;

  &.abnormal {
    color: #FF4D4F;
  }

}

/* ===== 蓝牙设备卡片 ===== */
.bluetooth-grid {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
}

.bluetooth-cell {
  width: calc(50% - 12rpx);
  min-width: 0;
  margin-bottom: 24rpx;
  border-radius: 24rpx;
  overflow: hidden;
  box-shadow: 0 5rpx 20rpx rgba(45, 49, 57, 0.05);

  :deep(.uni-swipe_button) {
    padding: 0 26rpx;
  }
}

.device-card {
  background: #FFFFFF;
  padding: 20rpx;
  transition: background-color 0.18s ease;

  &:active { background: #FFF9F2; }
}

.bluetooth-head,
.device-icon-box,
.device-action {
  display: flex;
  align-items: center;
}

.device-icon-box {
  width: 56rpx;
  height: 56rpx;
  border-radius: 16rpx;
  background: #FFF4E6;
  justify-content: center;
}

.device-bt-icon {
  font-size: 34rpx;
  color: $primary-color;
}

.abnormal-tag {
  margin-left: 10rpx;
  font-size: 18rpx;
  background-color: #FF4D4F;
  color: #FFFFFF;
  padding: 2rpx 10rpx;
  border-radius: 6rpx;
}

.d-name {
  display: block;
  margin: 14rpx 0 6rpx;
  font-size: 30rpx;
  line-height: 42rpx;
  font-weight: 600;
  color: #2D3139;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.d-id {
  display: block;
  font: 20rpx/30rpx monospace;
  color: #858C99;
  white-space: nowrap;

  &.missing-mac {
    font-family: inherit;
    color: $primary-dark;
  }
}

.device-action {
  margin-left: auto;

  .signal-icon {
    height: 26rpx;
    margin-right: 10rpx;
  }

  .signal-bar {
    width: 5rpx;

    &:nth-child(1) { height: 8rpx; }
    &:nth-child(2) { height: 14rpx; }
    &:nth-child(3) { height: 20rpx; }
    &:nth-child(4) { height: 26rpx; }
  }
}

.signal-icon {
  display: flex;
  align-items: flex-end;
  height: 32rpx;
}

.signal-bar {
  width: 8rpx;
  background-color: #E0E0E0;
  border-radius: 2rpx;
}

.signal-bar + .signal-bar {
  margin-left: 4rpx;
}

.signal-bar:nth-child(1) { height: 12rpx; }
.signal-bar:nth-child(2) { height: 20rpx; }
.signal-bar:nth-child(3) { height: 28rpx; }
.signal-bar:nth-child(4) { height: 36rpx; }

.d-status {
  font-size: 22rpx;
  color: #52C41A;
  font-weight: 600;
}

.empty-tip {
  padding: 60rpx 0;
  text-align: center;

  text {
    font-size: 26rpx;
    color: #B0B5C1;
  }
}

/* ===== 底部 ===== */
.footer-action {
  flex-shrink: 0;
  box-sizing: border-box;
  padding: 20rpx 30rpx;
  padding-bottom: calc(env(safe-area-inset-bottom) + 30rpx);
  background: linear-gradient(to top, #F6F7FB 85%, rgba(246, 247, 251, 0));
  display: flex;
  flex-direction: column;
  align-items: center;
}

.add-btn {
  width: 100%;
  height: 110rpx;
  background: linear-gradient(135deg, $primary-color, $primary-dark);
  color: #FFFFFF;
  border-radius: 55rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 34rpx;
  font-weight: 600;
  border: none;
  box-shadow: 0 15rpx 30rpx rgba($primary-color, 0.4);
  margin-bottom: 15rpx;

  .plus { font-size: 44rpx; margin-right: 12rpx; margin-top: -4rpx; }

  &::after { border: none; }

  &:active { opacity: 0.9; transform: scale(0.98); }
}

.company-text {
  font-size: 22rpx;
  color: #BEC4CC;
  letter-spacing: 2rpx;
}

/* ===== 新建设备分组弹窗 ===== */
.group-modal-mask {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  width: 100vw;
  height: 100vh;
  padding: 30rpx;
  box-sizing: border-box;
  background: rgba(27, 31, 38, 0.48);
  backdrop-filter: blur(8rpx);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1300;
}

.group-modal {
  display: flex;
  flex-direction: column;
  width: 650rpx;
  max-width: 100%;
  max-height: 86vh;
  border-radius: 32rpx;
  background: #FFFFFF;
  overflow: hidden;
  box-shadow: 0 24rpx 70rpx rgba(26, 30, 36, 0.2);
}

.group-modal-header {
  padding: 32rpx 32rpx 24rpx;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
}

.group-modal-title,
.group-modal-subtitle {
  display: block;
}

.group-modal-title {
  font-size: 34rpx;
  line-height: 46rpx;
  font-weight: 700;
  color: #2D3139;
}

.group-modal-subtitle {
  margin-top: 4rpx;
  font-size: 22rpx;
  line-height: 32rpx;
  color: #A0A6B1;
}

.group-modal-close {
  width: 52rpx;
  height: 52rpx;
  margin-left: 20rpx;
  border-radius: 16rpx;
  background: #F4F5F7;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 36rpx;
  line-height: 48rpx;
  font-weight: 300;
  color: #858B96;
}

.group-modal-body {
  min-height: 0;
  overflow-y: auto;
  padding: 0 32rpx 28rpx;
}

.group-field-label {
  font-size: 24rpx;
  line-height: 34rpx;
  font-weight: 600;
  color: #545860;
}

.group-name-input-wrap {
  height: 82rpx;
  margin-top: 12rpx;
  padding: 0 24rpx;
  border: 2rpx solid #ECEEF2;
  border-radius: 18rpx;
  background: #F8F9FB;
  box-sizing: border-box;
  display: flex;
  align-items: center;

  &:focus-within {
    border-color: rgba($primary-color, 0.5);
    background: #FFFFFF;
    box-shadow: 0 0 0 6rpx rgba($primary-color, 0.08);
  }
}

.group-name-input {
  width: 100%;
  font-size: 28rpx;
  color: #2D3139;
}

.group-device-title-row {
  margin-top: 28rpx;
  margin-bottom: 12rpx;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.group-selected-count {
  font-size: 22rpx;
  color: $primary-color;
}

.group-device-list {
  height: 400rpx;
}

.group-device-loading {
  padding: 60rpx 0;
  display: block;
  text-align: center;
  font-size: 24rpx;
  color: #AAB0BB;
}

.group-device-item {
  min-height: 88rpx;
  margin-bottom: 12rpx;
  padding: 14rpx 16rpx;
  border: 2rpx solid #EEF0F3;
  border-radius: 18rpx;
  background: #FFFFFF;
  box-sizing: border-box;
  display: flex;
  align-items: center;

  &.selected {
    border-color: rgba($primary-color, 0.48);
    background: #FFF9F2;
  }
}

.group-device-icon {
  width: 56rpx;
  height: 56rpx;
  flex-shrink: 0;
  border-radius: 16rpx;
  background: #F0F2F5;
  display: flex;
  align-items: center;
  justify-content: center;

  .iconfont {
    font-size: 32rpx;
    color: #AEB4BE;
  }

  &.online {
    background: #FFF0DD;

    .iconfont {
      color: $primary-color;
    }
  }
}

.group-device-info {
  flex: 1;
  min-width: 0;
  margin: 0 18rpx;
}

.group-device-name,
.group-device-code {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.group-device-name {
  font-size: 25rpx;
  line-height: 34rpx;
  font-weight: 600;
  color: #353941;
}

.group-device-code {
  margin-top: 2rpx;
  font-size: 19rpx;
  line-height: 28rpx;
  color: #A0A6B1;
}

.group-device-check {
  position: relative;
  width: 36rpx;
  height: 36rpx;
  flex-shrink: 0;
  border: 2rpx solid #D9DDE4;
  border-radius: 11rpx;
  box-sizing: border-box;

  &.checked {
    border-color: $primary-color;
    background: $primary-color;

    .group-device-checkmark {
      opacity: 1;
    }
  }
}

.group-device-checkmark {
  position: absolute;
  left: 11rpx;
  top: 5rpx;
  width: 9rpx;
  height: 16rpx;
  border-right: 3rpx solid #FFFFFF;
  border-bottom: 3rpx solid #FFFFFF;
  opacity: 0;
  transform: rotate(45deg);
}

.group-device-empty {
  padding: 60rpx 0;
  text-align: center;
  font-size: 24rpx;
  color: #AAB0BB;
}

.group-device-pagination {
  margin-top: 8rpx;
  display: flex;
  align-items: center;
  justify-content: center;
}

.group-page-btn {
  min-width: 104rpx;
  height: 52rpx;
  padding: 0 18rpx;
  border: 1rpx solid #E5E8ED;
  border-radius: 16rpx;
  background: #FFFFFF;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 22rpx;
  color: #565B64;

  &.disabled {
    background: #F3F4F6;
    color: #B9BEC7;
  }
}

.group-page-info {
  min-width: 88rpx;
  margin: 0 16rpx;
  text-align: center;
  font-size: 22rpx;
  color: #8B919B;
}

.group-modal-footer {
  padding: 22rpx 32rpx 30rpx;
  border-top: 1rpx solid #EEF0F3;
  display: flex;
}

.group-delete-btn,
.group-cancel-btn,
.group-create-btn {
  flex: 1;
  height: 82rpx;
  padding: 0;
  margin: 0;
  border-radius: 20rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 27rpx;
  font-weight: 600;

  &::after {
    border: none;
  }
}

.group-delete-btn {
  margin-right: 16rpx;
  padding: 0;
  color: #E5484D;
  background: #FFF1F1;
}

.group-cancel-btn {
  margin-right: 20rpx;
  background: #F1F3F6;
  color: #656A73;
}

.group-create-btn {
  background: linear-gradient(135deg, #FFA53D, $primary-color);
  color: #FFFFFF;
  box-shadow: 0 7rpx 18rpx rgba(247, 150, 25, 0.22);

  &[disabled] {
    opacity: 0.6;
  }
}

/* ===== 编辑弹窗 ===== */
.custom-modal-mask {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  width: 100vw;
  height: 100vh;
  box-sizing: border-box;
  background: rgba(0, 0, 0, 0.4);
  z-index: 999;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.3s ease;
  backdrop-filter: blur(8rpx);

  &.show { opacity: 1; pointer-events: auto; }
}

.custom-modal {
  width: 600rpx;
  background: #FFFFFF;
  border-radius: 40rpx;
  overflow: hidden;
  transform: scale(0.9);
  transition: transform 0.3s cubic-bezier(0.18, 0.89, 0.32, 1.28);
  box-shadow: 0 20rpx 60rpx rgba(0, 0, 0, 0.15);

  &.slide-up { transform: scale(1); }
}

.modal-header { padding: 40rpx 40rpx 20rpx; text-align: center; }

.modal-title { font-size: 36rpx; font-weight: 700; color: #2D3139; }

.modal-body { padding: 20rpx 40rpx 40rpx; }

.modal-body .input-wrap {
  background: #F6F7FB;
  border-radius: 20rpx;
  padding: 24rpx 30rpx;
  border: 2rpx solid transparent;
  transition: all 0.2s;

  &:focus-within { border-color: rgba($primary-color, 0.4); background: #FFFFFF; box-shadow: 0 0 0 6rpx rgba($primary-color, 0.08); }
}

.device-action-mask { backdrop-filter: blur(10rpx); }

.device-action-modal {
  width: 520rpx;
  max-height: 80vh;
  display: flex;
  flex-direction: column;
  border-radius: 32rpx;
  box-shadow: 0 16rpx 56rpx rgba(24, 30, 42, 0.14);

  .modal-header { padding: 40rpx 36rpx 0; }
  .modal-title { font-size: 34rpx; font-weight: 600; }

  .device-action-body {
    padding: 16rpx 36rpx 36rpx;
    text-align: center;
    overflow-y: auto;
  }

  .device-action-list { padding: 0 36rpx; }

  .modal-footer {
    display: block;
    padding: 16rpx 36rpx 36rpx;
    border-top: none;
  }

  .device-action-option,
  .btn-cancel {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 88rpx;
    margin: 0;
    padding: 0;
    border: none;
    border-radius: 20rpx;
    font-size: 30rpx;
    font-weight: 500;
    line-height: normal;

    &::after { border: none; }
    &:active { opacity: 0.78; }
    &[disabled] { opacity: 0.6; }
  }

  .device-action-option {
    background: #FFF1F0;
    color: #CF3835;
  }

  .btn-cancel {
    background: #F4F5F8;
    color: #464C57;
  }
}

.device-action-name {
  display: block;
  font-size: 28rpx;
  line-height: 40rpx;
  color: #707682;
  word-break: break-all;
}

.device-action-description {
  display: block;
  margin-top: 12rpx;
  font-size: 28rpx;
  color: #414650;
}

.modern-input { font-size: 30rpx; color: #333; width: 100%; }

.modal-footer {
  display: flex;
  border-top: 2rpx solid #F2F2F2;
}

.modal-footer .btn {
  flex: 1;
  height: 100rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 32rpx;
  font-weight: 600;
  background: transparent;

  &::after { border: none; }
}

.btn-cancel { color: #5E6166; border-right: 2rpx solid #F2F2F2; }
.btn-confirm { color: $primary-color; }

.btn:active { background: #F8F9FA; }
</style>
