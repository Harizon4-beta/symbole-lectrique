/**
 * Juste après un glisser, Chromium (donc la WebView d'Android) croit à un défilement lancé et
 * supprime le clic de l'appui suivant. On rétablit ce clic : un outil touché aussitôt après un
 * trait doit toujours répondre.
 */
export function restoreTaps() {
  let id = -1, x = 0, y = 0, t0 = 0, el: Element | null = null, clicked = false, fake: { x: number; y: number; t: number } | null = null;
  window.addEventListener('pointerdown', e => { fake = null; if (e.pointerType === 'mouse' || !e.isPrimary) { el = null; return; } const t = e.target as Element; el = t.closest('.vp canvas, input, select, textarea') ? null : t; id = e.pointerId; x = e.clientX; y = e.clientY; t0 = performance.now(); clicked = false; }, true);
  window.addEventListener('pointermove', e => { if (e.pointerId === id && Math.hypot(e.clientX - x, e.clientY - y) > 12) el = null; }, true);
  window.addEventListener('pointercancel', e => { if (e.pointerId === id) el = null; }, true);
  window.addEventListener('click', e => {
    if (!e.isTrusted) return; clicked = true;
    // le vrai clic finit par arriver après celui rétabli : ne pas agir deux fois
    if (fake && performance.now() - fake.t < 400 && Math.hypot(e.clientX - fake.x, e.clientY - fake.y) < 6) { e.preventDefault(); e.stopImmediatePropagation(); } fake = null;
  }, true);
  window.addEventListener('pointerup', e => {
    const t = el; el = null; if (!t || e.pointerId !== id || performance.now() - t0 > 450) return;
    setTimeout(() => { if (clicked || !t.isConnected) return; fake = { x, y, t: performance.now() }; t.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: y })); }, 15);
  }, true);
}
