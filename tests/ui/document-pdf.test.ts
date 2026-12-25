import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {flushPromises,mount} from '@vue/test-utils';
import Preview from '../../packages/ui/src/components/DocumentPdfPreview.vue';
import {openDocumentPdf} from '../../packages/ui/src/utils/document-pdf';
vi.mock('../../packages/ui/src/utils/document-pdf',()=>({openDocumentPdf:vi.fn()}));
vi.mock('../../packages/ui/src/utils/api',()=>({apiUrl:(path:string)=>`http://localhost/api/${path}`}));
let wrapper:ReturnType<typeof mount>|undefined;
const render=vi.fn(),destroy=vi.fn();
beforeEach(()=>{
 vi.useRealTimers();render.mockReset().mockResolvedValue(new Blob(['jpeg'],{type:'image/jpeg'}));destroy.mockReset();
 vi.mocked(openDocumentPdf).mockReset().mockResolvedValue({pageCount:3,render,destroy});
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,arrayBuffer:async()=>new Uint8Array([37,80,68,70]).buffer}));
 let id=0;Object.defineProperty(URL,'createObjectURL',{configurable:true,value:vi.fn(()=>`blob:page-${++id}`)});Object.defineProperty(URL,'revokeObjectURL',{configurable:true,value:vi.fn()});
 Object.defineProperty(document,'hidden',{configurable:true,value:false});
});
afterEach(()=>{wrapper?.unmount();wrapper=undefined;vi.unstubAllGlobals();vi.useRealTimers();});
async function setup(staged=false){wrapper=mount(Preview,{props:{fileId:'pdf',name:'合成.pdf',staged}});await flushPromises();return wrapper;}
it('loads originals on demand, renders one page at a time and downloads the displayed image',async()=>{
 const w=await setup();expect(fetch).toHaveBeenCalledWith('http://localhost/api/documents/files/pdf',expect.objectContaining({cache:'no-store'}));
 expect(w.emitted('pageCount')).toEqual([[3]]);expect(render).toHaveBeenCalledExactlyOnceWith(1);expect(w.get('img').attributes('src')).toBe('blob:page-1');
 expect(w.get('[aria-label="PDF 上一页"]').attributes('disabled')).toBeDefined();
 await w.get('[aria-label="放大 PDF 页面"]').trigger('click');expect(w.get('img').attributes('style')).toContain('150%');
 await w.get('[aria-label="PDF 下一页"]').trigger('click');await flushPromises();
 expect(render).toHaveBeenLastCalledWith(2);expect(w.text()).toContain('2 / 3 页');expect(w.get('img').attributes('style')).toContain('100%');expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:page-1');
 expect(w.get('a[download]').attributes('download')).toBe('合成-第2页.jpg');
 await w.get('[aria-label="PDF 下一页"]').trigger('click');await flushPromises();expect(w.get('[aria-label="PDF 下一页"]').attributes('disabled')).toBeDefined();
 await w.get('[aria-label="PDF 上一页"]').trigger('click');await flushPromises();expect(render).toHaveBeenLastCalledWith(2);
});
it('previews owner-only staged files and revokes all images/workers when unmounted',async()=>{
 const w=await setup(true);expect(fetch).toHaveBeenCalledWith('http://localhost/api/documents/uploads/pdf',expect.anything());
 const signal=vi.mocked(openDocumentPdf).mock.calls[0][1];w.unmount();wrapper=undefined;
 expect(signal.aborted).toBe(true);expect(destroy).toHaveBeenCalled();expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:page-1');
});
it('discards a late render after backgrounding and permits an explicit reload',async()=>{
 let resolve!:(blob:Blob)=>void;render.mockImplementationOnce(()=>new Promise(r=>resolve=r));
 const w=await setup();expect(w.find('img').exists()).toBe(false);
 Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));resolve(new Blob(['late']));await flushPromises();
 expect(URL.createObjectURL).not.toHaveBeenCalled();expect(destroy).toHaveBeenCalled();expect(w.text()).toContain('预览已暂停');
 Object.defineProperty(document,'hidden',{configurable:true,value:false});await w.get('.pdf-retry').trigger('click');await flushPromises();expect(w.find('img').exists()).toBe(true);
});
it('shows access failures without parsing bytes and retries transient failures',async()=>{
 vi.mocked(fetch).mockResolvedValueOnce({ok:false,status:404} as Response);
 const w=await setup();expect(w.text()).toContain('访问权限已变化');expect(openDocumentPdf).not.toHaveBeenCalled();
 await w.get('.pdf-retry').trigger('click');await flushPromises();expect(w.find('img').exists()).toBe(true);
});
it('destroys timed-out work and ignores its late result',async()=>{
 vi.useFakeTimers();let resolve!:(value:any)=>void;vi.mocked(openDocumentPdf).mockImplementationOnce(()=>new Promise(r=>resolve=r));
 const w=await setup();await vi.advanceTimersByTimeAsync(30001);expect(w.text()).toContain('处理超时');
 const late={pageCount:3,render,destroy};resolve(late);await flushPromises();expect(w.find('img').exists()).toBe(false);expect(destroy).toHaveBeenCalled();
});
