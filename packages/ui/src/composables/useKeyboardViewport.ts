export function revealFocusedField() {
  const field = document.activeElement;
  const viewport = window.visualViewport;
  if (!(field instanceof HTMLElement) || !viewport || !field.matches('input, textarea, select, [contenteditable="true"]')) return;
  const margin = 12;

  for (let region = field.parentElement; region && region !== document.body; region = region.parentElement) {
    const overflow = getComputedStyle(region).overflowY;
    if (!['auto', 'scroll'].includes(overflow) || region.scrollHeight <= region.clientHeight) continue;
    const bounds = region.getBoundingClientRect();
    const top = Math.max(bounds.top, viewport.offsetTop) + margin;
    const bottom = Math.min(bounds.bottom, viewport.offsetTop + viewport.height) - margin;
    const box = field.getBoundingClientRect();
    if (box.bottom > bottom) region.scrollTop += box.bottom - bottom;
    else if (box.top < top) region.scrollTop -= top - box.top;
  }

  if (document.documentElement.scrollHeight <= window.innerHeight) return;
  const box = field.getBoundingClientRect();
  const top = viewport.offsetTop + margin;
  const bottom = viewport.offsetTop + viewport.height - margin;
  if (box.bottom > bottom) window.scrollBy(0, box.bottom - bottom);
  else if (box.top < top) window.scrollBy(0, box.top - top);
}

export function initializeKeyboardViewport() {
  const root = document.documentElement;
  const viewport = window.visualViewport;
  let frame = 0;

  function update(reveal = false) {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const field = document.activeElement;
      const editing = field instanceof HTMLElement && field.matches('input, textarea, select, [contenteditable="true"]');
      const open = Boolean(editing && viewport && viewport.scale === 1 && viewport.height < window.innerHeight - 100);
      root.toggleAttribute('data-keyboard-open', open);
      if (open && reveal) requestAnimationFrame(revealFocusedField);
    });
  }

  const updateState = () => update();
  const revealField = () => update(true);
  document.addEventListener('focusin', revealField);
  document.addEventListener('focusout', updateState);
  window.addEventListener('resize', revealField);
  viewport?.addEventListener('resize', revealField);
  viewport?.addEventListener('scroll', updateState);
  update();

  return () => {
    cancelAnimationFrame(frame);
    root.removeAttribute('data-keyboard-open');
    document.removeEventListener('focusin', revealField);
    document.removeEventListener('focusout', updateState);
    window.removeEventListener('resize', revealField);
    viewport?.removeEventListener('resize', revealField);
    viewport?.removeEventListener('scroll', updateState);
  };
}
