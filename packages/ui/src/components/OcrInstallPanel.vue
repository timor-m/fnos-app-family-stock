<script setup lang="ts">
import {computed,onBeforeUnmount,ref,watch} from 'vue';
import {Download,RefreshCw,Copy} from '@lucide/vue';
import {apiUrl,request} from '../utils/api';
import type {OcrStatus} from '../types/api';
const props=defineProps<{status:OcrStatus|null;canManage?:boolean}>();
const emit=defineEmits<{status:[value:OcrStatus]}>();
const live=ref<OcrStatus|null>(null),busy=ref(false),error=ref(''),notice=ref('');
const status=computed(()=>live.value||props.status),installer=computed(()=>status.value?.installer);
const running=computed(()=>busy.value||installer.value?.running);
let timer:ReturnType<typeof setTimeout>|undefined,disposed=false;
function schedule(){clearTimeout(timer);if(!disposed&&installer.value?.running)timer=setTimeout(()=>void refresh(),2000);}
async function refresh(){try{live.value=await request<OcrStatus>('ocr/status');emit('status',live.value);error.value='';}catch(e){error.value=e instanceof Error?e.message:'状态读取失败';}finally{schedule();}}
watch(()=>props.status,value=>{live.value=value;schedule();},{immediate:true});
async function install(){if(running.value)return;busy.value=true;error.value='';try{const result=await request<{installer:NonNullable<OcrStatus['installer']>}>('ocr/install',{method:'POST'});live.value={...status.value!,installer:result.installer};await refresh();}catch(e){await refresh();error.value=e instanceof Error?e.message:'安装启动失败';}finally{busy.value=false;schedule();}}
async function copy(){try{await navigator.clipboard.writeText([installer.value?.errorMessage,...(installer.value?.logTail||[])].filter(Boolean).join('\n'));notice.value='日志已复制';}catch{notice.value='复制失败，请下载日志';}}
onBeforeUnmount(()=>{disposed=true;clearTimeout(timer);});
</script>
<template>
 <section class="ocr-install-panel" aria-label="OCR 环境安装">
  <div class="install-heading"><div><strong>OCR 环境安装</strong><p>{{running?'安装正在后台进行，可以离开此页面':status?.worker.ready?'OCR 已就绪':installer?.state==='failed'?'上次安装未完成，请查看错误后重试':'安装本地文字识别所需的环境'}}</p></div><button class="secondary-action" type="button" @click="refresh"><RefreshCw :size="14"/>刷新状态</button></div>
  <p v-if="installer?.stage&&running" role="status">当前阶段：{{installer.stage}}</p>
  <p v-if="installer?.errorMessage" class="form-error" role="alert">{{installer.errorMessage}}</p>
  <template v-else-if="!running && status?.worker.errorMessage">
    <p role="status">识别环境未就绪，可先手动填写商品资料。</p>
    <details><summary>查看技术详情</summary><p class="form-error">{{status.worker.errorMessage}}</p></details>
  </template>
  <p v-if="error" class="form-error" role="alert">{{error}}</p>
  <div class="install-actions"><button v-if="canManage&&installer?.installSupported!==false&&!status?.worker.ready" class="primary-button" type="button" :disabled="running" @click="install"><Download :size="14"/>{{running?'正在安装…':installer?.state==='failed'?'重新安装环境':'安装环境'}}</button><template v-if="canManage&&installer?.logTail.length"><button class="secondary-action" type="button" @click="copy"><Copy :size="14"/>复制日志</button><a class="secondary-action" :href="apiUrl('ocr/install-log')" download>下载日志</a></template></div>
  <p v-if="installer?.installSupported===false">Docker OCR 随镜像提供，请检查容器日志或更新镜像。</p>
  <p v-if="notice" role="status">{{notice}}</p>
  <details v-if="installer?.logTail.length" :open="installer.state==='failed'||installer.running"><summary>安装日志（最近 {{installer.logTail.length}} 行）</summary><pre tabindex="0" aria-label="OCR 安装日志">{{installer.logTail.join('\n')}}</pre><p>日志保留在应用日志目录，重启后仍可查看；下载包含当前日志文件的更多输出。</p></details>
  <p v-else-if="installer?.state==='failed'">尚未采集到安装输出，请重新安装以记录错误。</p>
 </section>
</template>
<style scoped>
.ocr-install-panel{border:1px solid var(--line);border-radius:10px;background:var(--surface);padding:14px;margin:10px 0;min-width:0;font-size:12px}.install-heading{display:flex;align-items:center;justify-content:space-between;gap:10px}.install-heading>div{min-width:0}.install-heading strong{font-size:13px}.ocr-install-panel p{color:var(--muted);line-height:1.6;margin:6px 0;overflow-wrap:anywhere}.ocr-install-panel p.form-error{color:var(--red)}.install-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}.ocr-install-panel button,.ocr-install-panel a{display:inline-flex;gap:5px;align-items:center;justify-content:center;font:inherit;font-size:12px;min-height:32px;white-space:nowrap}.ocr-install-panel summary{cursor:pointer;margin-top:12px;color:var(--text)}pre{max-height:260px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;padding:10px;background:var(--surface-soft);border-radius:7px;font-size:var(--type-caption);line-height:1.6;color:var(--text)}@media(max-width:760px){.ocr-install-panel{padding:12px}.ocr-install-panel button,.ocr-install-panel a{min-height:40px}}
</style>
