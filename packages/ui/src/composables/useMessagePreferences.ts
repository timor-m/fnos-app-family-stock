import {computed, ref, watch, type Ref} from 'vue';
import type {Dashboard} from '../types/api';

export type ReminderType = 'expiry' | 'lowStock' | 'medicine' | 'subscriptions' | 'warranty' | 'maintenance';
type Preferences = {muted: ReminderType[]; ignored: Record<string, string>};
const reminderTypes: ReminderType[] = ['expiry', 'lowStock', 'medicine', 'subscriptions', 'warranty', 'maintenance'];

export function useMessagePreferences(scope: () => string, dashboard: Ref<Dashboard | null>) {
  const preferences = ref<Preferences>({muted: [], ignored: {}});
  watch(scope, key => {
    preferences.value = {muted: [], ignored: {}};
    if (!key) return;
    try {
      const saved = JSON.parse(localStorage.getItem('family-stock.messages.' + key) || '{}');
      if (Array.isArray(saved.muted)) {
        preferences.value.muted = saved.muted.filter((value: ReminderType) => reminderTypes.includes(value));
      }
      if (saved.ignored && typeof saved.ignored === 'object' && !Array.isArray(saved.ignored)) {
        preferences.value.ignored = saved.ignored;
      }
    } catch { /* Keep defaults when local storage is unavailable. */ }
  }, {immediate: true});

  function persist() {
    if (!scope()) return;
    try {
      localStorage.setItem('family-stock.messages.' + scope(), JSON.stringify(preferences.value));
    } catch { /* Keep session preferences when local storage is unavailable. */ }
  }
  function enabled(type: ReminderType) {
    return !preferences.value.muted.includes(type);
  }
  function toggle(type: ReminderType) {
    preferences.value.muted = enabled(type)
      ? [...preferences.value.muted, type]
      : preferences.value.muted.filter(value => value !== type);
    persist();
  }
  // Compare the underlying reminder state, excluding the daily countdown.
  function signature(type: ReminderType, id = '') {
    const data = dashboard.value;
    if(type==='maintenance'){const item=data?.maintenanceReminders?.find(item=>item.id===id);return JSON.stringify([item?.nextDue,item?.lastCompletedAt]);}
    if(type==='warranty'){const item=data?.warrantyReminders?.find(item=>item.batchId===id);return JSON.stringify([item?.warrantyStart,item?.warrantyUntil]);}
    if (type === 'medicine') {
      const item = data?.medicineReview?.find(item => item.batchId === id);
      return JSON.stringify([item?.quantity, item?.unit, item?.managementExpirationDate, item?.expirationDate, item?.medicine]);
    }
    if (type === 'subscriptions') {
      const item = data?.subscriptionReminders?.find(item => item.id === id);
      return JSON.stringify([item?.nextPaymentDate, item?.amountCents, item?.currency, Math.sign(item?.daysRemaining ?? 0)]);
    }
    if (type === 'expiry') {
      return JSON.stringify([
        data?.summary.expiredCount, data?.summary.expiringCount,
        (data?.expiring || []).map(item => [
          item.batchId, item.managementExpirationDate, item.expirationDate, Math.sign(item.daysRemaining ?? 0)
        ]).sort()
      ]);
    }
    return JSON.stringify([
      data?.summary.lowStockCount,
      [...(data?.lowStock || []).map(item => [item.productId, item.quantity, item.threshold]),
       ...(data?.lowStockGroups || []).map(g=>[g.groupId,g.quantity,g.threshold,g.unit])].sort()
    ]);
  }
  function ignore(type: ReminderType, id = '') {
    preferences.value.ignored = {...preferences.value.ignored, [type + ':' + id]: signature(type, id)};
    persist();
  }
  function visible(type: ReminderType, id = '') {
    return enabled(type) && preferences.value.ignored[type + ':' + id] !== signature(type, id);
  }
  function restore() {
    preferences.value.ignored = {};
    persist();
  }
  const filteredDashboard = computed(() => {
    const data = dashboard.value;
    if (!data) return null;
    return {
      ...data,
      summary: {
        ...data.summary,
        expiringCount: visible('expiry') ? data.summary.expiringCount : 0,
        expiredCount: visible('expiry') ? data.summary.expiredCount : 0,
        lowStockCount: visible('lowStock') ? data.summary.lowStockCount : 0
      },
      maintenanceReminders:(data.maintenanceReminders||[]).filter(item=>visible('maintenance',item.id)),
      warrantyReminders:(data.warrantyReminders||[]).filter(item=>visible('warranty',item.batchId)),
      medicineReview: (data.medicineReview || []).filter(item => visible('medicine', item.batchId)),
      subscriptionReminders: (data.subscriptionReminders || []).filter(item => visible('subscriptions', item.id))
    };
  });
  return {preferences, enabled, toggle, ignore, restore, filteredDashboard};
}
