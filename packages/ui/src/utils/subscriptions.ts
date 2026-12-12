import type {Subscription} from '../types/api';
export const cycleLabels: Record<string, string> = {
  weekly: '每周',
  monthly: '每月',
  quarterly: '每季度',
  yearly: '每年'
};

export function subscriptionDays(date: string, today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' })) {
  const value = (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000;
  return Number.isFinite(value) ? Math.round(value) : null;
}

export function subscriptionConfirmation(item: Subscription, kind: 'renew' | 'delete') {
  if (kind === 'delete') return {
    title:'删除本地记录？',
    message:`将删除“${item.name}”及其 Logo，无法撤销。删除记录不会取消平台自动续费。`,
    confirmText:'删除记录', danger:true
  };
  const amount = `${item.currency} ${(item.amountCents / 100).toFixed(2)}`;
  const schedule = item.renewalDate ? `下次付费日期将从 ${item.nextPaymentDate} 更新为 ${item.renewalDate}。`
    : `当前付费日期为 ${item.nextPaymentDate}，确认后按付费周期推进一期。`;
  return {title:'确认已续费？', message:`“${item.name}”本期费用 ${amount}。${schedule}`,confirmText:'确认已续费',danger:false};
}
