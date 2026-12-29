import { useEffect, useRef, useState } from 'react';

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function now(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

/**
 * Eases from the current value to `target` whenever the target changes.
 * The first render starts at 0 so progress meters animate in, and the
 * animation is skipped when the user prefers reduced motion.
 */
export function useAnimatedNumber(target: number, duration = 600): number {
  const safeTarget = Number.isFinite(target) ? target : 0;
  const [value, setValue] = useState(0);
  const displayedRef = useRef(0);

  useEffect(() => {
    const from = displayedRef.current;
    if (prefersReducedMotion() || from === safeTarget) {
      displayedRef.current = safeTarget;
      setValue(safeTarget);
      return;
    }

    const start = now();
    let frame: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = () => {
      const progress = Math.min(1, (now() - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      displayedRef.current = from + (safeTarget - from) * eased;
      setValue(displayedRef.current);
      if (progress < 1) {
        if (typeof requestAnimationFrame === 'function') {
          frame = requestAnimationFrame(tick);
        } else {
          timer = setTimeout(tick, 16);
        }
      } else {
        displayedRef.current = safeTarget;
        setValue(safeTarget);
      }
    };

    if (typeof requestAnimationFrame === 'function') {
      frame = requestAnimationFrame(tick);
    } else {
      timer = setTimeout(tick, 16);
    }

    return () => {
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
      }
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    };
  }, [safeTarget, duration]);

  return value;
}
