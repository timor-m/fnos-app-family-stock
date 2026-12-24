import {afterEach,expect,it,vi} from 'vitest';
import {flushPromises,mount} from '@vue/test-utils';
import Panel from '../../packages/ui/src/components/OcrInstallPanel.vue';
import {request} from '../../packages/ui/src/utils/api';
vi.mock('../../packages/ui/src/utils/api',()=>({request:vi.fn(),apiUrl:(path:string)=>'/api/'+path}));
const wrappers:ReturnType<typeof mount>[]=[];
const status=(state='failed',supported=true)=>({worker:{ready:false},queue:{},installer:{state,running:state==='installing',errorMessage:'依赖安装失败',logTail:['synthetic pip error'],stage:'下载依赖',installSupported:supported}} as any);
afterEach(()=>{wrappers.splice(0).forEach(w=>w.unmount());vi.clearAllMocks();vi.useRealTimers();});
it('shows failed installation output directly with retry and downloadable logs',async()=>{
 const w=mount(Panel,{props:{status:status(),canManage:true}});wrappers.push(w);
 expect(w.get('details').attributes()).toHaveProperty('open');expect(w.get('pre').text()).toContain('synthetic pip error');expect(w.get('a[download]').attributes('href')).toBe('/api/ocr/install-log');
 vi.mocked(request).mockImplementation(async(path)=>path==='ocr/install'?{installer:status('installing').installer}:status('installing'));
 await w.findAll('button').find(b=>b.text().includes('重新安装'))!.trigger('click');await flushPromises();
 expect(request).toHaveBeenCalledWith('ocr/install',{method:'POST'});expect(w.text()).toContain('当前阶段：下载依赖');expect(w.text()).toContain('正在安装…');
});
it('polls running installations and stops polling after unmount',async()=>{
 vi.useFakeTimers();vi.mocked(request).mockResolvedValue(status('installing'));
 const w=mount(Panel,{props:{status:status('installing'),canManage:true}});wrappers.push(w);
 await vi.advanceTimersByTimeAsync(2000);expect(request).toHaveBeenCalledTimes(1);
 w.unmount();wrappers.pop();await vi.advanceTimersByTimeAsync(4000);expect(request).toHaveBeenCalledTimes(1);
});
it('keeps Docker installation out of the native installer flow',()=>{
 const w=mount(Panel,{props:{status:status('failed',false),canManage:true}});wrappers.push(w);
 expect(w.text()).toContain('Docker OCR 随镜像提供');expect(w.findAll('button').some(b=>b.text().includes('重新安装'))).toBe(false);
});
