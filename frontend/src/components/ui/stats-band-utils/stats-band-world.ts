/**
 * The dotted world behind the band's "map" visual: a grid of `columns` x `rows` cells over the given bounds, and one
 * flag per cell saying whether it is land. No land mask ships yet, so a map visual draws only its lit points; none of
 * the stats on the site use one.
 */
export const WORLD = { columns: 72, rows: 30, west: -180, east: 180, north: 75, south: -60 } as const;

export const worldLand: boolean[] = Array.from({ length: WORLD.columns * WORLD.rows }, () => false);
