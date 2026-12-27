export const mostPanes = 4;

export type Cell = { column: 'whole' | 'left' | 'right'; row: 'whole' | 'top' | 'bottom' };
export type Shares = { share: number; level: number };
type Area = { x: number; y: number; width: number; height: number };

const layouts: Cell[][] = [
  [{ column: 'whole', row: 'whole' }],
  [{ column: 'left', row: 'whole' }, { column: 'right', row: 'whole' }],
  [{ column: 'left', row: 'whole' }, { column: 'right', row: 'top' }, { column: 'right', row: 'bottom' }],
  [{ column: 'left', row: 'top' }, { column: 'right', row: 'top' }, { column: 'right', row: 'bottom' }, { column: 'left', row: 'bottom' }],
];

export const cellsOf = (count: number): Cell[] => layouts[count - 1] ?? [];

export const placeOf = (count: number, column: Cell['column'], row: Cell['row']): number =>
  cellsOf(count).findIndex((cell) => [column, 'whole'].includes(cell.column) && [row, 'whole'].includes(cell.row));

export function framesOf(count: number, { share, level }: Shares, { x, y, width, height }: Area, gap: number): Area[] {
  const lead = Math.round(((width - gap) * share) / 100);
  const rise = Math.round(((height - gap) * level) / 100);
  const along = { whole: { x, width }, left: { x, width: lead }, right: { x: x + lead + gap, width: width - lead - gap } };
  const down = { whole: { y, height }, top: { y, height: rise }, bottom: { y: y + rise + gap, height: height - rise - gap } };
  return cellsOf(count).map(({ column, row }) => ({ ...along[column], ...down[row] }));
}
