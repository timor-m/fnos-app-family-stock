/** Embedded Android pickers may launch the camera without returning its file. */
export function isEmbeddedAndroid() {
  const ua = navigator.userAgent;
  return /Android/i.test(ua) && /\bFNApp(?:Type\/\w+|Ver\/[\d.]+)|; wv\)/i.test(ua);
}
export function openEmbeddedCamera(event: Event) {
  if (!isEmbeddedAndroid()) return false;
  event.preventDefault();
  return true;
}
