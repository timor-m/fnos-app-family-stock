import {afterEach,expect,it,vi} from 'vitest';
vi.mock('../../packages/ui/src/utils/api',()=>({request:vi.fn()}));
import {request} from '../../packages/ui/src/utils/api';
import {useAppContext} from '../../packages/ui/src/composables/useAppContext';
import type {IntakeDraft,InventoryHistoryItem} from '../../packages/ui/src/types/api';

afterEach(()=>{window.dispatchEvent(new Event('family-stock-session-changing'));vi.mocked(request).mockReset();});

it('uses remote history filtering and keeps the server-clamped page and complete total',async()=>{
  const app=useAppContext();app.selectedFamilyId.value='family';app.selectedLocationId.value='location';
  const items=[{transactionId:'last-row',name:'搜索结果'} as InventoryHistoryItem];
  vi.mocked(request).mockResolvedValueOnce({items,total:21,page:2,pageSize:20}).mockResolvedValueOnce({items:[],total:21,page:1,pageSize:20});
  await app.loadInventoryHistory({page:99,q:'品牌%'});
  const query=new URL(vi.mocked(request).mock.calls[0][0],'http://localhost').searchParams;
  expect(query.get('page')).toBe('99');expect(query.get('q')).toBe('品牌%');expect(query.get('locationId')).toBe('location');
  expect(app.historyPage.value).toBe(2);expect(app.historyTotal.value).toBe(21);expect(app.inventoryHistory.value).toEqual(items);
});

it('drops late history and intake pages after an account change, including their global counts',async()=>{
  const app=useAppContext();app.selectedFamilyId.value='old-family';
  let resolveHistory!:(value:unknown)=>void,resolveIntakes!:(value:unknown)=>void;
  vi.mocked(request).mockImplementationOnce(()=>new Promise(resolve=>resolveHistory=resolve));
  const oldHistory=app.loadInventoryHistory({page:2});
  vi.mocked(request).mockImplementationOnce(()=>new Promise(resolve=>resolveIntakes=resolve));
  const oldIntakes=app.loadIntakes({page:2,status:'completed'});
  window.dispatchEvent(new Event('family-stock-session-changing'));
  app.selectedFamilyId.value='new-family';
  vi.mocked(request).mockResolvedValueOnce({items:[{transactionId:'new-history'}],page:1,pageSize:20,total:1});
  await app.loadInventoryHistory();
  const item={id:'new-task',status:'draft'} as IntakeDraft;
  vi.mocked(request).mockResolvedValueOnce({items:[item],page:1,pageSize:20,total:1,meta:{pendingCount:1,actionCount:1,processingCount:0}});
  await app.loadIntakes();
  resolveHistory({items:[{transactionId:'old-history'}],page:2,pageSize:20,total:80});
  resolveIntakes({items:[{id:'old-task'}],page:2,pageSize:20,total:90,meta:{pendingCount:90,actionCount:50,processingCount:40}});
  await Promise.all([oldHistory,oldIntakes]);
  expect(app.inventoryHistory.value.map(row=>row.transactionId)).toEqual(['new-history']);
  expect(app.intakeDrafts.value.map(row=>row.id)).toEqual(['new-task']);
  expect(app.historyTotal.value).toBe(1);expect(app.intakeTotal.value).toBe(1);expect(app.intakeCounts.value?.pendingCount).toBe(1);
  expect(app.historyPending.value).toBe(false);expect(app.intakePending.value).toBe(false);
});

it('does not replace a requested intake page with a background poll of the previous page',async()=>{
  const app=useAppContext();app.selectedFamilyId.value='family';
  let resolveIntakes!:(value:unknown)=>void;
  vi.mocked(request).mockImplementation(path=>path.startsWith('intakes?')?new Promise(resolve=>resolveIntakes=resolve):Promise.resolve({}));
  const requested=app.loadIntakes({page:2,append:true});
  await app.refreshProcessingState();
  expect(vi.mocked(request).mock.calls.filter(([path])=>path.startsWith('intakes?'))).toHaveLength(1);
  resolveIntakes({items:[{id:'page-2-task'}],page:2,pageSize:20,total:35,meta:{pendingCount:35,actionCount:35,processingCount:0}});
  await requested;
  expect(app.intakePage.value).toBe(2);expect(app.intakeDrafts.value[0].id).toBe('page-2-task');
});

it('keeps a task loading error visible until retry and clears it when the family changes',async()=>{
  const app=useAppContext();app.selectedFamilyId.value='family';
  vi.mocked(request).mockRejectedValueOnce(new Error('网络暂时不可用'));
  await expect(app.loadIntakes()).rejects.toThrow('网络暂时不可用');
  expect(app.intakeError.value).toBe('网络暂时不可用');expect(app.intakePending.value).toBe(false);
  app.selectedFamilyId.value='new-family';
  expect(app.intakeError.value).toBe('');
  vi.mocked(request).mockResolvedValueOnce({items:[],page:1,pageSize:20,total:0,meta:{pendingCount:0,actionCount:0,processingCount:0}});
  await app.loadIntakes();expect(app.intakeError.value).toBe('');
});
