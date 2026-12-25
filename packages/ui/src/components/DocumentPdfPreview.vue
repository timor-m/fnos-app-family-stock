<script setup lang="ts">
import {onBeforeUnmount,onMounted,ref,watch} from 'vue';
import {ChevronLeft,ChevronRight,ZoomIn,ZoomOut,Download,Image} from '@lucide/vue';
import {apiUrl} from '../utils/api';
import {openDocumentPdf,type DocumentPdf} from '../utils/document-pdf';
import {documentLimits} from '../../../shared/documents';
const props=defineProps<{fileId:string;name:string;staged?:boolean;coverSelectable?:boolean;coverPage?:number}>();
const emit=defineEmits<{pageCount:[count:number];setCover:[page:number]}>();
const page=ref(1),count=ref(0),image=ref(''),pending=ref(false),error=ref(''),zoom=ref(1);
let pdf:DocumentPdf|undefined,controller:AbortController|undefined,sequence=0,timer:ReturnType<typeof setTimeout>|undefined;
function clearImage(){if(image.value)URL.revokeObjectURL(image.value);image.value='';}
function dispose(){sequence++;clearTimeout(timer);controller?.abort();controller=undefined;pdf?.destroy();pdf=undefined;clearImage();pending.value=false;}
function timeout(ms:number,seq:number){clearTimeout(timer);timer=setTimeout(()=>{if(sequence!==seq)return;dispose();error.value='PDF 处理超时，请重试或下载原件查看';},ms);}
async function load(){
 dispose();const seq=sequence;error.value='';count.value=0;page.value=1;zoom.value=1;pending.value=true;
 controller=new AbortController();const signal=controller.signal;timeout(30000,seq);
 try{
  const response=await fetch(apiUrl(`documents/${props.staged?'uploads':'files'}/${encodeURIComponent(props.fileId)}`),{signal,cache:'no-store'});
  if(!response.ok){if(response.status===401)window.dispatchEvent(new Event('family-stock-session-expired'));throw new Error(response.status===403||response.status===404?'附件已过期或访问权限已变化，请重新打开':'PDF 读取失败，请重试');}
  const data=new Uint8Array(await response.arrayBuffer());if(signal.aborted)throw new DOMException('预览已关闭','AbortError');
  if(data.length>documentLimits.pdfBytes)throw new Error('PDF 超出预览大小限制，请下载原件查看');
  const opened=await openDocumentPdf(data,signal);
  if(seq!==sequence||document.hidden){opened.destroy();return;}
  pdf=opened;count.value=opened.pageCount;emit('pageCount',count.value);clearTimeout(timer);await renderPage(1);
 }catch(e){if(seq===sequence&&!signal.aborted){error.value=e instanceof Error?e.message:'PDF 预览失败，请下载原件查看';dispose();}}
 finally{if(seq===sequence){clearTimeout(timer);pending.value=false;}}
}
async function renderPage(next:number){
 if(!pdf||next<1||next>count.value)return;
 const seq=++sequence;page.value=next;zoom.value=1;clearImage();error.value='';pending.value=true;timeout(20000,seq);
 try{const blob=await pdf.render(next);if(seq===sequence&&!document.hidden)image.value=URL.createObjectURL(blob);}
 catch(e){if(seq===sequence){error.value=e instanceof Error?e.message:'页面图片生成失败';dispose();}}
 finally{if(seq===sequence){clearTimeout(timer);pending.value=false;}}
}
function hide(){if(document.hidden){dispose();error.value='预览已暂停';}}
watch(()=>[props.fileId,props.staged],()=>void load(),{immediate:true});
onMounted(()=>document.addEventListener('visibilitychange',hide));
onBeforeUnmount(()=>{dispose();document.removeEventListener('visibilitychange',hide);});
</script>
<template>
 <div class="document-pdf-preview">
  <div v-if="count" class="pdf-toolbar">
   <div class="pdf-paging"><button type="button" aria-label="PDF 上一页" :disabled="pending||page<=1||!image" @click="renderPage(page-1)"><ChevronLeft :size="18"/></button><span aria-live="polite">{{page}} / {{count}} 页</span><button type="button" aria-label="PDF 下一页" :disabled="pending||page>=count||!image" @click="renderPage(page+1)"><ChevronRight :size="18"/></button></div>
   <div class="pdf-zoom"><button type="button" aria-label="缩小 PDF 页面" :disabled="!image||zoom<=1" @click="zoom=Math.max(1,zoom-.5)"><ZoomOut :size="17"/></button><span>{{Math.round(zoom*100)}}%</span><button type="button" aria-label="放大 PDF 页面" :disabled="!image||zoom>=4" @click="zoom=Math.min(4,zoom+.5)"><ZoomIn :size="17"/></button><a v-if="image" :href="image" :download="`${name.replace(/\.pdf$/i,'')}-第${page}页.jpg`" aria-label="下载当前 PDF 页图片"><Download :size="17"/></a></div>
  </div>
  <div v-if="coverSelectable&&image" class="pdf-cover-action"><button type="button" :disabled="coverPage===page" @click="emit('setCover',page)"><Image :size="14"/>{{coverPage===page?'当前封面':'将此页设为封面'}}</button></div>
  <p v-if="pending" role="status">正在生成第 {{page}} 页图片…</p>
  <p v-else-if="error" class="form-error" role="alert">{{error}} <button type="button" class="pdf-retry" @click="load">重试</button></p>
  <div v-else-if="image" :key="page" class="pdf-image-scroll"><img :src="image" :alt="`${name}，第 ${page} 页`" :style="{width:`${zoom*100}%`}"/></div>
 </div>
</template>
<style scoped>
.pdf-cover-action{display:flex;justify-content:flex-end;padding:0 8px 4px}.pdf-cover-action button{display:inline-flex;align-items:center;gap:5px;border:0;background:none;color:var(--green);font:inherit;font-size:12px;min-height:32px;padding:0 4px;cursor:pointer}.pdf-cover-action button:disabled{color:var(--muted);cursor:default}
.document-pdf-preview{min-width:0;background:var(--surface-soft);border-radius:8px;overflow:hidden}.pdf-toolbar{display:flex;align-items:center;justify-content:space-between;gap:4px;flex-wrap:wrap;border-bottom:1px solid var(--line);padding:3px 4px}.pdf-paging,.pdf-zoom{display:flex;align-items:center;gap:2px;font-size:11px;color:var(--muted)}.pdf-toolbar button,.pdf-toolbar a{display:inline-flex;align-items:center;justify-content:center;width:34px;height:38px;border:0;border-radius:6px;background:none;color:var(--muted);padding:0;cursor:pointer}.pdf-toolbar button:hover,.pdf-toolbar a:hover{color:var(--green);background:var(--green-soft)}.pdf-toolbar button:disabled{opacity:.35;cursor:default}.pdf-paging span{min-width:58px;text-align:center}.pdf-zoom span{min-width:32px;text-align:center}.document-pdf-preview>p{padding:16px;margin:0;font-size:12px;line-height:1.7}.pdf-retry{border:0;background:none;color:var(--green);cursor:pointer}.pdf-image-scroll{overflow:auto;max-height:55dvh}.pdf-image-scroll img{display:block;max-width:none;height:auto}
@media(max-width:360px){.pdf-toolbar button,.pdf-toolbar a{width:29px}.pdf-paging span{min-width:51px}}
</style>
