/** Embedded Android pickers may launch the camera without returning its file. */
export function openEmbeddedCamera(event: Event) {
  const ua = navigator.userAgent;
  if (!/Android/i.test(ua) || !/\bFNApp(?:Type\/\w+|Ver\/[\d.]+)|; wv\)/i.test(ua)) return false;
  event.preventDefault();
  return true;
}
