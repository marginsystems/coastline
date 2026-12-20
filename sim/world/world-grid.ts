export const WORLD_CELL_METRES = 40;
export const OBSTACLE_GRID = { cellMetres: 10 } as const;

export const blockCellKey = (cx: number, cz: number): number => (cx + 2048) * 4096 + (cz + 2048);
