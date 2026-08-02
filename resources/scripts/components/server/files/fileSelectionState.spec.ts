import { areAllVisibleFilesSelected, toggleVisibleFileSelection } from '@/components/server/files/fileSelectionState';

describe('@/components/server/files/fileSelectionState.ts', function () {
    describe('areAllVisibleFilesSelected()', function () {
        it('only considers files in the filtered list', function () {
            expect(areAllVisibleFilesSelected(['filtered.txt'], ['filtered.txt', 'hidden.txt'])).toBe(true);
        });

        it('does not treat a different selection of the same size as selected', function () {
            expect(areAllVisibleFilesSelected(['filtered.txt'], ['hidden.txt'])).toBe(false);
        });

        it('returns false when no files are visible', function () {
            expect(areAllVisibleFilesSelected([], [])).toBe(false);
        });
    });

    describe('toggleVisibleFileSelection()', function () {
        it('selects only the files in the filtered list', function () {
            expect(toggleVisibleFileSelection(['one.log', 'two.log'], ['hidden.yml'])).toEqual(['one.log', 'two.log']);
        });

        it('clears the selection when every filtered file is selected', function () {
            expect(toggleVisibleFileSelection(['one.log'], ['one.log', 'hidden.yml'])).toEqual([]);
        });
    });
});
