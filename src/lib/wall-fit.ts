/** Prostokąt bryły na płaszczyźnie ściany: x od lewej krawędzi, z od podłogi (mm). */
export interface WallRect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

const TOUCH = 0.5;

/** Czy dwie bryły zajmują to samo miejsce (stykanie się to nie kolizja). */
export const collides = (a: WallRect, b: WallRect) =>
  a.x0 < b.x1 - TOUCH && b.x0 < a.x1 - TOUCH && a.z0 < b.z1 - TOUCH && b.z0 < a.z1 - TOUCH;

/** Pierwsze miejsce od `from` w prawo, w którym bryła na nic nie nachodzi. */
export function freeX(
  from: number,
  widthMm: number,
  z0: number,
  z1: number,
  taken: WallRect[],
): number {
  let x = from;
  for (;;) {
    const hit = taken.find((other) => collides({ x0: x, x1: x + widthMm, z0, z1 }, other));
    if (!hit) return x;
    x = hit.x1;
  }
}
