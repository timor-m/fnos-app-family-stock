<script setup lang="ts">
import {onBeforeUnmount,onMounted,ref,watch} from 'vue';
import {FileText} from '@lucide/vue';
import type {DocumentFile} from '../../../shared/documents';
import {apiUrl} from '../utils/api';
import {queueDocumentCover} from '../utils/document-cover';
import {documentLimits} from '../../../shared/documents';
const props=defineProps<{file:DocumentFile|null;page?:number;staged?:boolean;fit?:'cover'|'contain'}>();
const host=ref<HTMLElement|null>(null),imageElement=ref<HTMLImageElement|null>(null),image=ref(''),pending=ref(false),ready=ref(false),failed=ref(false);
let visible=false,observer:IntersectionObserver|undefined,controller:AbortController|undefined,sequence=0;
function clear(){sequence++;controller?.abort();controller=undefined;pending.value=false;ready.value=false;failed.value=false;if(image.value)URL.revokeObjectURL(image.value);image.value='';}
async function load(){
 const file=props.file;if(!file||!visible||document.hidden||image.value||pending.value)return;
 const seq=++sequence;controller=new AbortController();const signal=controller.signal,page=props.page||1;pending.value=true;ready.value=false;failed.value=false;
 const timer=setTimeout(()=>{if(seq===sequence){failed.value=true;controller?.abort();}},30000);
 try{
  const blob=await queueDocumentCover(async()=>{
   const response=await fetch(apiUrl(`documents/${props.staged?'uploads':'files'}/${encodeURIComponent(file.id)}${file.mimeType==='application/pdf'?'':'?thumbnail=1'}`),{signal,cache:'no-store'});
   if(!response.ok){if(response.status===401)window.dispatchEvent(new Event('family-stock-session-expired'));throw new Error('封面不可用');}
   if(file.mimeType!=='application/pdf')return await response.blob();
   const data=new Uint8Array(await response.arrayBuffer());if(data.length>documentLimits.pdfBytes)throw new Error('文件过大');
   const {openDocumentPdf}=await import('../utils/document-pdf');const pdf=await openDocumentPdf(data,signal);
   try{return await pdf.render(page,900);}finally{pdf.destroy();}
  },signal);
  if(seq===sequence&&!signal.aborted&&!document.hidden)image.value=URL.createObjectURL(blob);
 }catch{if(seq===sequence&&!signal.aborted)failed.value=true;}
 finally{clearTimeout(timer);if(seq===sequence)pending.value=false;}
}
async function decoded(event:Event){
 const element=event.target as HTMLImageElement,seq=sequence;if(element!==imageElement.value)return;
 try{if(typeof element.decode==='function')await element.decode();}
 catch{if(seq===sequence)imageFailed(event);return;}
 if(seq===sequence&&element===imageElement.value&&!document.hidden&&image.value)ready.value=true;
}
function imageFailed(event:Event){
 if(event.target!==imageElement.value)return;
 if(image.value)URL.revokeObjectURL(image.value);image.value='';ready.value=false;failed.value=true;
}
function visibility(){if(document.hidden)clear();else void load();}
watch(()=>[props.file?.id,props.file?.mimeType,props.page,props.staged],()=>{clear();void load();});
onMounted(()=>{
 document.addEventListener('visibilitychange',visibility);
 if(typeof IntersectionObserver==='undefined'){visible=true;void load();return;}
 observer=new IntersectionObserver(entries=>{visible=entries.some(e=>e.isIntersecting);if(visible)void load();},{rootMargin:'120px'});observer.observe(host.value!);
});
onBeforeUnmount(()=>{clear();observer?.disconnect();document.removeEventListener('visibilitychange',visibility);});
</script>
<template>
 <span ref="host" class="document-cover" :class="{'is-loading':pending||Boolean(image&&!ready),'has-image':ready,'is-contained':fit==='contain'}" aria-hidden="true">
  <span v-if="!failed" class="document-cover-placeholder"><span class="document-cover-skeleton"><span class="document-cover-avatar"></span><span class="document-cover-lines"><i></i><i></i><i></i></span></span></span>
  <FileText v-else :size="28" :stroke-width="1.2"/>
  <img v-if="image" ref="imageElement" :src="image" alt="" decoding="async" draggable="false" @load="decoded" @error="imageFailed"/>
 </span>
</template>
<style scoped>
.document-cover{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;overflow:hidden;background:var(--surface-soft);color:var(--muted)}.document-cover img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:center;opacity:0;transition:transform .25s ease}.document-cover.is-contained img{object-fit:contain}.document-cover.has-image img{opacity:1;animation:cover-image-in .22s ease both}.document-cover-placeholder{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;transition:opacity .22s ease;pointer-events:none}.document-cover.has-image .document-cover-placeholder{opacity:0;visibility:hidden;transition:opacity .22s ease,visibility 0s .22s}.document-cover-skeleton{position:relative;width:54%;max-width:160px;aspect-ratio:8/5;border:1px solid var(--line);border-radius:8px;background:var(--surface);opacity:.7}.document-cover-avatar{position:absolute;left:11%;top:22%;width:24%;height:56%;border-radius:12%;background:var(--surface-soft)}.document-cover-avatar::before{content:'';position:absolute;top:15%;left:29%;width:42%;aspect-ratio:1;border-radius:50%;background:var(--line-strong)}.document-cover-avatar::after{content:'';position:absolute;left:15%;bottom:13%;width:70%;height:29%;border-radius:50% 50% 12% 12%;background:var(--line-strong)}.document-cover-lines{position:absolute;left:45%;right:12%;top:25%;bottom:25%;display:flex;flex-direction:column;justify-content:center;gap:15%}.document-cover-lines i{display:block;width:100%;height:11%;border-radius:99px;background:var(--line)}.document-cover-lines i:nth-child(2){width:85%}.document-cover-lines i:last-child{width:64%}.document-cover.is-loading .document-cover-skeleton{animation:cover-breathe 1.8s ease-in-out infinite}.document-cover>svg{opacity:.45}.document-card:hover .document-cover:not(.is-contained) img{transform:scale(1.035)}@keyframes cover-image-in{from{opacity:0}to{opacity:1}}@keyframes cover-breathe{0%,100%{opacity:.45}50%{opacity:.8}}@media(prefers-reduced-motion:reduce){.document-cover img,.document-cover-placeholder,.document-cover.has-image .document-cover-placeholder{transition:none}.document-cover.is-loading .document-cover-skeleton,.document-cover.has-image img{animation:none}}
</style>
