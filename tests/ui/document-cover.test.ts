import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {flushPromises,mount} from '@vue/test-utils';
import Cover from '../../packages/ui/src/components/DocumentCover.vue';
import {openDocumentPdf} from '../../packages/ui/src/utils/document-pdf';
import {queueDocumentCover} from '../../packages/ui/src/utils/document-cover';
vi.mock('../../packages/ui/src/utils/api',()=>({apiUrl:(path:string)=>`http://localhost/api/${path}`}));
vi.mock('../../packages/ui/src/utils/document-pdf',()=>({openDocumentPdf:vi.fn()}));
const photo={id:'image',name:'正面.png',pageName:'',mimeType:'image/png',size:100};
let wrappers:ReturnType<typeof mount>[]=[],observers:((entries:{isIntersecting:boolean}[])=>void)[]=[];
const render=vi.fn(),destroy=vi.fn();
beforeEach(()=>{
 observers=[];render.mockReset().mockResolvedValue(new Blob(['page']));destroy.mockReset();
 vi.mocked(openDocumentPdf).mockResolvedValue({pageCount:3,render,destroy});
 vi.stubGlobal('IntersectionObserver',class{constructor(callback:any){observers.push(callback);}observe(){}disconnect(){}});
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,blob:async()=>new Blob(['thumb']),arrayBuffer:async()=>new Uint8Array([37,80,68,70]).buffer}));
 let next=0;Object.defineProperty(URL,'createObjectURL',{configurable:true,value:vi.fn(()=>`blob:cover-${++next}`)});Object.defineProperty(URL,'revokeObjectURL',{configurable:true,value:vi.fn()});
 Object.defineProperty(document,'hidden',{configurable:true,value:false});
});
afterEach(()=>{wrappers.forEach(w=>w.unmount());wrappers=[];vi.unstubAllGlobals();});
function setup(file=photo,page=1){const w=mount(Cover,{props:{file,page}});wrappers.push(w);return w;}
it('loads thumbnails only when visible, clears them on backgrounding and reauthorizes on return',async()=>{
 const w=setup();await flushPromises();expect(fetch).not.toHaveBeenCalled();
 observers[0]([{isIntersecting:true}]);await flushPromises();expect(fetch).toHaveBeenCalledWith('http://localhost/api/documents/files/image?thumbnail=1',expect.objectContaining({cache:'no-store'}));expect(w.get('img').attributes('src')).toBe('blob:cover-1');
 Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));await flushPromises();expect(w.find('img').exists()).toBe(false);expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:cover-1');
 Object.defineProperty(document,'hidden',{configurable:true,value:false});document.dispatchEvent(new Event('visibilitychange'));await flushPromises();expect(fetch).toHaveBeenCalledTimes(2);expect(w.get('img').attributes('src')).toBe('blob:cover-2');
});
it('renders the chosen PDF page at thumbnail size and destroys its parser',async()=>{
 const w=setup({...photo,id:'pdf',mimeType:'application/pdf'},2);observers[0]([{isIntersecting:true}]);await flushPromises();
 expect(render).toHaveBeenCalledExactlyOnceWith(2,900);expect(destroy).toHaveBeenCalled();expect(w.find('img').exists()).toBe(true);
});
it('discards a stale image after its source changes and keeps failed covers quiet',async()=>{
 let resolve!:(response:any)=>void;vi.mocked(fetch).mockImplementationOnce(()=>new Promise(r=>resolve=r));
 const w=setup();observers[0]([{isIntersecting:true}]);await flushPromises();
 vi.mocked(fetch).mockResolvedValueOnce({ok:false,status:404} as Response);await w.setProps({file:{...photo,id:'different'}});resolve({ok:true,blob:async()=>new Blob(['stale'])});await flushPromises();
 expect(URL.createObjectURL).not.toHaveBeenCalled();expect(w.find('img').exists()).toBe(false);expect(w.find('svg').exists()).toBe(true);
});
it('keeps the placeholder until decoding completes and ignores a previous image decode',async()=>{
 const w=setup();observers[0]([{isIntersecting:true}]);await flushPromises();
 expect(w.classes()).toContain('is-loading');expect(w.classes()).not.toContain('has-image');
 let decoded!:()=>void;const old=w.get('img');Object.defineProperty(old.element,'decode',{value:()=>new Promise<void>(resolve=>decoded=resolve),configurable:true});
 await old.trigger('load');await w.setProps({file:{...photo,id:'replacement'}});await flushPromises();decoded();await flushPromises();
 expect(w.classes()).not.toContain('has-image');expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:cover-1');
 const current=w.get('img');Object.defineProperty(current.element,'decode',{value:async()=>{},configurable:true});await current.trigger('load');await flushPromises();
 expect(w.classes()).toContain('has-image');expect(w.classes()).not.toContain('is-loading');
});
it('releases an undecodable thumbnail and stops the loading placeholder',async()=>{
 const w=setup();observers[0]([{isIntersecting:true}]);await flushPromises();await w.get('img').trigger('error');await flushPromises();
 expect(w.find('img').exists()).toBe(false);expect(w.classes()).not.toContain('is-loading');expect(w.find('svg').exists()).toBe(true);expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:cover-1');
});
it('limits concurrent cover decoding and never runs an aborted queued job',async()=>{
 const a=new AbortController(),b=new AbortController(),c=new AbortController();let finishA!:(blob:Blob)=>void,finishB!:(blob:Blob)=>void;
 const first=queueDocumentCover(()=>new Promise(r=>finishA=r),a.signal),second=queueDocumentCover(()=>new Promise(r=>finishB=r),b.signal),thirdRun=vi.fn();
 const third=queueDocumentCover(thirdRun,c.signal);const rejected=expect(third).rejects.toHaveProperty('name','AbortError');await flushPromises();
 c.abort();await rejected;finishA(new Blob());finishB(new Blob());await Promise.all([first,second]);await flushPromises();expect(thirdRun).not.toHaveBeenCalled();
});
