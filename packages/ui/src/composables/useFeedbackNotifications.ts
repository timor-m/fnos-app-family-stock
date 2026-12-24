import { computed, ref } from 'vue';
import { feedbackHasUnseenUpdate, requestFeedback, type FeedbackTicket } from '../utils/feedback-service';

let seenKey = 'family-stock.feedback-seen';
function readSeen(): Record<string, number> {
  try {
    const value = JSON.parse(localStorage.getItem(seenKey) || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}
const seen = ref(readSeen());
const tickets = ref<FeedbackTicket[]>([]);
window.addEventListener('family-stock-session-changing',()=>{tickets.value=[];seen.value={};});
window.addEventListener('family-stock-session-changed',event=>{
  const scope=(event as CustomEvent).detail?.feedbackScope;
  seenKey='family-stock.feedback-seen'+(typeof scope==='string'&&/^[a-f0-9]{64}$/.test(scope)?'.'+scope:'');
  tickets.value=[];seen.value=readSeen();
});
function hasUnreadFeedback(ticket: FeedbackTicket) {
  const version = seen.value[ticket.number];
  return feedbackHasUnseenUpdate(ticket.version, Number.isSafeInteger(version) ? version : undefined);
}
const unreadFeedback = computed(() => tickets.value.filter(hasUnreadFeedback));

function updateFeedbackTickets(items: FeedbackTicket[]) {
  const merged = new Map(tickets.value.map(ticket => [ticket.number, ticket]));
  for (const item of items) {
    if (!merged.has(item.number) || merged.get(item.number)!.version <= item.version) merged.set(item.number, item);
  }
  tickets.value = [...merged.values()];
}

function rememberFeedback(ticket: FeedbackTicket) {
  if (!ticket.number || !Number.isSafeInteger(ticket.version)) return;
  seen.value = { ...seen.value, [ticket.number]: Math.max(ticket.version, Number.isSafeInteger(seen.value[ticket.number]) ? seen.value[ticket.number] : 0) };
  try { localStorage.setItem(seenKey, JSON.stringify(seen.value)); } catch { /* Keep read state for this session when storage is unavailable. */ }
}

async function loadFeedbackNotifications() {
  // Read all pages so older feedback with a new reply is not missed.
  const items: FeedbackTicket[] = [];
  for (let page = 1; ; page++) {
    const result = await requestFeedback<{items: FeedbackTicket[]; total: number}>(`tickets?page=${page}&pageSize=50`);
    items.push(...result.items);
    if (!result.items.length || items.length >= result.total) break;
  }
  updateFeedbackTickets(items);
}

export function useFeedbackNotifications() {
  return { unreadFeedback, hasUnreadFeedback, updateFeedbackTickets, rememberFeedback, loadFeedbackNotifications };
}
