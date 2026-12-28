/**
 * Lightweight delegated pointer tracker that updates `--mx` and `--my` CSS
 * custom properties on the hovered liquid-glass card or button for a 60fps
 * cursor-following specular refraction highlight with zero React re-renders.
 */
const LIQUID_SELECTOR =
  '.gx-card-interactive, .gx-card, .gx-btn-primary, .gx-btn-violet, .gx-btn-secondary';

export function attachLiquidPointerTracking(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  let rafId = 0;
  let lastEvent: PointerEvent | null = null;

  const update = () => {
    rafId = 0;
    const event = lastEvent;
    if (!event) return;
    const target = (event.target as Element | null)?.closest<HTMLElement>(LIQUID_SELECTOR);
    if (!target) return;

    const rect = target.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    target.style.setProperty('--mx', `${x.toFixed(1)}px`);
    target.style.setProperty('--my', `${y.toFixed(1)}px`);
  };

  const onPointerMove = (event: PointerEvent) => {
    lastEvent = event;
    if (rafId === 0) {
      rafId = window.requestAnimationFrame(update);
    }
  };

  document.addEventListener('pointermove', onPointerMove, { passive: true });
  return () => {
    document.removeEventListener('pointermove', onPointerMove);
    if (rafId !== 0) {
      window.cancelAnimationFrame(rafId);
    }
  };
}
