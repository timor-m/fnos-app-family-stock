import {afterEach,expect,it,vi} from 'vitest';
import {flushPromises,mount} from '@vue/test-utils';
import RuntimeStatusPanel from '../../packages/ui/src/components/RuntimeStatusPanel.vue';
import {request} from '../../packages/ui/src/utils/api';

vi.mock('../../packages/ui/src/utils/api',()=>({request:vi.fn()}));
const wrappers:ReturnType<typeof mount>[]=[];
const settings=()=>({pipMirror:'tsinghua',customPipIndexUrl:'',resolvedPipIndexUrl:'https://pypi.tuna.tsinghua.edu.cn/simple',editable:true,mirrors:[
  {key:'tsinghua',label:'清华大学',indexUrl:'https://pypi.tuna.tsinghua.edu.cn/simple'},
  {key:'custom',label:'自定义',indexUrl:''}
]});
async function setup(canManage=true){
  const w=mount(RuntimeStatusPanel,{props:{ocrStatus:null,aiStatus:null,systemStatus:null,canManage}});
  wrappers.push(w);await flushPromises();return w;
}
afterEach(()=>{for(const w of wrappers)w.unmount();wrappers.length=0;vi.resetAllMocks();});

it('loads saved settings, saves a custom mirror and shows when it takes effect',async()=>{
  vi.mocked(request).mockResolvedValueOnce(settings());
  const w=await setup();
  expect(w.text()).toContain('清华大学');
  w.getComponent({name:'FormSelect'}).vm.$emit('update:modelValue','custom');
  await flushPromises();
  await w.get('input[type=url]').setValue('https://packages.example/simple');
  vi.mocked(request).mockResolvedValueOnce({...settings(),pipMirror:'custom',customPipIndexUrl:'https://packages.example/simple'});
  await w.get('form').trigger('submit');
  await flushPromises();
  expect(JSON.parse(String(vi.mocked(request).mock.calls[1][1]?.body))).toEqual({pipMirror:'custom',customPipIndexUrl:'https://packages.example/simple'});
  expect(w.text()).toContain('下次安装 OCR 环境时生效');
});

it('retains input after a failed save and offers retry after a failed read',async()=>{
  vi.mocked(request).mockRejectedValueOnce(Error('读取失败'));
  const w=await setup();
  expect(w.find('form').exists()).toBe(false);
  vi.mocked(request).mockResolvedValueOnce(settings());
  await w.get('[role=alert] button').trigger('click');await flushPromises();
  w.getComponent({name:'FormSelect'}).vm.$emit('update:modelValue','custom');await flushPromises();
  await w.get('input[type=url]').setValue('https://packages.example/simple');
  vi.mocked(request).mockRejectedValueOnce(Error('保存失败'));
  await w.get('form').trigger('submit');await flushPromises();
  expect(w.get('input').element.value).toBe('https://packages.example/simple');
  expect(w.get('[role=alert]').text()).toContain('保存失败');
});

it('shows the Docker bundled environment and keeps configuration limited to admins',async()=>{
  vi.mocked(request).mockResolvedValueOnce({...settings(),editable:false});
  const docker=await setup();
  expect(docker.text()).toContain('Docker 已内置');
  expect(docker.find('form').exists()).toBe(false);
  vi.mocked(request).mockClear();
  const member=await setup(false);
  expect(member.text()).not.toContain('Python 依赖镜像源');
  expect(request).not.toHaveBeenCalled();
});
