<template>
  <div class="login-view">
    <section class="login-brand">
      <div class="brand-content">
        <p class="eyebrow hero-eyebrow">INTELLIGENT DEVICE CLOUD</p>
        <h1>让每一台设备<br>始终清晰可控</h1>
        <p class="brand-desc">统一管理设备资产、用户绑定与远程指令，实时掌握硬件运行状态。</p>
        <div class="brand-points"><span>设备资产统一管理</span><span>远程指令安全下发</span><span>APP 数据实时同步</span></div>
      </div>
      <div class="orb orb-one"></div><div class="orb orb-two"></div>
    </section>
    <section class="login-panel">
      <form class="login-card" method="post" @submit.prevent="login">
        <div class="mobile-brand">智控云</div>
        <p class="eyebrow dark">ADMIN CONSOLE</p>
        <h2>欢迎回来</h2>
        <p class="login-hint">使用管理员账号登录设备管理平台</p>
        <label class="field-label" for="username">管理员账号</label>
        <div class="input-wrap"><span class="input-icon"><AppIcon name="user" :size="18" /></span><input id="username" name="username" v-model.trim="form.username" autocomplete="username" placeholder="请输入账号" required></div>
        <label class="field-label" for="password">密码</label>
        <div class="input-wrap"><span class="input-icon"><AppIcon name="lock" :size="18" /></span><input id="password" name="password" v-model="form.password" :type="showPassword ? 'text' : 'password'" autocomplete="current-password" placeholder="请输入密码" required><button class="ghost-icon" type="button" @click="showPassword = !showPassword">{{ showPassword ? '隐藏' : '显示' }}</button></div>
        <label v-if="canRemember" class="remember-login">
          <input type="checkbox" v-model="rememberPassword" :disabled="restoring || loading || forgetting" @change="onRememberChange">
          记住密码
        </label>
        <p v-else class="login-hint">如需记住密码，可在浏览器的密码管理器中保存此账号。</p>
        <p class="form-error" role="alert">{{ errorMessage }}</p>
        <button class="primary-btn login-btn" type="submit" :disabled="loading || restoring || forgetting">{{ loading ? '正在验证...' : '登录管理平台' }}</button>
        <p class="security-tip">登录即表示您已获授权访问本系统</p>
      </form>
    </section>
  </div>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../services/api.js';
import { clearSession, saveSession } from '../services/auth.js';
import { forgetLogin, readRememberedLogin, rememberLogin } from '../services/rememberedLogin.js';
import AppIcon from '../components/AppIcon.vue';

const route = useRoute();
const router = useRouter();
const form = reactive({ username: '', password: '' });
const canRemember = !!window.crypto?.subtle && 'indexedDB' in window;
const restoring = ref(canRemember);
const forgetting = ref(false);
const rememberPassword = ref(false);
const showPassword = ref(false);
const loading = ref(false);
const errorMessage = ref('');

onMounted(async () => {
  if (!canRemember) return;
  try {
    const saved = await readRememberedLogin();
    if (saved && !form.username && !form.password) {
      Object.assign(form, saved);
      rememberPassword.value = true;
    }
  } catch {
    errorMessage.value = '无法读取已保存的账号密码，请手动输入';
  } finally {
    restoring.value = false;
  }
});

async function onRememberChange() {
  if (rememberPassword.value) return;
  forgetting.value = true;
  try {
    await forgetLogin();
  } catch {
    rememberPassword.value = true;
    errorMessage.value = '清除已记住的密码失败，请重试';
  } finally {
    forgetting.value = false;
  }
}

const login = async (event) => {
  if (loading.value || restoring.value || forgetting.value) return;
  const fields = new FormData(event.currentTarget);
  const credentials = { username: fields.get('username').trim(), password: fields.get('password') };
  loading.value = true;
  errorMessage.value = '';
  try {
    const data = await api.post('/api/users/login', credentials);
    if (data.user?.role !== 'admin') throw new Error('当前账号不是管理员，无权访问管理平台');
    if (rememberPassword.value) {
      try {
        await rememberLogin(credentials);
      } catch {
        window.alert('登录成功，但浏览器未能保存账号密码');
      }
    }
    saveSession(data);
    await router.replace(String(route.query.redirect || '/devices'));
  } catch (error) {
    clearSession();
    errorMessage.value = error.message;
  } finally {
    loading.value = false;
  }
};
</script>
