import { describe, expect, it } from 'vitest';
import {
  buildClassModuleHref,
  buildWorkspaceStorageKey,
  isEditableTarget,
  parsePositiveIntParam,
  resolveChordRoute,
  resolveWorkspaceSelection,
} from '../src/client/context/workspaceContextUtils.ts';

describe('workspaceContextUtils', () => {
  it('keeps valid stored year, term, and active class', () => {
    const result = resolveWorkspaceSelection({
      stored: { yearId: 2, termId: 22, classId: 202 },
      years: [
        { id: 1, isActive: false, terms: [{ id: 11, isCurrent: true }] },
        {
          id: 2,
          isActive: true,
          terms: [
            { id: 21, isCurrent: true },
            { id: 22, isCurrent: false },
          ],
        },
      ],
      classes: [
        { id: 101, academicYearId: 1, isArchived: false },
        { id: 201, academicYearId: 2, isArchived: false },
        { id: 202, academicYearId: 2, isArchived: false },
      ],
    });

    expect(result).toEqual({ yearId: 2, termId: 22, classId: 202 });
  });

  it('falls back cleanly when stored IDs are missing, archived, or from another year', () => {
    const result = resolveWorkspaceSelection({
      stored: { yearId: 999, termId: 888, classId: 101 },
      years: [
        { id: 1, isActive: false, terms: [{ id: 11, isCurrent: true }] },
        {
          id: 2,
          isActive: true,
          terms: [
            { id: 21, isCurrent: false },
            { id: 22, isCurrent: true },
          ],
        },
      ],
      classes: [
        { id: 101, academicYearId: 1, isArchived: false },
        { id: 200, academicYearId: 2, isArchived: true },
        { id: 201, academicYearId: 2, isArchived: false },
      ],
    });

    expect(result).toEqual({ yearId: 2, termId: 22, classId: 201 });
  });

  it('handles empty lists without throwing', () => {
    expect(
      resolveWorkspaceSelection({
        stored: { yearId: 1, termId: 1, classId: 1 },
        years: [],
        classes: [],
      }),
    ).toEqual({
      yearId: 0,
      termId: 0,
      classId: 0,
    });
  });

  it('isolates storage keys per school id', () => {
    expect(buildWorkspaceStorageKey('academia-workspace', 42)).toBe('academia-workspace:42');
    expect(buildWorkspaceStorageKey('academia-workspace', '7')).toBe('academia-workspace:7');
    expect(buildWorkspaceStorageKey('academia-workspace', null)).toBe('academia-workspace:default');
    expect(buildWorkspaceStorageKey('academia-workspace', undefined)).toBe(
      'academia-workspace:default',
    );
  });

  it('parses only positive integer URL parameters', () => {
    expect(parsePositiveIntParam('15')).toBe(15);
    expect(parsePositiveIntParam('0')).toBeNull();
    expect(parsePositiveIntParam('-3')).toBeNull();
    expect(parsePositiveIntParam('abc')).toBeNull();
    expect(parsePositiveIntParam(null)).toBeNull();
  });

  it('appends valid context and extra params in class module hrefs', () => {
    expect(
      buildClassModuleHref('/grades', {
        yearId: 2,
        termId: 22,
        classId: 201,
        extra: { action: 'new', empty: '' },
      }),
    ).toBe('/grades?yearId=2&termId=22&classId=201&action=new');
    expect(
      buildClassModuleHref('/report-cards', { yearId: 0, termId: null, classId: undefined }),
    ).toBe('/report-cards');
  });

  it('detects form controls and contenteditable elements', () => {
    expect(isEditableTarget({ tagName: 'INPUT' } as unknown as EventTarget)).toBe(true);
    expect(isEditableTarget({ tagName: 'textarea' } as unknown as EventTarget)).toBe(true);
    expect(isEditableTarget({ tagName: 'SELECT' } as unknown as EventTarget)).toBe(true);
    expect(
      isEditableTarget({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget),
    ).toBe(true);
    expect(
      isEditableTarget({
        tagName: 'DIV',
        getAttribute: (n: string) => (n === 'role' ? 'textbox' : null),
      } as unknown as EventTarget),
    ).toBe(true);
    expect(
      isEditableTarget({ tagName: 'BUTTON', isContentEditable: false } as unknown as EventTarget),
    ).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });

  it('resolves G+letter chord routes while enforcing permissions', () => {
    const allowAll = () => true;
    const denyAll = () => false;

    expect(resolveChordRoute('d', denyAll)).toBe('/');
    expect(resolveChordRoute('H', allowAll)).toBe('/timetable');
    expect(resolveChordRoute('h', (p) => p === 'timetables:read')).toBe('/timetable');
    expect(resolveChordRoute('h', denyAll)).toBeNull();
    expect(resolveChordRoute('n', (p) => p === 'grades:read')).toBe('/grades');
    expect(resolveChordRoute('n', denyAll)).toBeNull();
    expect(resolveChordRoute('b', (p) => p === 'report_cards:read')).toBe('/report-cards');
    expect(resolveChordRoute('z', allowAll)).toBeNull();
  });
});
