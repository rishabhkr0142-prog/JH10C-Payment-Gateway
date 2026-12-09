export function applyRatingKeyDown(
  currentValue: number,
  key: string,
  maxStars = 5,
): { nextValue: number | null; focusValue: number | null; handled: boolean } {
  const safeCurrent = currentValue >= 1 && currentValue <= maxStars ? currentValue : 1;

  if (key === "ArrowRight" || key === "ArrowUp") {
    const next = currentValue < 1 ? 1 : Math.min(maxStars, safeCurrent + 1);
    return { nextValue: next, focusValue: next, handled: true };
  }

  if (key === "ArrowLeft" || key === "ArrowDown") {
    const next = currentValue < 1 ? 1 : Math.max(1, safeCurrent - 1);
    return { nextValue: next, focusValue: next, handled: true };
  }

  if (key === "Home") {
    return { nextValue: 1, focusValue: 1, handled: true };
  }

  if (key === "End") {
    return { nextValue: maxStars, focusValue: maxStars, handled: true };
  }

  return { nextValue: null, focusValue: null, handled: false };
}

export function getRatingMotionClasses(active: boolean, reducedMotion: boolean): {
  waveClass: string;
} {
  return {
    waveClass: active && !reducedMotion ? "lg-rating-wave-path" : "",
  };
}
