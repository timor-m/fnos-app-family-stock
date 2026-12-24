import {afterEach,expect,it,vi} from 'vitest';
import {readListPage} from '../../packages/ui/src/utils/list-loading';
const page=(n:number)=>({items:[{id:String(n),value:'fresh'}],page:n,pageSize:20,total:60});
afterEach(()=>vi.restoreAllMocks());
function mobile(){vi.spyOn(window,'matchMedia').mockReturnValue({matches:true} as MediaQueryList);}
it.each([true,false])('appends at either viewport (%s), deduplicates moved rows, and refreshes the complete visible range',async mobileViewport=>{
 vi.spyOn(window,'matchMedia').mockReturnValue({matches:mobileViewport} as MediaQueryList);const fetch=vi.fn(async(n:number)=>page(n));
 const next=await readListPage(fetch,2,[{id:'1',value:'old'},{id:'2',value:'old'}],row=>row.id,true);
 expect(fetch.mock.calls).toEqual([[2]]);expect(next.items).toEqual([{id:'1',value:'old'},{id:'2',value:'fresh'}]);
 fetch.mockClear();const refresh=await readListPage(fetch,2,next.items,row=>row.id);
 expect(fetch.mock.calls).toEqual([[2],[1]]);expect(refresh.items).toEqual([page(1).items[0],page(2).items[0]]);
 fetch.mockClear();const reset=await readListPage(fetch,1,refresh.items,row=>row.id);
 expect(reset.items).toEqual(page(1).items);expect(fetch.mock.calls).toEqual([[1]]);
});
it('appends on desktop and rejects a failed append without mutating existing rows',async()=>{
 vi.spyOn(window,'matchMedia').mockReturnValue({matches:false} as MediaQueryList);
 const fetch=vi.fn(async(n:number)=>page(n)),old=[{id:'1',value:'old'}];
 expect((await readListPage(fetch,2,old,row=>row.id,true)).items).toEqual([...old,...page(2).items]);
 mobile();await expect(readListPage(async()=>{throw Error('offline');},2,old,row=>row.id,true)).rejects.toThrow('offline');
 expect(old).toEqual([{id:'1',value:'old'}]);
});
