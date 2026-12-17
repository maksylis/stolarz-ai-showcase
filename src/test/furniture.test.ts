import { beforeEach, describe, expect, it } from 'vitest';
import { cabinetBounds } from '@/lib/cabinet-geometry';
import { getCabinetUnits, getInteriorLayout, toCabinetUnit } from '@/lib/furniture';
import { createMeasurementProject, formatMeasurement, loadProjects, normalizeDimensions, parseDictatedMeasurements, saveProjects, withUpdatedMeasurements } from '@/lib/measurements';

describe('furniture workshop dimensions', () => {
  beforeEach(() => window.localStorage.clear());

  it('persists furniture mode and all three axes without copying sample data', () => {
    const project = createMeasurementProject('Meble testowe', 'Warsztat', 'furniture-test', 'furniture');
    expect(project.measurements).toEqual([]);
    project.measurements = parseDictatedMeasurements('szafka cargo 820 × 200 × 560', []);
    expect(saveProjects([project])).toBe(true);
    const loaded = loadProjects().find(p => p.id === project.id);
    expect(loaded?.measurementMode).toBe('furniture');
    expect(loaded?.measurements[0]?.dimensions).toEqual({ heightMm: 820, widthMm: 200, depthMm: 560 });
  });

  it('loads older projects without mode or dimensions as room measurements', () => {
    window.localStorage.setItem('stolarz_pomiary_projects_v1', JSON.stringify([{ id: 'legacy', title: 'Kuchnia', measurements: [{ id: 'wall', label: 'Ściana', valueMm: 2645 }] }]));
    const project = loadProjects()[0];
    expect(project?.measurementMode).toBe('room');
    expect(project?.measurements[0]).toEqual({ id: 'wall', label: 'Ściana', valueMm: 2645 });
  });

  it('parses the requested width-first spoken cabinet dimensions', () => {
    const items = parseDictatedMeasurements('szafka dolna 800 szerokości, wysokość 820, głębokość 560', []);
    expect(items).toHaveLength(1);
    expect(items[0]?.dimensions).toEqual({ heightMm: 820, widthMm: 800, depthMm: 560 });
    expect(items[0]?.label).toBe('Szafka dolna');
  });

  it('formats all three requested sample cabinet units in height-width-depth order', () => {
    const items = parseDictatedMeasurements('Szafka dolna zlewowa 820 × 800 × 560; Szafka cargo 820 × 200 × 560; Szafka wisząca 720 × 800 × 320', []);
    expect(items.map(formatMeasurement)).toEqual(['820 × 800 × 560', '820 × 200 × 560', '720 × 800 × 320']);
    const project = createMeasurementProject('Kuchnia', 'Test', 'test', 'furniture');
    project.measurements = items;
    expect(getCabinetUnits(project).map(u => [u.kind, u.xMm, u.yMm])).toEqual([['base', 0, 0], ['base', 800, 0], ['upper', 0, 1400]]);
  });

  it('updates the shared geometry immediately when the three axes change independently', () => {
    const project = createMeasurementProject('Kuchnia', 'Test', 'test', 'furniture');
    const item = parseDictatedMeasurements('Szafka dolna 820 × 800 × 560', [])[0];
    if (!item) throw new Error('Missing cabinet');
    const updated = withUpdatedMeasurements(project, [{ ...item, valueMm: 900, dimensions: { heightMm: 900, widthMm: 1000, depthMm: 600 } }]);
    expect(getCabinetUnits(updated)[0]?.dimensions).toEqual({ heightMm: 900, widthMm: 1000, depthMm: 600 });
    expect(cabinetBounds(getCabinetUnits(updated))).toEqual({ heightMm: 938, widthMm: 1000, depthMm: 600 });
  });

  it('rejects invalid furniture axes instead of constructing an invalid cabinet', () => {
    expect(normalizeDimensions({ heightMm: 820, widthMm: -800, depthMm: 560 })).toBeNull();
    expect(normalizeDimensions({ heightMm: 820, widthMm: 800 })).toBeNull();
  });
});
describe('default kitchen interior', () => {
  const unit = (label: string, interior?: { plinthMm: null; columns: { widthMm: null; shelves: number; rods: number; drawers: number }[] }) =>
    toCabinetUnit({ id: 'x', label, dimensions: { heightMm: 820, widthMm: 800, depthMm: 560 }, ...(interior ? { interior } : {}) });

  it('a kitchen base or wall cabinet without interior gets one horizontal shelf, no partition', () => {
    for (const label of ['Szafka dolna', 'Szafka wisząca']) {
      const layout = getInteriorLayout(unit(label));
      expect(layout.filter((part) => part.type === 'shelf')).toHaveLength(1);
      expect(layout.filter((part) => part.type === 'divider')).toHaveLength(0);
    }
  });

  it('sink, dishwasher, drawers and a spoken interior keep their own layout', () => {
    for (const label of ['Szafka pod zlew', 'Zmywarka', 'Szafka z szufladami', 'Komoda'])
      expect(getInteriorLayout(unit(label)).some((part) => part.type === 'shelf')).toBe(false);
    const spoken = unit('Szafka dolna', { plinthMm: null, columns: [{ widthMm: null, shelves: 2, rods: 0, drawers: 0 }] });
    expect(getInteriorLayout(spoken).filter((part) => part.type === 'shelf')).toHaveLength(2);
  });
});
