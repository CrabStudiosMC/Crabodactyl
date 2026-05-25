import { dashOffset, gaugeColor, gaugeRatio } from '@/lib/gauge';

describe('@/lib/gauge.ts', function () {
    describe('gaugeRatio()', function () {
        it('clamps the ratio within [0, 1]', function () {
            expect(gaugeRatio(50, 100)).toBe(0.5);
            expect(gaugeRatio(150, 100)).toBe(1);
            expect(gaugeRatio(-10, 100)).toBe(0);
        });
        it('returns 0 when max is unlimited (<= 0) or falsy', function () {
            expect(gaugeRatio(50, 0)).toBe(0);
            expect(gaugeRatio(50, -1)).toBe(0);
        });
    });

    describe('gaugeColor()', function () {
        it('crosses thresholds at 0.7 (amber) and 0.9 (red)', function () {
            expect(gaugeColor(0)).toBe('#43C760');
            expect(gaugeColor(0.69)).toBe('#43C760');
            expect(gaugeColor(0.7)).toBe('#f59e0b');
            expect(gaugeColor(0.89)).toBe('#f59e0b');
            expect(gaugeColor(0.9)).toBe('#ef4444');
            expect(gaugeColor(1)).toBe('#ef4444');
        });
    });

    describe('dashOffset()', function () {
        it('is full circumference at ratio 0 and 0 at ratio 1', function () {
            expect(dashOffset(0, 100)).toBe(100);
            expect(dashOffset(0.5, 100)).toBe(50);
            expect(dashOffset(1, 100)).toBe(0);
        });
        it('clamps the ratio before computing', function () {
            expect(dashOffset(2, 100)).toBe(0);
            expect(dashOffset(-1, 100)).toBe(100);
        });
    });
});
