import * as THREE from 'three';

export interface Theme {
  baseHue: number;
  ramp: THREE.Color[]; // 8 stops: index 0 = outer/darkest, index 7 = inner/white-hot
  complementaryHue: number;
}

/**
 * Generates a random theme for the black hole visualization.
 * The 8-stop ramp goes from deep dark (outer ring) to white-hot (inner ring),
 * with a subtle secondary hue shift applied toward the inner stops.
 */
export function generateTheme(seed?: number): Theme {
  // Simple seeded random using a linear congruential generator
  let state = seed !== undefined ? seed : Math.floor(Math.random() * 0xffffffff);
  const rand = (): number => {
    state = (state * 1664525 + 1013904223) & 0xffffffff;
    return (state >>> 0) / 0xffffffff;
  };

  rand(); // warm-up to avoid near-identical hues for small integer seeds
  const baseHue = rand() * 360;
  // Complementary hue: roughly opposite, with a slight random offset
  const complementaryHue = (baseHue + 150 + rand() * 60) % 360;

  const ramp: THREE.Color[] = [];

  for (let i = 0; i < 8; i++) {
    const t = i / 7; // 0 = outermost/darkest, 1 = innermost/white-hot

    // Saturation: high in the mid-range, drops off at extremes
    const saturation = t < 0.8 ? 0.55 + t * 0.3 : 0.85 - (t - 0.8) * 2.5;

    // Lightness: ramps from very dark to nearly white
    const lightness = 0.04 + t * 0.88;

    // Subtle hue shift toward a secondary accent hue for the inner (hotter) stops
    const hueShiftAmount = t * t * 0.35; // quadratic: only noticeable near center
    const secondaryHue = (baseHue + 30) % 360; // warm accent
    const hue = baseHue + hueShiftAmount * ((secondaryHue - baseHue + 540) % 360 - 180);

    ramp.push(new THREE.Color().setHSL(hue / 360, saturation, lightness));
  }

  return { baseHue, ramp, complementaryHue };
}

/**
 * Returns a dark, desaturated planet color in the complementary hue range.
 */
export function randomPlanetColor(theme: Theme): THREE.Color {
  const hueVariance = (Math.random() - 0.5) * 40;
  const hue = (theme.complementaryHue + hueVariance + 360) % 360;
  const saturation = 0.08 + Math.random() * 0.18;
  const lightness = 0.10 + Math.random() * 0.10;
  return new THREE.Color().setHSL(hue / 360, saturation, lightness);
}

/**
 * Returns a bright color biased toward the base theme hue.
 */
export function randomStarColor(theme: Theme): THREE.Color {
  const hueVariance = (Math.random() - 0.5) * 50;
  const hue = (theme.baseHue + hueVariance + 360) % 360;
  const saturation = 0.25 + Math.random() * 0.35;
  const lightness = 0.75 + Math.random() * 0.20;
  return new THREE.Color().setHSL(hue / 360, saturation, lightness);
}
