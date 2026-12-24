import {expect,it} from 'vitest';
import {mount} from '@vue/test-utils';
import {defineComponent,ref,nextTick} from 'vue';
import {useMessagePreferences} from '../../packages/ui/src/composables/useMessagePreferences';
import MessagesPage from '../../packages/ui/src/components/MessagesPage.vue';
import type {Dashboard,IntakeDraft} from '../../packages/ui/src/types/api';

it('persists display choices by account and family and resurfaces changed reminders',async()=>{
 localStorage.clear();
 const scope=ref('account-a/family-a');
 const data=ref({summary:{expiringCount:1,expiredCount:0,lowStockCount:0},expiring:[{batchId:'batch',expirationDate:'2026-12-10',daysRemaining:5}],medicineReview:[{batchId:'medicine',quantity:1,unit:'盒',medicine:{configured:false}}],subscriptionReminders:[]} as Dashboard);
 let prefs!:ReturnType<typeof useMessagePreferences>;
 const wrapper=mount(defineComponent({setup(){prefs=useMessagePreferences(()=>scope.value,data);return()=>null;}}));
 prefs.ignore('medicine','medicine');
 expect(prefs.filteredDashboard.value!.medicineReview).toHaveLength(0);
 prefs.toggle('expiry');
 expect(prefs.filteredDashboard.value!.summary.expiringCount).toBe(0);
 scope.value='account-b/family-a';await nextTick();
 expect(prefs.filteredDashboard.value!.medicineReview).toHaveLength(1);
 expect(prefs.filteredDashboard.value!.summary.expiringCount).toBe(1);
 scope.value='account-a/family-a';await nextTick();
 expect(prefs.filteredDashboard.value!.medicineReview).toHaveLength(0);
 data.value.medicineReview![0].quantity=2;
 expect(prefs.filteredDashboard.value!.medicineReview).toHaveLength(1);
 prefs.ignore('medicine','medicine');prefs.restore();
 expect(prefs.filteredDashboard.value!.medicineReview).toHaveLength(1);
 wrapper.unmount();localStorage.clear();
});

it('keeps open, ignore and draft deletion as separate accessible actions',async()=>{
 const draft={id:'blank',status:'draft',imageCount:0,completedJobCount:0,userValues:{},updatedAt:'2026-12-05T00:00:00Z'} as IntakeDraft;
 const wrapper=mount(MessagesPage,{props:{intakeDrafts:[draft],dashboard:{summary:{expiringCount:1,expiredCount:0,lowStockCount:0},medicineReview:[]} as Dashboard}});
 await wrapper.findAll('button').find(button=>button.text()==='删除草稿')!.trigger('click');
 expect(wrapper.emitted('delete-intake')?.[0]).toEqual([draft]);
 expect(wrapper.emitted('open-intake')).toBeUndefined();
 await wrapper.findAll('button').find(button=>button.text()==='忽略此次提醒')!.trigger('click');
 expect(wrapper.emitted('ignore-reminder')?.[0]).toEqual(['expiry']);
 expect(wrapper.find('button button').exists()).toBe(false);
 wrapper.unmount();
});
