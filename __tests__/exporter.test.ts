import { CSV_COLUMNS, buildExportBundle, csvCell, exportFileName, toCSV, toJSON } from '@/features/export/exporter';
import { defaultSettings } from '@/store/settingsStore';
import { at, makeTask } from './helpers';

const NOW = at(2026, 3, 11, 12, 0);

describe('csvCell', () => {
  it('quotes commas, quotes and newlines (RFC 4180)', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('line1\nline2')).toBe('"line1\nline2"');
  });

  it('neutralises spreadsheet formula injection', () => {
    expect(csvCell('=HYPERLINK("http://evil","x")')).toBe(`"'=HYPERLINK(""http://evil"",""x"")"`);
    expect(csvCell('+1+1')).toBe("'+1+1");
    expect(csvCell('-2+3')).toBe("'-2+3");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell('\tcmd')).toBe("'\tcmd");
  });

  it('handles null, undefined and numbers', () => {
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
    expect(csvCell(45)).toBe('45');
  });
});

describe('toCSV', () => {
  const project = { id: 'p1', name: 'Work, Inc', color: '#8B5CF6', createdAt: '', updatedAt: '', deletedAt: null };

  it('has a BOM, CRLF line endings and a header row', () => {
    const csv = toCSV([], []);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toBe('﻿' + CSV_COLUMNS.join(',') + '\r\n' + '');
  });

  it('exports live tasks with resolved project names, and skips deleted ones', () => {
    const a = makeTask({ title: 'Plan "Q2"', projectId: 'p1', priority: 'high', subtasks: [{ id: 's', title: 'x', done: true }, { id: 't', title: 'y', done: false }], completedAt: '2026-03-10T09:00:00.000Z' });
    const gone = makeTask({ title: 'deleted', deletedAt: '2026-03-10T09:00:00.000Z' });
    const csv = toCSV([a, gone], [project]);
    const lines = csv.replace('﻿', '').split('\r\n').filter(Boolean);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('"Plan ""Q2"""');
    expect(lines[1]).toContain('done,high,"Work, Inc"');
    expect(lines[1]).toContain(',1,2,'); // subtasks done/total
    expect(csv).not.toContain('deleted');
  });

  it('keeps accents, euro signs and emoji intact', () => {
    const csv = toCSV([makeTask({ title: 'Café €5 🚀' })], []);
    expect(csv).toContain('Café €5 🚀');
  });
});

describe('buildExportBundle / toJSON', () => {
  it('strips local-only fields and deleted rows, and round-trips as JSON', () => {
    const live = { ...makeTask({ title: 'keep' }), dirty: true } as ReturnType<typeof makeTask>;
    const gone = makeTask({ title: 'gone', deletedAt: '2026-03-10T09:00:00.000Z' });
    const bundle = buildExportBundle([live, gone], [], defaultSettings(), NOW);
    expect(bundle.tasks).toHaveLength(1);
    expect(bundle.tasks[0]).not.toHaveProperty('dirty');
    const parsed = JSON.parse(toJSON(bundle));
    expect(parsed).toMatchObject({ app: 'FlowTask', version: 1, exportedAt: NOW.toISOString() });
    expect(parsed.tasks[0].title).toBe('keep');
    expect(parsed.settings.workStartMin).toBe(540);
  });

  it('never includes anything about the account', () => {
    const json = toJSON(buildExportBundle([], [], defaultSettings(), NOW));
    expect(json).not.toMatch(/token|password|email|session/i);
  });
});

describe('exportFileName', () => {
  it('is dated and has a safe name', () => {
    expect(exportFileName('csv', NOW)).toBe('flowtask-export-2026-03-11.csv');
    expect(exportFileName('json', at(2026, 12, 9))).toBe('flowtask-export-2026-12-09.json');
  });
});
