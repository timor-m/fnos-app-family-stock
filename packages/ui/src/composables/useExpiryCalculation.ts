import { computed, reactive, ref, watch } from "vue";
import { calculateExpirationDate } from "../../../shared/expiry";

type ExpiryForm = {
  productionDate: string;
  shelfLifeValue: string;
  shelfLifeUnit: string;
  expirationDate: string;
};
type Source = "auto" | "manual" | "package" | "saved";

export function useExpiryCalculation(getForm: () => ExpiryForm, enabled: () => boolean) {
  const source = ref<Source>("auto");
  const estimate = computed(() => {
    const form = getForm();
    return enabled() ? calculateExpirationDate(form.productionDate, {
      value: Number(form.shelfLifeValue), unit: form.shelfLifeUnit
    }) : "";
  });

  // A new batch starts fresh. Opening an existing batch must not change its dates.
  watch(getForm, form => {
    source.value = form.expirationDate ? "saved" : "auto";
  }, { immediate: true, flush: "sync" });
  watch(enabled, active => {
    if (!active) source.value = "auto";
  });
  watch([getForm, estimate], ([form, date], [previous]) => {
    if (form === previous && source.value === "auto" && enabled()) form.expirationDate = date;
  });

  function specify(date: string) {
    source.value = "manual";
    getForm().expirationDate = date;
  }
  function restore() {
    source.value = "auto";
    getForm().expirationDate = estimate.value;
  }
  return reactive({ source, estimate, specify, restore });
}
