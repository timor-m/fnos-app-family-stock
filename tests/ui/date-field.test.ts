import { afterEach, describe, expect, it } from 'vitest';
import { DOMWrapper, mount } from '@vue/test-utils';
import DateField from '../../packages/ui/src/components/form/DateField.vue';

const Host = {
  components: { DateField },
  template: '<DateField v-model="date" />',
  data: () => ({ date: '' })
};

const wrappers: ReturnType<typeof mount>[] = [];
afterEach(() => { wrappers.splice(0).forEach(w => w.unmount()); document.body.innerHTML = ''; });

function manualInput() {
  return new DOMWrapper(document.body.querySelector('.date-manual input') as HTMLInputElement);
}
function manualForm() {
  return new DOMWrapper(document.body.querySelector('.date-manual') as HTMLFormElement);
}

async function setup(modelValue = '') {
  const w = mount(Host, { attachTo: document.body, data: () => ({ date: modelValue }) });
  wrappers.push(w);
  await w.get('.date-field-trigger').trigger('click');
  return w;
}

describe('date field manual input', () => {
  it('accepts a typed calendar date and normalizes padding', async () => {
    const w = await setup();
    await manualInput().setValue('2034-5-2');
    await manualForm().trigger('submit');
    expect((w.vm as unknown as { date: string }).date).toBe('2034-05-02');
    expect(document.body.querySelector('.date-field-layer')).toBeNull();
  });

  it('rejects malformed or nonexistent dates without changing the value', async () => {
    const w = await setup('2026-01-01');
    await manualInput().setValue('2034-13-01');
    await manualForm().trigger('submit');
    expect((w.vm as unknown as { date: string }).date).toBe('2026-01-01');
    expect(document.body.textContent).toContain('有效日期');
    await manualInput().setValue('not-a-date');
    await manualForm().trigger('submit');
    expect(document.body.textContent).toContain('有效日期');
    await manualInput().setValue('2026-02-30');
    await manualForm().trigger('submit');
    expect((w.vm as unknown as { date: string }).date).toBe('2026-01-01');
  });

  it.each([
    ['2034/5/2', '2034-05-02'],
    ['2034.5.2', '2034-05-02'],
    ['2034年5月2日', '2034-05-02'],
    ['2034 5 2', '2034-05-02'],
    ['20340502', '2034-05-02'],
    ['２０３４年５月２日', '2034-05-02'],
    ['2034－05－20', '2034-05-20'],
    ['  2034-05-20  ', '2034-05-20']
  ])('normalizes input %s to %s', async (text, expected) => {
    const w = await setup();
    await manualInput().setValue(text);
    await manualForm().trigger('submit');
    expect((w.vm as unknown as { date: string }).date).toBe(expected);
  });

  it('prefills the current value when opening the panel', async () => {
    await setup('2026-01-01');
    expect(manualInput().element.value).toBe('2026-01-01');
  });
});
