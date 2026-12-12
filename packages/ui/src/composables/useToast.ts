import { readonly, ref } from "vue";

export type ToastType = "success" | "error" | "info";

export type ToastActionOptions = {
  actionLabel?: string;
  onAction?: () => void | Promise<void>;
  durationMs?: number;
};

type ToastState = {
  text: string;
  type: ToastType;
  actionLabel?: string;
  onAction?: () => void | Promise<void>;
};

const toast = ref<ToastState | null>(null);
let toastTimer: number | null = null;

let remaining = 0;
let deadline = 0;
const pauses = new Set<'hover'|'focus'>();

export function useToast() {
  function startTimer() {
    deadline = Date.now() + remaining;
    toastTimer = window.setTimeout(clearToast, remaining);
  }
  function pauseToast(reason:'hover'|'focus') {
    if (!toast.value) return;
    if (toastTimer !== null) {
      remaining = Math.max(0, deadline - Date.now());
      window.clearTimeout(toastTimer);
      toastTimer = null;
    }
    pauses.add(reason);
  }
  function resumeToast(reason:'hover'|'focus') {
    if (pauses.delete(reason) && !pauses.size && toast.value) startTimer();
  }

  function clearToast() {
    pauses.clear();
    if (toastTimer !== null) {
      window.clearTimeout(toastTimer);
      toastTimer = null;
    }
    toast.value = null;
  }

  function showToast(message: string, type: ToastType = "success", options?: ToastActionOptions) {
    toast.value = {
      text: message,
      type,
      actionLabel: options?.actionLabel,
      onAction: options?.onAction
    };
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastTimer = null;
    remaining = options?.durationMs ?? (options?.actionLabel ? 10000 : type === 'error' ? 6000 : 2800);
    if (!pauses.size) startTimer();
  }

  async function triggerToastAction() {
    const action = toast.value?.onAction;
    clearToast();
    if (action) {
      await action();
    }
  }

  return {
    toast: readonly(toast),
    showToast,
    pauseToast,
    resumeToast,
    clearToast,
    triggerToastAction
  };
}
