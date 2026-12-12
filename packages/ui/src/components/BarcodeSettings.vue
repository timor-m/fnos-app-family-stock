<script setup lang="ts">
import { Eye, EyeOff, ExternalLink } from "@lucide/vue";
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { request } from "../utils/api";
import { useToast } from "../composables/useToast";
import { useUnsavedChanges } from "../composables/useUnsavedChanges";

type Source = "local" | "apizero" | "custom";
type Settings = { source: Source; hasKey: boolean; customAvailable: boolean };
const endpoint = "inventory/barcode-settings";
const saved = ref<Settings>();
const source = ref<Source>("local");
const apiKey = ref("");
const removeKey = ref(false);
const busy = ref(false);
const error = ref("");
const { showToast } = useToast();
const { markSaved } = useUnsavedChanges(() => [source.value,apiKey.value,removeKey.value], busy);
const changed = computed(() => source.value !== saved.value?.source || removeKey.value || Boolean(apiKey.value.trim()));

const visible = ref(false);
const testing = ref(false);
const actions = ref<HTMLElement>();
const result = ref<{ success: boolean; message: string }>();
const mode = computed(() => removeKey.value ? "anonymous" : apiKey.value.trim() ? "draft" : saved.value?.hasKey ? "saved" : "anonymous");
watch([apiKey,source,removeKey], () => {
  result.value = undefined;
  error.value = "";
  if (!apiKey.value || source.value !== "apizero") visible.value = false;
});

async function testConnection() {
  if (busy.value || testing.value) return;
  testing.value = true;
  visible.value = false;
  error.value = "";
  result.value = undefined;
  try {
    result.value = await request<{success:boolean;message:string}>("inventory/barcode-test", {
      method:"POST",
      body: JSON.stringify({mode:mode.value, apiKey:mode.value==="draft" ? apiKey.value.trim() : undefined}),
    });
  } catch (e) {
    error.value = e instanceof Error ? e.message : "测试失败，请重试";
  } finally {
    testing.value = false;
    await nextTick();
    actions.value?.scrollIntoView?.({block:"nearest"});
  }
}

async function sync(save = false) {
  if (busy.value || testing.value || (save && !changed.value)) return;
  error.value = "";
  visible.value = false;
  result.value = undefined;
  busy.value = true;
  try {
    const settings = await request<Settings>(endpoint, save ? {
      method: "PUT",
      body: JSON.stringify({
        source: source.value,
        apiKey: source.value === "apizero" && !removeKey.value ? apiKey.value.trim() || undefined : undefined,
        removeKey: removeKey.value,
      }),
    } : undefined);
    saved.value = settings;
    source.value = settings.source;
    apiKey.value = "";
    removeKey.value = false;
    markSaved();
    if (save) showToast("商品数据源已保存");
  } catch (e) {
    error.value = e instanceof Error ? e.message : "操作失败，请重试";
  } finally {
    busy.value = false;
  }
}
onMounted(() => sync());
</script>

<template>
  <form class="barcode-settings" @submit.prevent="sync(true)">
    <p>仅对当前账号生效，优先查询家庭库存。</p>
    <p v-if="!saved && busy" role="status">正在读取设置…</p>
    <template v-if="saved">
      <fieldset :disabled="busy || testing">
        <legend>家庭中没有匹配商品时</legend>
        <label><input v-model="source" type="radio" value="local" />仅本地查询</label>
        <label><input v-model="source" type="radio" value="apizero" />极数本源 · 免费版</label>
        <label v-if="saved.customAvailable"><input v-model="source" type="radio" value="custom" />管理员配置的查询服务</label>
      </fieldset>
      <div v-if="source === 'apizero'" class="provider">
        <p>仅发送条码查询名称、品牌和规格，不上传照片和家庭库存。</p>
        <p>每日免费额度为匿名 5 次、普通账号持密钥 20 次，以<a href="https://apizero.cn/marketplace/barcode-lookup" target="_blank" rel="noopener noreferrer">服务商说明</a>为准。</p>
        <details>
          <summary>如何获取 API Key？</summary>
          <ol>
            <li>前往极数本源，注册或登录账号。</li>
            <li>在控制台的「API Key」页面创建密钥，或复制已有密钥。</li>
            <li>回到家藏，粘贴密钥，测试通过后点「保存设置」。</li>
          </ol>
          <a class="apply" href="https://apizero.cn/account/keys" target="_blank" rel="noopener noreferrer">前往申请 <ExternalLink :size="14" /></a>
        </details>
        <label class="key-label" for="barcode-key">API Key <span>{{ saved.hasKey ? '已配置' : '选填' }}</span></label>
        <div class="key-field">
          <input id="barcode-key" v-model="apiKey" :type="visible ? 'text' : 'password'" :disabled="busy || testing || removeKey" maxlength="512"
            autocomplete="new-password" autocapitalize="off" spellcheck="false" :placeholder="saved.hasKey ? '留空保留原密钥' : '留空使用匿名额度'" />
          <button type="button" :disabled="!apiKey || busy || testing || removeKey" :aria-label="visible?'隐藏密钥':'显示密钥'" @click="visible=!visible">
            <component :is="visible?EyeOff:Eye" :size="18" />
          </button>
        </div>
        <p>密钥加密保存。{{mode==='anonymous'?'匿名测试将查询示例条码，可能占用 1 次额度。':mode==='saved'?'将验证已保存的密钥，不消耗商品查询额度。':'测试不保存密钥，不占商品查询额度。'}}</p>
      </div>
      <p v-else-if="source==='custom'">仅向管理员配置的服务发送条码，使用该服务单独配置的凭据。</p>
      <label v-if="saved.hasKey" class="remove"><input v-model="removeKey" :disabled="busy || testing" type="checkbox" @change="apiKey=''" />保存时移除极数本源密钥</label>
    </template>
    <p v-if="error" class="form-error" role="alert">{{error}}</p>
    <p v-if="result" role="status" :class="result.success?'verified':'form-error'">{{result.message}}</p>
    <div v-if="saved" ref="actions" class="actions">
      <button v-if="source==='apizero'" class="secondary-action" :disabled="busy || testing" type="button" @click="testConnection">{{testing?'测试中…':'测试连接'}}</button>
      <button class="primary-button" :disabled="busy || testing || !changed" type="submit">{{busy?'保存中…':'保存设置'}}</button>
    </div>
    <button v-else-if="!busy" type="button" class="secondary-action" @click="sync()">重新加载</button>
  </form>
</template>

<style scoped>
.barcode-settings {display:grid;gap:14px;max-width:560px;margin:auto;min-width:0;font-size:14px;color:var(--text)}
p {margin:0;font-size:13px;line-height:1.6;color:var(--muted);overflow-wrap:anywhere}
fieldset {display:grid;gap:6px;border:0;margin:0;padding:0;min-width:0}
legend {padding:0;margin-bottom:8px;font-weight:600}
fieldset label,.remove {display:flex;align-items:center;gap:9px;min-height:44px;cursor:pointer}
fieldset label {border:1px solid var(--line);border-radius:9px;padding:8px 12px}
fieldset label:has(:checked) {background:var(--green-soft);border-color:var(--green);color:var(--green)}
input:is([type=radio],[type=checkbox]) {accent-color:var(--green);width:17px;height:17px;min-height:0;margin:0}
.provider {display:grid;gap:8px;min-width:0}
.key-label {display:flex;gap:8px;align-items:center;font-weight:600;margin-top:4px}
.key-label span {font-weight:400;color:var(--muted);font-size:12px}
.key-field input {width:100%;min-width:0;font-size:16px;min-height:44px;border:1px solid var(--line);border-radius:8px;padding:8px 44px 8px 10px;background:var(--surface);color:var(--text)}
a {color:var(--green)}
button {min-height:44px}
.form-error {color:var(--red)}
summary,.apply {color:var(--green);cursor:pointer;line-height:40px}
details {background:var(--surface-soft);border-radius:8px;padding:0 10px;font-size:13px}
ol {margin:0;padding-left:20px;line-height:1.7}
.apply {display:inline-flex;align-items:center;gap:5px}
.key-field {position:relative;min-width:0}
.key-field button {position:absolute;right:0;top:0;width:44px;display:grid;place-items:center;border:0;background:transparent;color:var(--muted);cursor:pointer}
.key-field button:disabled {opacity:.4;cursor:default}
.actions {display:flex;gap:10px}
.actions button {flex:1;justify-content:center}
.verified {color:var(--green)}
@media(max-width:760px) {
  .barcode-settings {gap:9px}
  .provider {gap:5px}
  .actions {scroll-margin-bottom:calc(90px + var(--safe-bottom,12px));margin-bottom:20px}
}
</style>
