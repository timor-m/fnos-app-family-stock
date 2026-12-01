import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { defineComponent, nextTick, ref } from 'vue';
import ModalFrame from '../../packages/ui/src/components/form/ModalFrame.vue';
import FormSelect from '../../packages/ui/src/components/form/FormSelect.vue';
import DateField from '../../packages/ui/src/components/form/DateField.vue';
import PageSkeleton from '../../packages/ui/src/components/PageSkeleton.vue';
import { useConfirm } from '../../packages/ui/src/composables/useConfirm';

const wrappers: ReturnType<typeof mount>[] = [];
afterEach(() => { wrappers.splice(0).forEach(w => w.unmount()); document.body.innerHTML = ''; document.body.style.overflow = ''; });
const key = (value: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true }));

describe('shared overlays', () => {
  it('locks scroll, focuses the dialog and restores trigger focus on close', async () => {
    const trigger = document.createElement('button'); document.body.append(trigger); trigger.focus();
    document.body.style.overflow = 'auto';
    const w = mount(ModalFrame, { props: { open: true, title: '编辑' }, attachTo: document.body }); wrappers.push(w);
    await nextTick();
    expect(document.body.style.overflow).toBe('hidden');
    expect(document.activeElement?.getAttribute('role')).toBe('dialog');
    await w.setProps({ open: false });
    expect(document.body.style.overflow).toBe('auto'); expect(document.activeElement).toBe(trigger);
  });
  it('does not dismiss a busy form using Escape or backdrop', async () => {
    const w = mount(ModalFrame, { props: { open: true, title: '保存', busy: true }, attachTo: document.body }); wrappers.push(w);
    await nextTick(); key('Escape'); (document.querySelector('.modal-backdrop') as HTMLElement).click();
    expect(w.emitted('close')).toBeUndefined();
  });
  it('closes only the nested picker and keeps the form locked', async () => {
    const w = mount(ModalFrame, { props: { open: true, title: '表单' }, slots: { default: defineComponent({ components: { FormSelect }, template: '<FormSelect model-value="a" :options="[{value: \'a\', label: \'选项\'}]" />' }) }, attachTo: document.body }); wrappers.push(w);
    await nextTick(); (document.querySelector('.form-select-trigger') as HTMLElement).click(); await nextTick();
    expect(document.querySelector('[role="listbox"]')).not.toBeNull(); key('Escape'); await nextTick();
    expect(document.querySelector('[role="listbox"]')).toBeNull(); expect(w.emitted('close')).toBeUndefined();
    expect(document.body.style.overflow).toBe('hidden'); key('Escape'); expect(w.emitted('close')).toHaveLength(1);
  });
  it('keeps keyboard focus inside and releases scroll on unmount', async () => {
    const w = mount(ModalFrame, { props: { open: true, title: '编辑' }, slots: { default: '<button id="last">保存</button>' }, attachTo: document.body });
    await nextTick(); (document.querySelector('#last') as HTMLElement).focus(); key('Tab');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('关闭');
    w.unmount(); expect(document.body.style.overflow).toBe('');
  });
  it('picks a date across the year boundary and clears the selected value', async () => {
    const w = mount(DateField, { props: { modelValue: '2026-12-31', ariaLabel: '到期日期' }, attachTo: document.body }); wrappers.push(w);
    await w.get('.date-field-trigger').trigger('click'); await flushPromises();
    (document.querySelector('[aria-label="下个月"]') as HTMLElement).click(); await nextTick();
    (document.querySelector('[aria-label="2027-01-01"]') as HTMLElement).click(); await nextTick();
    expect(w.emitted('update:modelValue')?.[0]).toEqual(['2027-01-01']);
    expect(document.querySelector('.date-field-panel')).toBeNull();
    await w.setProps({ modelValue: '2027-01-01' });
    await w.get('.date-field-clear').trigger('click');
    expect(w.emitted('update:modelValue')?.[1]).toEqual(['']);
  });
  it('dismisses the options using its close button without changing the selection', async () => {
    const w = mount(FormSelect, { props: { modelValue: 'a', options: [{ value: 'a', label: '现有位置' }] }, attachTo: document.body }); wrappers.push(w);
    (w.get('.form-select-trigger').element as HTMLElement).focus();
    await w.get('.form-select-trigger').trigger('click'); await flushPromises();
    (document.querySelector('[aria-label="关闭选项选择"]') as HTMLElement).click(); await nextTick();
    expect(document.querySelector('.form-select-panel')).toBeNull();
    expect(w.emitted('update:modelValue')).toBeUndefined();
    expect(document.activeElement).toBe(w.get('.form-select-trigger').element);
  });
});

it('settles replaced and unmounted confirmation promises', async () => {
  let feedback: ReturnType<typeof useConfirm>;
  const w = mount(defineComponent({ setup() { feedback = useConfirm(); return () => null; } }));
  const first = feedback!.askConfirm({ title: '一', message: '一' });
  const second = feedback!.askConfirm({ title: '二', message: '二' });
  expect(await first).toBe(false); w.unmount(); expect(await second).toBe(false);
});

it('renders six content skeleton rows with a single accessible loading status', () => {
  const w = mount(PageSkeleton); wrappers.push(w);
  expect(w.findAll('.skeleton-row')).toHaveLength(6); expect(w.get('[role="status"]').attributes('aria-busy')).toBe('true');
});
