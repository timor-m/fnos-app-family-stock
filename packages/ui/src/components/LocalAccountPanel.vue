<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { request } from '../utils/api';
import LocalAccountsManager from './LocalAccountsManager.vue';
const username=ref('');
const isAdmin=ref(false);
const enabled=ref(false);const expanded=ref(false);const busy=ref(false);const error=ref('');const notice=ref('');
const currentPassword=ref('');const password=ref('');const confirmation=ref('');
onMounted(async()=>{try {const status=await request<{required:boolean;username:string;isAdmin:boolean}>('auth/status');enabled.value=status.required;username.value=status.username;isAdmin.value=Boolean(status.isAdmin);}catch(err){error.value=err instanceof Error?err.message:'账号加载失败';}});
async function logout() {
  if (busy.value) return;busy.value=true;error.value='';
  try {await request('auth/logout',{method:'POST',body:'{}'});window.dispatchEvent(new Event('family-stock-session-expired'));}
  catch(err){error.value=err instanceof Error?err.message:'退出失败';}
  finally{busy.value=false;}
}
async function changePassword() {
  if(busy.value)return;
  if(password.value!==confirmation.value){error.value='两次输入的密码不一致';return;}
  busy.value=true;error.value='';notice.value='';
  try{
    await request('auth/password',{method:'POST',body:JSON.stringify({currentPassword:currentPassword.value,password:password.value})});
    currentPassword.value='';password.value='';confirmation.value='';expanded.value=false;notice.value='密码已更新，其他登录会话已退出';
  }catch(err){error.value=err instanceof Error?err.message:'修改失败';}
  finally{busy.value=false;}
}
</script>
<template>
  <section v-if="enabled" class="data-section local-account settings-view">
    <div class="account-overview">
      <div class="current-account"><span>当前账号</span><strong>{{ username }}</strong></div>
      <div class="account-actions"><button type="button" class="secondary-action" :disabled="busy" :aria-expanded="expanded" @click="expanded=!expanded">修改密码</button><button type="button" class="secondary-action" :disabled="busy" @click="logout">退出登录</button></div>
    </div>
    <form v-if="expanded" class="password-form" @submit.prevent="changePassword">
      <label class="field"><span>当前密码</span><input v-model="currentPassword" aria-label="当前密码" type="password" required maxlength="256" autocomplete="current-password" /></label>
      <label class="field"><span>新密码</span><input v-model="password" aria-label="新密码" type="password" required minlength="8" maxlength="128" autocomplete="new-password" :disabled="busy" /></label>
      <label class="field"><span>确认新密码</span><input v-model="confirmation" aria-label="确认新密码" type="password" required minlength="8" maxlength="128" autocomplete="new-password" :disabled="busy" /></label>
      <button type="submit" class="primary-button" :disabled="busy">{{ busy?'正在保存':'保存新密码' }}</button>
    </form>
    <p v-if="error" class="form-error" role="alert">{{error}}</p><p v-if="notice" role="status">{{notice}}</p>
    <LocalAccountsManager v-if="isAdmin" />
  </section>
</template>
<style scoped>
.local-account{padding:16px;}.account-overview{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:16px;}.current-account{display:grid;gap:4px;min-width:0;overflow-wrap:anywhere;}.current-account span{font-size:12px;color:var(--muted);}.current-account strong{font-size:16px;}.account-actions{display:flex;align-items:center;flex-wrap:wrap;gap:8px;}
form{display:grid;gap:12px;margin-top:16px;}form button{justify-self:end;}p{font-size:12px;}
</style>
