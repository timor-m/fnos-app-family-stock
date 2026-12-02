<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { LockKeyhole, LogIn } from '@lucide/vue';
import { request } from '../utils/api';

const status=ref<{required:boolean;configured:boolean;authenticated:boolean;mustChangePassword?:boolean;feedbackScope?:string|null}|null>(null);
const username=ref('');const password=ref('');const confirmation=ref('');const currentPassword=ref('');
const busy=ref(false);const error=ref('');
async function checkSession() {
  window.dispatchEvent(new Event('family-stock-session-changing'));status.value=null;error.value='';
  try { status.value=await request('auth/status');window.dispatchEvent(new CustomEvent('family-stock-session-changed',{detail:status.value})); }
  catch(err) { error.value=err instanceof Error?err.message:'登录状态加载失败'; }
}
async function logout(){if(busy.value)return;busy.value=true;error.value='';try{await request('auth/logout',{method:'POST',body:'{}'});await checkSession();}catch(err){error.value=err instanceof Error?err.message:'退出失败';}finally{busy.value=false;}}
async function submit() {
  if (busy.value||!status.value) return;
  if (status.value.mustChangePassword && password.value!==confirmation.value) {error.value='两次输入的密码不一致';return;}
  busy.value=true;error.value='';
  try {
    await request(status.value.mustChangePassword?'auth/password':'auth/login',{method:'POST',body:JSON.stringify(status.value.mustChangePassword?{currentPassword:currentPassword.value,password:password.value}:{username:username.value,password:password.value})});
    password.value='';confirmation.value='';currentPassword.value='';await checkSession();
  } catch(err) {error.value=err instanceof Error?err.message:'登录失败';}
  finally {busy.value=false;}
}
onMounted(()=>{void checkSession();window.addEventListener('family-stock-session-expired',checkSession);});
onUnmounted(()=>window.removeEventListener('family-stock-session-expired',checkSession));
</script>

<template>
  <slot v-if="status && (!status.required || status.authenticated && !status.mustChangePassword)" />
  <main v-else class="local-auth-page">
    <section class="local-auth-card">
      <LockKeyhole :size="28" />
      <h1>{{ status?.mustChangePassword ? '修改临时密码' : '登录家藏' }}</h1>
      <p v-if="status">{{ status.mustChangePassword ? '首次登录或密码重置后，请先设置新密码' : '使用本地账号登录；新安装默认 admin / admin' }}</p>
      <form v-if="status" @submit.prevent="submit">
        <label v-if="!status.mustChangePassword" class="field"><span>用户名</span><input v-model="username" aria-label="用户名" autocomplete="username" required maxlength="64" :disabled="busy" /></label>
        <label v-if="status.mustChangePassword" class="field"><span>当前密码</span><input v-model="currentPassword" aria-label="当前密码" type="password" autocomplete="current-password" required maxlength="256" :disabled="busy" /></label>
        <label class="field"><span>{{ status.mustChangePassword?'新密码':'密码' }}</span><input v-model="password" aria-label="密码" type="password" :autocomplete="status.mustChangePassword?'new-password':'current-password'" required :minlength="status.mustChangePassword?8:1" :maxlength="status.mustChangePassword?128:256" :disabled="busy" /></label>
        <label v-if="status.mustChangePassword" class="field"><span>确认密码</span><input v-model="confirmation" aria-label="确认密码" type="password" autocomplete="new-password" required minlength="8" maxlength="128" :disabled="busy" /><small>新密码至少 8 个字符，不可继续使用临时密码。</small></label>
        <p v-if="error" class="form-error" role="alert">{{ error }}</p>
        <button class="primary-button" :disabled="busy" type="submit"><LogIn :size="17" />{{ busy?'请稍候…':status.mustChangePassword?'保存新密码并进入':'登录' }}</button>
      <button v-if="status.mustChangePassword" class="secondary-action" type="button" :disabled="busy" @click="logout">退出登录</button>
      </form>
      <template v-else><p role="status">{{ error || '正在检查登录状态…' }}</p><button v-if="error" class="secondary-action" @click="checkSession">重试</button></template>
    </section>
  </main>
</template>

<style scoped>
.local-auth-page{min-height:100dvh;display:grid;place-items:center;padding:24px;background:var(--surface-soft);}
.local-auth-card{width:min(100%,360px);padding:28px;border:1px solid var(--line);border-radius:12px;background:var(--surface);}
.local-auth-card>svg{color:var(--green);}
h1{margin:16px 0 8px;font-size:23px;}p{color:var(--muted);font-size:13px;line-height:1.6;}
form{display:grid;gap:16px;margin-top:22px;}button{justify-content:center;}.form-error{margin:0;color:var(--red);}
</style>
