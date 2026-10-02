import { describe, expect, it } from 'bun:test';

import { yamlDiagnostics } from './yamlDiagnostics';

describe('YAML editor diagnostics', () => {
    it.each(['# Comment\nserver:\n  port: 25565\n', 'port: 1\n---\nport: 2\n', ''])('accepts valid YAML', (content) => {
        expect(yamlDiagnostics(content)).toEqual([]);
    });

    it.each(['server: [\n', 'port: 1\nport: 2\n', 'server:\n\tport: 25565\n'])('reports malformed YAML', (content) => {
        const diagnostics = yamlDiagnostics(content);
        expect(diagnostics.length).toBeGreaterThan(0);
        for (const diagnostic of diagnostics) {
            expect(diagnostic.severity).toBe('error');
            expect(diagnostic.from).toBeGreaterThanOrEqual(0);
            expect(diagnostic.to).toBeGreaterThanOrEqual(diagnostic.from);
            expect(diagnostic.to).toBeLessThanOrEqual(content.length);
            expect(diagnostic.message.length).toBeGreaterThan(0);
        }
    });
});
