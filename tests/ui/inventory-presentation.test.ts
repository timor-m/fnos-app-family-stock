import {expect,it} from 'vitest';
import {mount} from '@vue/test-utils';
import OverviewPage from '../../packages/ui/src/components/OverviewPage.vue';
import MessagesModal from '../../packages/ui/src/components/MessagesModal.vue';
import {inventoryExpiry,pendingActionCount} from '../../packages/ui/src/utils/inventory-presentation';
import type {Dashboard,IntakeDraft,InventoryItem} from '../../packages/ui/src/types/api';
const item={batchId:'medicine',name:'测试药品',categoryKey:'medicine',expirationDate:'2099-01-01',managementExpirationDate:'2026-12-05',daysRemaining:6,medicine:{configured:true},quantity:2,unit:'盒'} as InventoryItem;
const dashboard={summary:{productCount:2,activeBatchCount:3,totalQuantity:105,expiringCount:1,expiredCount:0,lowStockCount:0,pendingCount:1},expiring:[item],medicineReview:[item],lowStock:[],recent:[],inventory:[]} as unknown as Dashboard;
it('expiry labels and dates use the same source, without mixing inventory units',async()=>{
 expect(inventoryExpiry(item)).toEqual({date:'2026-12-05',label:'开封后期限'});
 const wrapper=mount(OverviewPage,{props:{dashboard,recentItems:[],filtered:false}});
 expect(wrapper.text()).toContain('3 个在库批次');expect(wrapper.text()).not.toContain('105');
 expect(wrapper.text()).toContain('开封后期限');expect(wrapper.text()).not.toContain('2099');
 await wrapper.get('[aria-label="查看待处理"]').trigger('click');expect(wrapper.emitted('show-pending')).toBeTruthy();wrapper.unmount();
});
it('pending distinguishes personal action from background work and de-duplicates medicine attention',()=>{
 const drafts=[{id:'review',status:'needs_review',userValues:{name:'需确认'},updatedAt:'2026-11-29 01:00:00'}, {id:'running',status:'queued',userValues:{name:'处理中'},updatedAt:'2026-11-29 01:00:00'}] as IntakeDraft[];
 expect(pendingActionCount(dashboard,drafts)).toBe(2);
 const wrapper=mount(MessagesModal,{props:{open:true,intakeDrafts:drafts,dashboard},global:{stubs:{Teleport:true}}});
 expect(wrapper.findAll('.message-section h3').map(heading=>heading.text())).toContain('录入任务 1');expect(wrapper.text()).toContain('后台处理中');expect(wrapper.text()).toContain('开封后期限');wrapper.unmount();
});
