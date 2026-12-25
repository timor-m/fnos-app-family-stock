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

  let timer = 0;
  let lastGesture = -Infinity;

  function cancelReveal() {
    window.clearTimeout(timer);
  }

  function onGesture() {
    lastGesture = performance.now();
    cancelReveal();
  }

  function update() {
    cancelReveal();
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const field = document.activeElement;
      const editing = field instanceof HTMLElement && field.matches('input, textarea, select, [contenteditable="true"]');
      const open = Boolean(editing && viewport && viewport.scale === 1 && viewport.height < window.innerHeight - 100);
      root.toggleAttribute('data-keyboard-open', open);
      // Some WebViews resize the layout viewport too, so modal fields
      // still need a visibility check even when the height gap is zero.
      if (!editing || performance.now() - lastGesture < 300 || !viewport || viewport.scale !== 1) return;
      if (!open && !field.closest('.modal')) return;
      timer = window.setTimeout(() => {
        if (document.activeElement === field) revealFocusedField();
      }, 120);
    });
  }

  function onFocus() {
    lastGesture = -Infinity;
    update();
  }

  document.addEventListener('focusin', onFocus);
  document.addEventListener('focusout', update);
  document.addEventListener('touchmove', onGesture, { capture: true, passive: true });
  document.addEventListener('wheel', onGesture, { capture: true, passive: true });
  window.addEventListener('resize', update);
  viewport?.addEventListener('resize', update);
  update();

  return () => {
    cancelReveal();
    cancelAnimationFrame(frame);
    root.removeAttribute('data-keyboard-open');
    document.removeEventListener('focusin', onFocus);
    document.removeEventListener('focusout', update);
    document.removeEventListener('touchmove', onGesture, true);
    document.removeEventListener('wheel', onGesture, true);
    window.removeEventListener('resize', update);
    viewport?.removeEventListener('resize', update);
  };
}
