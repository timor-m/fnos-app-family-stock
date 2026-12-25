<script setup lang="ts">
import {computed,nextTick,onBeforeUnmount,onMounted,reactive,ref,watch} from 'vue';
import {Swiper,SwiperSlide} from 'swiper/vue';
import {A11y,Keyboard,Virtual,Zoom} from 'swiper/modules';
import type {Swiper as SwiperInstance} from 'swiper';
import {ChevronLeft,ChevronRight,Download,Image,RotateCcw,X,ZoomIn,ZoomOut} from '@lucide/vue';
import 'swiper/css';
import 'swiper/css/zoom';
import 'swiper/css/virtual';
import {apiUrl} from '../utils/api';
import {useOverlay} from '../composables/useOverlay';
import {documentLimits,type DocumentFile} from '../../../shared/documents';
import type {DocumentPdf} from '../utils/document-pdf';

const props=defineProps<{files:DocumentFile[];initialFileId:string;pageCounts?:Record<string,number>;canEdit?:boolean;busy?:boolean;coverFileId?:string|null;coverPage?:number}>();
const emit=defineEmits<{close:[];select:[id:string];pageCount:[id:string,count:number];setCover:[id:string,page:number]}>();
type Slide={key:string;file:DocumentFile;page:number};
type State={pending:boolean;error:string};
const panel=ref<HTMLElement|null>(null),open=ref(true),index=ref(0),scale=ref(1);
const counts=reactive<Record<string,number>>({...props.pageCounts}),images=reactive<Record<string,string>>({}),states=reactive<Record<string,State>>({});
const slides=computed<Slide[]>(()=>props.files.flatMap(file=>Array.from({length:file.mimeType==='application/pdf'?counts[file.id]||1:1},(_,i)=>({key:`${file.id}:${i+1}`,file,page:i+1}))));
const initialIndex=Math.max(0,slides.value.findIndex(slide=>slide.file.id===props.initialFileId));
index.value=initialIndex;
const current=computed(()=>slides.value[index.value]);
const currentImage=computed(()=>current.value?images[current.value.key]:'');
const isCover=computed(()=>current.value?.file.id===props.coverFileId&&current.value.page===(props.coverPage||1));
let swiper:SwiperInstance|undefined,closed=false,syncing=false;
const jobs=new Map<string,AbortController>();
let pdfId='',pdf:DocumentPdf|undefined,pdfController:AbortController|undefined,pdfTask:Promise<DocumentPdf>|undefined,pdfQueue:Promise<unknown>=Promise.resolve();
function close(){dispose();emit('close');}
useOverlay(open,panel,close);
function releasePdf(){pdfController?.abort();pdfController=undefined;pdf?.destroy();pdf=undefined;pdfId='';pdfTask=undefined;pdfQueue=Promise.resolve();}
function dispose(){
 if(closed)return;closed=true;open.value=false;
 for(const controller of jobs.values())controller.abort();jobs.clear();releasePdf();
 for(const key of Object.keys(images)){URL.revokeObjectURL(images[key]);delete images[key];}
}
async function source(file:DocumentFile):Promise<DocumentPdf>{
 if(pdfId===file.id&&pdfTask)return pdfTask;
 releasePdf();pdfId=file.id;pdfController=new AbortController();const signal=pdfController.signal;
 pdfTask=(async()=>{
  const response=await fetch(apiUrl(`documents/files/${encodeURIComponent(file.id)}`),{signal,cache:'no-store'});
  checkResponse(response);
  const data=new Uint8Array(await response.arrayBuffer());
  if(data.length>documentLimits.pdfBytes)throw new Error('PDF 超出预览大小限制，请下载原件查看');
  const {openDocumentPdf}=await import('../utils/document-pdf');const opened=await openDocumentPdf(data,signal);
  if(signal.aborted||closed){opened.destroy();throw new DOMException('预览已关闭','AbortError');}
  pdf=opened;
  const selectedKey=current.value?.key;syncing=true;counts[file.id]=opened.pageCount;emit('pageCount',file.id,opened.pageCount);
  await nextTick();
  if(!closed&&!signal.aborted){
   swiper?.update();const target=slides.value.findIndex(slide=>slide.key===selectedKey);
   if(target>=0){index.value=target;swiper?.slideTo(target,0);}
  }
  syncing=false;return opened;
 })();
 return pdfTask;
}
function checkResponse(response:Response){
 if(response.ok)return;
 if(response.status===401)window.dispatchEvent(new Event('family-stock-session-expired'));
 throw new Error(response.status===403||response.status===404?'文件不存在或访问权限已变化，请重新打开证照':'图片读取失败，请重试');
}
async function load(slide:Slide){
 if(closed||images[slide.key]||jobs.has(slide.key))return;
 const controller=new AbortController(),signal=controller.signal;const state=reactive({pending:true,error:''});states[slide.key]=state;jobs.set(slide.key,controller);
 const timer=setTimeout(()=>{
  if(jobs.get(slide.key)!==controller)return;
  controller.abort();if(pdfId===slide.file.id)releasePdf();state.pending=false;state.error='预览处理超时，请重试或下载原件查看';jobs.delete(slide.key);
 },30000);
 try{
  let blob:Blob;
  if(slide.file.mimeType==='application/pdf'){
   const opened=await source(slide.file);
   const render=pdfQueue.catch(()=>{}).then(()=>{if(signal.aborted)throw new DOMException('预览已切换','AbortError');return opened.render(slide.page);});
   pdfQueue=render;blob=await render;
  }else{
   const response=await fetch(apiUrl(`documents/files/${encodeURIComponent(slide.file.id)}`),{signal,cache:'no-store'});checkResponse(response);blob=await response.blob();
  }
  if(!closed&&!document.hidden&&!signal.aborted&&jobs.get(slide.key)===controller)images[slide.key]=URL.createObjectURL(blob);
 }catch(e){if(!closed&&!signal.aborted)state.error=e instanceof Error?e.message:'图片读取失败，请重试';}
 finally{clearTimeout(timer);if(jobs.get(slide.key)===controller){state.pending=false;jobs.delete(slide.key);}}
}
function prepare(){
 if(closed||!current.value)return;
 scale.value=1;swiper?.zoom?.out();
 const adjacent=slides.value.slice(Math.max(0,index.value-1),index.value+2);
 const needed=new Set(adjacent.map(slide=>slide.key));
 for(const [key,controller] of jobs)if(!needed.has(key)){controller.abort();jobs.delete(key);delete states[key];}
 for(const key of Object.keys(images))if(!needed.has(key)){URL.revokeObjectURL(images[key]);delete images[key];}
 if(pdfId&&pdfId!==current.value.file.id)releasePdf();
 emit('select',current.value.file.id);void load(current.value);
 for(const slide of adjacent)if(slide.key!==current.value.key&&slide.file.mimeType!=='application/pdf')void load(slide);
}
function initialized(instance:SwiperInstance){swiper=instance;prepare();}
function changed(instance:SwiperInstance){if(syncing||closed)return;index.value=instance.activeIndex;prepare();}
function navigate(offset:number){swiper?.slideTo(Math.max(0,Math.min(slides.value.length-1,index.value+offset)));}
function zoom(amount:number){swiper?.zoom.in(Math.max(1,Math.min(4,scale.value+amount)));}
function retry(){if(!current.value)return;delete states[current.value.key];if(pdfId===current.value.file.id&&!pdf)releasePdf();void load(current.value);}
function hide(){if(document.hidden)close();}
watch(()=>props.files.map(file=>file.id).join(','),(value,old)=>{if(value!==old)close();});
onMounted(()=>{document.addEventListener('visibilitychange',hide);window.addEventListener('family-stock-session-changing',close);});
onBeforeUnmount(()=>{dispose();document.removeEventListener('visibilitychange',hide);window.removeEventListener('family-stock-session-changing',close);});
</script>

<template>
 <Teleport to="body">
  <section ref="panel" class="document-image-viewer" tabindex="-1" role="dialog" aria-modal="true" aria-label="证照大图预览" @click.self="close">
   <Swiper class="document-viewer-swiper" :modules="[A11y,Keyboard,Virtual,Zoom]" :initial-slide="initialIndex" :slides-per-view="1" :space-between="24" :long-swipes-ratio=".3" :zoom="{maxRatio:4,minRatio:1,toggle:true}" :keyboard="{enabled:true,onlyInViewport:true}" :virtual="{addSlidesBefore:1,addSlidesAfter:1}" :a11y="{slideLabelMessage:'第 {{index}} 张，共 {{slidesLength}} 张'}" :speed="250" @swiper="initialized" @slide-change="changed" @zoom-change="(_swiper,value)=>scale=value">
    <SwiperSlide v-for="(slide,slideIndex) in slides" :key="slide.key" :virtual-index="slideIndex">
     <div class="swiper-zoom-container">
      <img v-if="images[slide.key]" :src="images[slide.key]" :alt="`${slide.file.pageName||slide.file.name}${slide.file.mimeType==='application/pdf'?'，第 '+slide.page+' 页':''}`" draggable="false"/>
     </div>
     <div v-if="slideIndex===index&&!images[slide.key]" class="document-viewer-status"><p v-if="states[slide.key]?.pending" role="status">{{slide.file.mimeType==='application/pdf'?'正在生成分页图片…':'正在读取原图…'}}</p><template v-else-if="states[slide.key]?.error"><p role="alert">{{states[slide.key].error}}</p><button type="button" @click.stop="retry"><RotateCcw :size="16"/>重试</button></template></div>
    </SwiperSlide>
   </Swiper>
   <header class="document-viewer-header"><div><strong>{{current?.file.pageName||current?.file.name}}</strong><small v-if="current?.file.mimeType==='application/pdf'">第 {{current.page}} / {{counts[current.file.id]||'…'}} 页</small></div><a v-if="current" :href="apiUrl(`documents/files/${current.file.id}?download=1`)" :download="current.file.name" aria-label="下载附件原件" title="下载原件"><Download :size="20"/></a><button type="button" aria-label="关闭大图预览" title="关闭" @click="close"><X :size="23"/></button></header>
   <button class="document-viewer-arrow previous" type="button" aria-label="上一张" :disabled="index<=0" @click="navigate(-1)"><ChevronLeft :size="28"/></button>
   <button class="document-viewer-arrow next" type="button" aria-label="下一张" :disabled="index>=slides.length-1" @click="navigate(1)"><ChevronRight :size="28"/></button>
   <footer class="document-viewer-footer">
    <div class="document-viewer-zoom"><button type="button" aria-label="缩小图片" :disabled="!currentImage||scale<=1" @click="zoom(-.5)"><ZoomOut :size="19"/></button><button class="document-viewer-scale" type="button" aria-label="还原图片大小" :disabled="!currentImage" @click="swiper?.zoom.out()">{{Math.round(scale*100)}}%</button><button type="button" aria-label="放大图片" :disabled="!currentImage||scale>=4" @click="zoom(.5)"><ZoomIn :size="19"/></button></div>
    <div class="document-viewer-pager"><button type="button" aria-label="上一张图片" :disabled="index<=0" @click="navigate(-1)"><ChevronLeft :size="19"/></button><span aria-live="polite">{{index+1}} / {{slides.length}}</span><button type="button" aria-label="下一张图片" :disabled="index>=slides.length-1" @click="navigate(1)"><ChevronRight :size="19"/></button></div>
    <div class="document-viewer-actions"><button v-if="canEdit&&current" type="button" :class="{selected:isCover}" :aria-label="isCover?'当前封面':'设为封面'" :title="isCover?'当前封面':'设为封面'" :disabled="busy||isCover||!currentImage" @click="emit('setCover',current.file.id,current.page)"><Image :size="19"/></button><a v-if="current?.file.mimeType==='application/pdf'&&currentImage" :href="currentImage" :download="`${current.file.name.replace(/\.pdf$/i,'')}-第${current.page}页.jpg`" aria-label="下载当前页图片" title="下载当前页 JPG"><Download :size="19"/></a></div>
   </footer>
  </section>
 </Teleport>
</template>

<style scoped>
.document-image-viewer{position:fixed;inset:0;z-index:1000;width:100%;height:100%;height:100dvh;overflow:hidden;isolation:isolate;background:rgba(0,0,0,.9);color:#fff;outline:none;--swiper-theme-color:#fff;--swiper-wrapper-transition-timing-function:ease}.document-viewer-swiper{position:absolute;inset:0;width:100%;height:100%}.document-viewer-swiper :deep(.swiper-slide){height:100%;overflow:hidden}.document-viewer-swiper :deep(.swiper-zoom-container){width:100%;height:100%;padding:0}.swiper-zoom-container img{display:block;width:100%;height:100%;max-width:100%;max-height:100%;object-fit:contain;user-select:none;-webkit-user-drag:none}.document-viewer-header{position:absolute;inset:0 0 auto;z-index:3;display:flex;align-items:center;gap:8px;padding:max(14px,env(safe-area-inset-top)) max(20px,env(safe-area-inset-right)) 28px max(20px,env(safe-area-inset-left));background:linear-gradient(#0009,transparent);pointer-events:none}.document-viewer-header>div{flex:1;min-width:0;display:grid;gap:4px}.document-viewer-header strong{font-size:14px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.document-viewer-header small{font-size:11px;color:#ffffffb3}.document-image-viewer button,.document-image-viewer a{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;width:42px;height:42px;border:0;border-radius:50%;background:transparent;color:#fff;cursor:pointer;text-decoration:none;padding:0;pointer-events:auto}.document-image-viewer button:hover,.document-image-viewer a:hover{background:#ffffff1f}.document-image-viewer button:disabled{opacity:.3;cursor:default}.document-image-viewer button:focus-visible,.document-image-viewer a:focus-visible{outline:2px solid #fff;outline-offset:3px}.document-image-viewer .document-viewer-arrow{position:absolute;z-index:2;top:50%;transform:translateY(-50%);background:#0004;width:48px;height:48px}.document-viewer-arrow.previous{left:max(20px,env(safe-area-inset-left))}.document-viewer-arrow.next{right:max(20px,env(safe-area-inset-right))}.document-image-viewer .document-viewer-arrow:disabled{opacity:0;pointer-events:none}.document-viewer-footer{position:absolute;inset:auto 0 0;z-index:3;display:flex;align-items:center;justify-content:center;gap:20px;flex-wrap:wrap;padding:28px max(16px,env(safe-area-inset-right)) max(12px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left));background:linear-gradient(transparent,#0009);pointer-events:none}.document-viewer-zoom,.document-viewer-pager,.document-viewer-actions{display:flex;align-items:center;gap:2px;pointer-events:auto}.document-image-viewer .document-viewer-scale{width:50px;font-size:12px;font-variant-numeric:tabular-nums}.document-viewer-pager>span{font-size:12px;min-width:56px;text-align:center;font-variant-numeric:tabular-nums}.document-viewer-actions .selected{color:#a5e5bb!important;opacity:.8!important}.document-viewer-status{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:80px 32px;text-align:center;pointer-events:none}.document-viewer-status p{font-size:13px;line-height:1.8;color:#ffffffe0;max-width:460px;margin:0}.document-viewer-status button{width:auto;padding:0 16px;gap:7px;border-radius:22px;background:#ffffff1a;pointer-events:auto}
@media(max-width:760px){.document-viewer-header{padding-left:max(12px,env(safe-area-inset-left));padding-right:max(12px,env(safe-area-inset-right))}.document-image-viewer .document-viewer-arrow{display:none}.document-viewer-footer{gap:8px;padding-inline:8px}.document-viewer-footer button,.document-viewer-footer a{width:36px;height:42px}.document-image-viewer .document-viewer-scale{width:42px}.document-viewer-pager>span{min-width:46px}.document-viewer-header strong{font-size:13px}}
@media(max-width:350px){.document-viewer-footer{gap:2px}.document-viewer-footer button,.document-viewer-footer a{width:32px}.document-image-viewer .document-viewer-scale{width:38px}.document-viewer-pager>span{min-width:40px}}
@media(prefers-reduced-motion:reduce){.document-viewer-swiper :deep(.swiper-wrapper){transition-duration:0ms!important}}
</style>
