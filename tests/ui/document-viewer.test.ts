import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {flushPromises,mount} from '@vue/test-utils';
import Viewer from '../../packages/ui/src/components/DocumentImageViewer.vue';
import {openDocumentPdf} from '../../packages/ui/src/utils/document-pdf';
const drivers=vi.hoisted(()=>({items:[] as any[]}));
vi.mock('swiper/vue',async()=>{
 const {defineComponent,h,onMounted}=await import('vue');
 return {
  Swiper:defineComponent({props:['initialSlide'],emits:['swiper','slideChange','zoomChange'],setup(props,{slots,emit}){
   const api={activeIndex:props.initialSlide||0,update:vi.fn(),slideTo:vi.fn((index:number)=>{api.activeIndex=index;emit('slideChange',api);}),zoom:{in:vi.fn((scale:number)=>emit('zoomChange',api,scale)),out:vi.fn(()=>emit('zoomChange',api,1))}};
   drivers.items.push(api);onMounted(()=>emit('swiper',api));return()=>h('div',{class:'swiper'},slots.default?.());
  }}),
  SwiperSlide:defineComponent({props:['virtualIndex'],setup(_,{slots}){return()=>h('div',{class:'swiper-slide'},slots.default?.());}})
 };
});
vi.mock('../../packages/ui/src/utils/document-pdf',()=>({openDocumentPdf:vi.fn()}));
vi.mock('../../packages/ui/src/utils/api',()=>({apiUrl:(path:string)=>`http://localhost/api/${path}`}));
const front={id:'front',name:'正面.png',pageName:'正面',mimeType:'image/png',size:100};
const back={...front,id:'back',name:'背面.png',pageName:'背面'};
const pdfFile={...front,id:'pdf',name:'扫描.pdf',pageName:'',mimeType:'application/pdf'};
const render=vi.fn(),destroy=vi.fn();let wrapper:ReturnType<typeof mount>|undefined;
beforeEach(()=>{
 drivers.items=[];render.mockReset().mockResolvedValue(new Blob(['page'],{type:'image/jpeg'}));destroy.mockReset();
 vi.mocked(openDocumentPdf).mockReset().mockResolvedValue({pageCount:3,render,destroy});
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,blob:async()=>new Blob(['original']),arrayBuffer:async()=>new Uint8Array([37,80,68,70]).buffer}));
 let next=0;Object.defineProperty(URL,'createObjectURL',{configurable:true,value:vi.fn(()=>`blob:viewer-${++next}`)});Object.defineProperty(URL,'revokeObjectURL',{configurable:true,value:vi.fn()});
 Object.defineProperty(document,'hidden',{configurable:true,value:false});
});
afterEach(()=>{wrapper?.unmount();wrapper=undefined;vi.unstubAllGlobals();vi.useRealTimers();});
async function setup(initialFileId='front',files=[front,back,pdfFile]){
 wrapper=mount(Viewer,{attachTo:document.body,props:{files,initialFileId,canEdit:true,coverFileId:'front',coverPage:1},global:{stubs:{Teleport:true}}});await flushPromises();return wrapper;
}
it('opens the clicked image, preloads adjacent photos and preserves original download URLs',async()=>{
 const w=await setup('back');expect(w.get('.document-viewer-header strong').text()).toBe('背面');expect(w.get('.document-viewer-pager span').text()).toBe('2 / 3');
 expect(fetch).toHaveBeenCalledTimes(2);expect(openDocumentPdf).not.toHaveBeenCalled();expect(w.get('[aria-label="下载附件原件"]').attributes('href')).toBe('http://localhost/api/documents/files/back?download=1');
 await w.get('[aria-label="上一张图片"]').trigger('click');await flushPromises();expect(w.get('.document-viewer-header strong').text()).toBe('正面');expect(w.get('[aria-label="上一张图片"]').attributes('disabled')).toBeDefined();

});
it('swipes PDF pages in the same gallery and can set or download the current page',async()=>{
 const w=await setup('pdf');expect(w.emitted('pageCount')).toEqual([['pdf',3]]);expect(w.get('.document-viewer-pager span').text()).toBe('3 / 5');expect(render).toHaveBeenCalledWith(1);
 await w.get('[aria-label="下一张图片"]').trigger('click');await flushPromises();expect(render).toHaveBeenLastCalledWith(2);expect(w.get('.document-viewer-header small').text()).toBe('第 2 / 3 页');
 expect(w.get('[aria-label="下载当前页图片"]').attributes('download')).toBe('扫描-第2页.jpg');await w.get('[aria-label="设为封面"]').trigger('click');expect(w.emitted('setCover')).toEqual([['pdf',2]]);
 await w.get('[aria-label="下一张图片"]').trigger('click');await flushPromises();expect(w.get('[aria-label="下一张图片"]').attributes('disabled')).toBeDefined();
});
it('closes on Escape, releases private resources and restores focus and the previous scroll lock',async()=>{
 const launch=document.createElement('button');document.body.append(launch);launch.focus();const previous=document.body.style.overflow;
 const w=await setup('pdf');const signal=vi.mocked(openDocumentPdf).mock.calls[0][1];expect(document.body.style.overflow).toBe('hidden');
 window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await flushPromises();
 expect(w.emitted('close')).toHaveLength(1);expect(signal.aborted).toBe(true);expect(destroy).toHaveBeenCalled();expect(URL.revokeObjectURL).toHaveBeenCalled();expect(document.body.style.overflow).toBe(previous);expect(document.activeElement).toBe(launch);launch.remove();
});
it('discards a delayed original when backgrounding or changing accounts',async()=>{
 let resolve!:(value:any)=>void;vi.mocked(fetch).mockImplementationOnce(()=>new Promise(r=>resolve=r));
 const w=await setup('front',[front]);Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));
 resolve({ok:true,blob:async()=>new Blob(['late private image'])});await flushPromises();expect(URL.createObjectURL).not.toHaveBeenCalled();expect(w.emitted('close')).toHaveLength(1);expect(w.find('img').exists()).toBe(false);
});
it('keeps an access error readable and supports retry without showing an old image',async()=>{
 vi.mocked(fetch).mockResolvedValueOnce({ok:false,status:404} as Response);const w=await setup('front',[front]);expect(w.get('[role="alert"]').text()).toContain('访问权限已变化');expect(w.find('img').exists()).toBe(false);
 await w.get('.document-viewer-status button').trigger('click');await flushPromises();expect(w.find('img').exists()).toBe(true);
});
it('releases distant original images while navigating a long gallery',async()=>{
 const files=Array.from({length:6},(_,i)=>({...front,id:'file-'+i,pageName:'第'+i+'张'}));await setup(files[0].id,files);expect(URL.createObjectURL).toHaveBeenCalledTimes(2);
 drivers.items.at(-1).slideTo(5);await flushPromises();expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:viewer-1');expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:viewer-2');expect(wrapper!.findAll('img')).toHaveLength(2);
});
