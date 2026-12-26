<template>
  <view class="page">
    <!-- 头部 -->
    <view class="header">
      <view class="header-spacer"></view>
      <view class="back-btn" @click="goBack">
        <text class="iconfont icon-arrow-left"></text>
      </view>
      <view class="avatar">
        <text class="avatar-text">{{ initial }}</text>
      </view>
      <text class="username">{{ username }}</text>
      <text class="role-tag" v-if="isAdmin">管理员</text>
    </view>

    <!-- 信息卡片 -->
    <view class="card">
      <view class="card-row">
        <text class="row-label">用户名</text>
        <text class="row-value">{{ username }}</text>
      </view>
      <view class="card-divider"></view>
      <view class="card-row">
        <text class="row-label">角色</text>
        <text class="row-value">{{ isAdmin ? '管理员' : '普通用户' }}</text>
      </view>
    </view>

    <!-- 操作按钮 -->
    <view class="actions">
      <view class="action-btn" @click="openRename">
        <text class="action-text">修改用户名</text>
        <text class="action-arrow iconfont icon-arrow-right"></text>
      </view>
      <view class="action-btn" @click="goChangePwd">
        <text class="action-text">修改密码</text>
        <text class="action-arrow iconfont icon-arrow-right"></text>
      </view>
      <view class="action-btn" v-if="isAdmin" @click="showResetModal = true">
        <text class="action-text admin-action">重置密码</text>
        <text class="action-arrow iconfont icon-arrow-right"></text>
      </view>
      <view class="action-btn" @click="handleCheckUpdate">
        <text class="action-text">APP版本</text>
        <view class="version-info">
          <AppUpdateBadge />
          <text class="version-text">{{ checkingUpdate ? '检查中...' : appVersion }}</text>
          <text class="action-arrow iconfont icon-arrow-right"></text>
        </view>
      </view>
      <view class="action-btn danger" @click="handleLogout">
        <text class="action-text">退出登录</text>
        <text class="action-arrow iconfont icon-arrow-right"></text>
      </view>
      <view class="action-btn delete-entry" @click="openDeletion">
        <text class="action-text">{{ loadingDeletion ? '正在核对账号...' : '注销账号' }}</text>
        <text class="action-arrow iconfont icon-arrow-right"></text>
      </view>
    </view>

    <view class="modal-mask" v-if="showRename" @click="closeRename">
      <view class="modal rename-modal" @click.stop>
        <text class="modal-title">修改用户名</text>
        <text class="rename-note">当前账号：{{ username }}</text>
        <text class="rename-note">修改后，所有已登录的客户端都需用新用户名和原密码重新登录。设备绑定和分组不变。</text>
        <input class="modal-input" v-model="newUsername" :disabled="renaming" placeholder="新用户名（2～50 个字符）" />
        <input class="modal-input" password v-model="renamePassword" :disabled="renaming"
          placeholder="请输入当前密码" :cursor-spacing="110" @confirm="submitRename" />
        <text v-if="renameError" class="modal-error">{{ renameError }}</text>
        <view class="modal-btns">
          <view class="modal-btn cancel" @click="closeRename"><text>取消</text></view>
          <view class="modal-btn confirm" @click="submitRename">
            <text>{{ renaming ? '提交中...' : '确认修改' }}</text>
          </view>
        </view>
      </view>
    </view>

    <view class="modal-mask" v-if="deletion" @click="closeDeletion">
      <view class="modal delete-modal" @click.stop>
        <scroll-view scroll-y class="delete-content">
          <text class="modal-title">永久注销账号</text>
          <text class="delete-account">{{ deletion.username }}</text>
          <text class="delete-warning">注销后无法恢复。只想切换账号，请选择「退出登录」。</text>
          <text class="delete-line">账号将被永久删除，所有登录都会失效。重新注册也无法找回原数据。</text>
          <text class="delete-line">名下全部 {{ deletion.deviceCount }} 台设备将解绑，云端设备记录、备注、{{ deletion.groupCount }} 个分组和个人升级记录将删除。</text>
          <text class="delete-line">你将失去这些设备的远程控制权，其他人可以重新绑定。注销不会停止设备运行，也不会清除设备上的定时和参数。</text>
          <input class="modal-input" password v-model="deletionPassword" :disabled="deleting"
            placeholder="请输入当前账号密码" :cursor-spacing="110" />
          <text v-if="deletionError" class="delete-warning">{{ deletionError }}</text>
        </scroll-view>
        <view class="modal-btns">
          <view class="modal-btn cancel" @click="closeDeletion"><text>取消</text></view>
          <view class="modal-btn confirm delete-confirm" :class="{ disabled: deleting || !deletionPassword }" @click="confirmDeletion">
            <text>{{ deleting ? '注销中...' : '确认注销' }}</text>
          </view>
        </view>
      </view>
    </view>

    <!-- 重置密码弹窗 -->
    <view class="modal-mask" v-if="showResetModal" @click="showResetModal = false">
      <view class="modal" @click.stop>
        <text class="modal-title">重置用户密码</text>
        <input class="modal-input" v-model="resetUsername" placeholder="请输入用户名" placeholder-style="color:#C0C4CC;" />
        <text class="modal-hint">密码将被重置为 123456</text>
        <view class="modal-btns">
          <view class="modal-btn cancel" @click="showResetModal = false">
            <text>取消</text>
          </view>
          <view class="modal-btn confirm" @click="handleResetPwd">
            <text>{{ resetting ? '提交中...' : '确定重置' }}</text>
          </view>
        </view>
      </view>
    </view>
    <app-update-popup page-route="pages/mine/index" />
  </view>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { onBackPress, onUnload } from '@dcloudio/uni-app';
import http from '@/common/request.js';
import { TOKEN_KEY, USER_KEY, SAVED_USERNAME, SAVED_PASSWORD } from '@/common/config.js';
import AppUpdateBadge from '@/components/app-update-badge/app-update-badge.vue';
import { checkAndOpenAppUpdate, getInstalledApp } from '@/common/appUpdate.js';

const username = ref('');
const isAdmin = ref(false);
const showResetModal = ref(false);
const resetUsername = ref('');
const resetting = ref(false);
const appVersion = ref('未知版本');
const checkingUpdate = ref(false);

const initial = computed(() => (username.value || '?')[0].toUpperCase());

onMounted(() => {
  uni.getSystemInfo({
    success: (res) => {
      try {
        appVersion.value = getInstalledApp()?.versionName || res.appWgtVersion || '未知版本';
      } catch (error) {
        console.error('[App更新] 获取当前版本失败', error);
      }
    },
    fail: (error) => {
      console.error('[App更新] 获取系统信息失败', error);
    }
  });
  try {
    const cached = uni.getStorageSync(USER_KEY) || uni.getStorageSync('USER_KEY') || '{}';
    const info = JSON.parse(cached);
    username.value = info.username || '';
    isAdmin.value = info.role === 'admin';
    if (info.username) uni.setStorageSync(USER_KEY, JSON.stringify(info));
  } catch (e) { }
  fetchProfile();
});

const fetchProfile = async () => {
  try {
    const session = uni.getStorageSync(TOKEN_KEY);
    const user = await http.get('/api/users/profile');
    if (!session || session !== uni.getStorageSync(TOKEN_KEY)) return;
    username.value = user.username || '';
    isAdmin.value = user.role === 'admin';
    uni.setStorageSync(USER_KEY, JSON.stringify(user));
  } catch (e) { }
};

const handleResetPwd = async () => {
  if (!resetUsername.value.trim()) return uni.showToast({ title: '请输入用户名', icon: 'none' });
  resetting.value = true;
  try {
    await http.post('/api/users/resetPassword', { username: resetUsername.value.trim() });
    uni.showToast({ title: '重置成功', icon: 'success' });
    showResetModal.value = false;
    resetUsername.value = '';
  } catch (e) {
    uni.showToast({ title: typeof e === 'string' ? e : '重置失败', icon: 'none' });
  } finally {
    resetting.value = false;
  }
};

const showRename = ref(false);
const newUsername = ref('');
const renamePassword = ref('');
const renameError = ref('');
const renaming = ref(false);
let renameSession = '';

const openRename = () => {
  if (loadingDeletion.value || showRename.value) return;
  renameSession = uni.getStorageSync(TOKEN_KEY);
  showRename.value = true;
};

const closeRename = () => {
  if (renaming.value) return;
  showRename.value = false;
  renameSession = '';
  newUsername.value = '';
  renamePassword.value = '';
  renameError.value = '';
};

const submitRename = async () => {
  if (!showRename.value || renaming.value) return;
  if (!renameSession || renameSession !== uni.getStorageSync(TOKEN_KEY)) return closeRename();
  const name = newUsername.value.trim();
  const length = Array.from(name).length;
  if (length < 2 || length > 50) {
    renameError.value = '用户名长度应为 2～50 个字符';
    return;
  }
  if (name === username.value) {
    renameError.value = '新用户名与当前用户名相同';
    return;
  }
  if (!renamePassword.value) {
    renameError.value = '请输入当前密码';
    return;
  }
  renaming.value = true;
  renameError.value = '';
  let result;
  try {
    result = await http.post('/api/users/changeUsername', { newUsername: name, password: renamePassword.value });
  } catch (error) {
    renameError.value = typeof error === 'string' && /^HTTP /.test(error)
      ? error.replace(/^HTTP \d+:\s*/, '')
      : '未收到修改结果，请检查网络并重新登录确认。';
    return;
  } finally {
    renamePassword.value = '';
    renaming.value = false;
  }
  if (renameSession !== uni.getStorageSync(TOKEN_KEY)) return;
  closeRename();
  if (uni.getStorageSync(SAVED_USERNAME) !== username.value) uni.removeStorageSync(SAVED_PASSWORD);
  uni.setStorageSync(SAVED_USERNAME, result.username);
  uni.removeStorageSync(TOKEN_KEY);
  uni.removeStorageSync(USER_KEY);
  uni.removeStorageSync('USER_KEY');
  uni.reLaunch({
    url: '/pages/login/login',
    success: () => uni.showToast({ title: '用户名已修改，请重新登录', icon: 'none' }),
  });
};

const goChangePwd = () => {
  uni.navigateTo({ url: '/pages/mine/changePassword' });
};

const handleCheckUpdate = async () => {
  if (checkingUpdate.value) return;
  checkingUpdate.value = true;
  try {
    if (!getInstalledApp()) {
      uni.showToast({ title: 'App 更新仅支持 Android 安装包', icon: 'none', duration: 2000 });
      return;
    }
    await checkAndOpenAppUpdate({ source: 'manual', manual: true });
  } catch (error) {
    console.error('[App更新] 手动检查失败', error);
    uni.showToast({ title: '无法读取当前版本，请稍后重试', icon: 'none', duration: 2000 });
  } finally {
    checkingUpdate.value = false;
  }
};

const deletion = ref(null);
const loadingDeletion = ref(false);
const deleting = ref(false);
const deletionPassword = ref('');
const deletionError = ref('');
let deletionSession = '';

const openDeletion = async () => {
  if (loadingDeletion.value || deletion.value) return;
  loadingDeletion.value = true;
  deletionSession = uni.getStorageSync(TOKEN_KEY);
  try {
    const preview = await http.post('/api/users/deleteAccount/preview', {});
    if (deletionSession && deletionSession === uni.getStorageSync(TOKEN_KEY)) deletion.value = preview;
  } catch {
    uni.showToast({ title: '无法获取注销信息，请稍后重试', icon: 'none' });
  } finally {
    loadingDeletion.value = false;
  }
};

const closeDeletion = () => {
  if (deleting.value) return;
  deletion.value = null;
  deletionSession = '';
  deletionPassword.value = '';
  deletionError.value = '';
};

onBackPress(() => {
  if (showRename.value) {
    closeRename();
    return true;
  }
  if (!deletion.value) return false;
  closeDeletion();
  return true;
});

onUnload(() => {
  renameSession = '';
  renamePassword.value = '';
  deletionSession = '';
  deletionPassword.value = '';
});

const confirmDeletion = async () => {
  if (!deletion.value || deleting.value || !deletionPassword.value) return;
  if (!deletionSession || deletionSession !== uni.getStorageSync(TOKEN_KEY)) return closeDeletion();
  if (getApp().globalData?.bluetoothOtaBusy) {
    deletionError.value = '蓝牙升级尚未完成，请稍后再注销';
    return;
  }
  deleting.value = true;
  deletionError.value = '';
  const { expires, signature } = deletion.value;
  try {
    await http.post('/api/users/deleteAccount', {
      confirmed: true, expires, signature, password: deletionPassword.value,
    }, { timeout: 30000 });
  } catch (error) {
    deletionError.value = typeof error === 'string' && /^HTTP /.test(error)
      ? error.replace(/^HTTP \d+:\s*/, '')
      : '未收到注销结果，请检查网络后重新登录确认。';
    return;
  } finally {
    deletionPassword.value = '';
    deleting.value = false;
  }
  if (deletionSession !== uni.getStorageSync(TOKEN_KEY)) return;
  closeDeletion();
  for (const key of [TOKEN_KEY, USER_KEY, 'USER_KEY', SAVED_USERNAME, SAVED_PASSWORD]) {
    uni.removeStorageSync(key);
  }
  const app = getApp();
  try { app.globalData?.sppSocket?.close(); } catch { }
  if (app.globalData) app.globalData.sppSocket = null;
  uni.reLaunch({
    url: '/pages/login/login',
    success: () => uni.showToast({ title: '账号已注销', icon: 'success' }),
  });
};

const goBack = () => uni.navigateBack();

const handleLogout = () => {
  uni.showModal({
    title: '退出登录',
    content: '确定要退出当前账号吗？',
    confirmColor: '#FF4D4F',
    success: (res) => {
      if (res.confirm) {
        uni.removeStorageSync(TOKEN_KEY);
        uni.removeStorageSync(USER_KEY);
        try { getApp().globalData?.sppSocket?.close(); getApp().globalData.sppSocket = null; } catch (e) { }
        uni.reLaunch({ url: '/pages/login/login' });
      }
    }
  });
};
</script>

<style lang="scss" scoped>
.page {
  min-height: 100vh;
  background: #F5F6FA;
}

/* ===== 头部 ===== */
.header {
  background: radial-gradient(circle at top right, $primary-color, $primary-dark);
  border-radius: 0 0 60rpx 60rpx;
  padding: 0 40rpx 60rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  position: relative;
}

.header-spacer {
  height: calc(var(--status-bar-height) + 80rpx);
}

.back-btn {
  position: absolute;
  top: calc(var(--status-bar-height) + 20rpx);
  left: 30rpx;
  width: 70rpx;
  height: 70rpx;
  background: rgba(255, 255, 255, 0.25);
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #FFFFFF;
  font-size: 32rpx;
  z-index: 2;
}

.avatar {
  width: 120rpx;
  height: 120rpx;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.2);
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 24rpx;
}

.avatar-text {
  font-size: 52rpx;
  font-weight: 700;
  color: #FFFFFF;
}

.username {
  max-width: 100%;
  word-break: break-all;
  text-align: center;
  font-size: 36rpx;
  font-weight: 700;
  color: #FFFFFF;
  margin-bottom: 10rpx;
}

.role-tag {
  font-size: 22rpx;
  color: rgba(255, 255, 255, 0.7);
  background: rgba(255, 255, 255, 0.2);
  padding: 4rpx 20rpx;
  border-radius: 20rpx;
}

/* ===== 信息卡片 ===== */
.card {
  width: 650rpx;
  background: #FFFFFF;
  border-radius: 24rpx;
  margin: -30rpx auto 0;
  padding: 0 40rpx;
  box-sizing: border-box;
  box-shadow: 0 4rpx 28rpx rgba(0, 0, 0, 0.05);
  position: relative;
  z-index: 10;
}

.card-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  height: 100rpx;
}

.card-divider {
  height: 1px;
  background: #F2F2F5;
}

.row-label {
  font-size: 30rpx;
  color: #666;
}

.row-value {
  max-width: 75%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 30rpx;
  color: #999;
}

/* ===== 操作按钮 ===== */
.actions {
  padding: 40rpx 50rpx;
}

.action-btn {
  background: #FFFFFF;
  border-radius: 20rpx;
  padding: 36rpx 30rpx;
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 20rpx;
  box-shadow: 0 2rpx 16rpx rgba(0, 0, 0, 0.03);

  &.danger {
    margin-top: 60rpx;
  }

  &:active {
    background: #F8F9FA;
  }
}

.action-text {
  font-size: 32rpx;
  color: #2D3139;
  font-weight: 500;
}

.danger .action-text {
  color: #FF4D4F;
}

.action-arrow {
  font-size: 24rpx;
  color: #C0C4CC;
}

.version-info {
  display: flex;
  align-items: center;
}

.version-text {
  margin-right: 16rpx;
  font-size: 28rpx;
  color: #999;
}

.admin-action {
  color: $primary-color !important;
}

/* ===== 弹窗 ===== */
.modal-mask {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.4);
  z-index: 999;
  display: flex;
  align-items: center;
  justify-content: center;
  backdrop-filter: blur(8rpx);
}

.modal {
  width: 600rpx;
  background: #FFFFFF;
  border-radius: 32rpx;
  padding: 48rpx 40rpx 32rpx;
}

.modal-title {
  font-size: 34rpx;
  font-weight: 700;
  color: #2D3139;
  display: block;
  text-align: center;
  margin-bottom: 36rpx;
}

.modal-input {
  width: 100%;
  height: 96rpx;
  background: #F6F7FB;
  border-radius: 16rpx;
  padding: 0 24rpx;
  font-size: 28rpx;
  color: #333;
  box-sizing: border-box;
}

.modal-hint {
  font-size: 24rpx;
  color: #B0B5C1;
  display: block;
  margin-top: 16rpx;
  text-align: center;
}

.modal-btns {
  display: flex;
  margin-top: 32rpx;
}

.modal-btn {
  flex: 1;
  height: 88rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 16rpx;
  font-size: 30rpx;
  font-weight: 600;

  &.cancel {
    background: #F5F6FA;
    color: #666;
    margin-right: 20rpx;
  }

  &.confirm {
    background: $primary-color;
    color: #FFFFFF;
  }

  &:active {
    opacity: 0.85;
  }
}
.rename-modal {
  .rename-note, .modal-error {
    display: block;
    margin-top: 14rpx;
    font-size: 27rpx;
    line-height: 1.5;
    word-break: break-all;
  }

  .rename-note { color: #606672; }
  .modal-error { color: #C43336; }
  .modal-input { margin-top: 24rpx; }
}

.delete-entry .action-text,
.delete-warning {
  color: #C43336;
}

.delete-modal {
  box-sizing: border-box;
  width: 660rpx;
  padding: 40rpx 36rpx 32rpx;

  .modal-title {
    margin-bottom: 10rpx;
  }

  .modal-input {
    margin-top: 28rpx;
  }

  .delete-confirm {
    background: #C43336;
    &.disabled { opacity: 0.5; }
  }
}

.delete-content {
  max-height: 65vh;
}

.delete-account,
.delete-line,
.delete-warning {
  display: block;
  font-size: 27rpx;
  line-height: 1.55;
  margin-top: 18rpx;
  word-break: break-all;
}

.delete-account {
  text-align: center;
  color: #666;
  margin-top: 0;
}

.delete-line {
  color: #454B54;
}
</style>
