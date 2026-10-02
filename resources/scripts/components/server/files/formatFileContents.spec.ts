import { describe, expect, it } from 'bun:test';
import { parseAllDocuments, parseDocument, parse as parseYaml } from 'yaml';

import { formatFileContents } from './formatFileContents';

describe('file editor formatting', () => {
    it.each(['config.yaml', 'config.yml', '/plugins/CONFIG.YML'])('preserves YAML comments in %s', async (filename) => {
        const text = [
            '# Server settings',
            'server:',
            '    # Listening port',
            '    port: 25565 # Keep this port',
            '    worlds:',
            '        # Primary world',
            '        - world # Keep this name',
            '# End of settings',
            '',
        ].join('\n');

        const formatted = await formatFileContents(text, filename);

        expect(formatted).toContain('  port: 25565 # Keep this port');
        for (const comment of [
            '# Server settings',
            '# Listening port',
            '# Keep this port',
            '# Primary world',
            '# Keep this name',
            '# End of settings',
        ]) {
            expect(formatted).toContain(comment);
        }
        expect(parseYaml(formatted)).toEqual(parseYaml(text));
        expect(await formatFileContents(formatted, filename)).toBe(formatted);
    });

    it('preserves YAML anchors, aliases and their comments', async () => {
        const text =
            '# Defaults\ndefaults: &defaults\n    port: 25565 # Default port\nserver: *defaults # Reuse defaults\n';
        const formatted = await formatFileContents(text, 'config.yaml');

        expect(formatted).toContain('&defaults');
        expect(formatted).toContain('*defaults # Reuse defaults');
        expect(formatted).toContain('# Defaults');
        expect(formatted).toContain('# Default port');
        expect(parseYaml(formatted)).toEqual(parseYaml(text));
    });

    it.each([
        '# Server settings\n[server]\nport=25565\n',
        '[server] # Server settings\nport=25565\n',
        '[server]\nport=25565 # Keep this port\n',
        'worlds = [\n"world", # Primary world\n"nether"\n]\n',
        '# Only a comment\n',
        'url="https://example.com/#section"\n',
        '[server]\nport=25565',
        'float = 1.0\nnegative_zero = -0.0\n',
        'values = [1, 2.0]\n',
        'id = 9223372036854775807\n',
        'timestamp = 2026-09-29T12:34:56.123456789Z\n',
        'local_timestamp = 2026-09-29T12:34:56.123456789\n',
        'time = 12:34:56.123456789\n',
        '\uFEFF[server]\r\nport=25565\r\n',
    ])('leaves TOML unchanged until formatting can preserve all scalar tokens', async (text) => {
        expect(await formatFileContents(text, 'config.toml')).toBe(text);
    });

    it.each(['config.json', 'config.json5', '/plugins/CONFIG.JSON'])(
        'preserves exact JSON numeric tokens in %s',
        async (filename) => {
            const numbers = [
                '9007199254740993',
                '9223372036854775807',
                '1e+400',
                '1e-999',
                '-0',
                '1.12345678901234567890',
            ];
            const text = `{"values":[${numbers.join(',')}]}`;
            const formatted = await formatFileContents(text, filename);

            expect(formatted).not.toBe(text);
            for (const number of numbers) expect(formatted).toContain(number);
            expect(await formatFileContents(formatted, filename)).toBe(formatted);
        },
    );

    it('preserves duplicate JSON properties', async () => {
        const formatted = await formatFileContents('{"port":25565,"port":25566}', 'config.json');

        expect(formatted).toContain('"port": 25565');
        expect(formatted).toContain('"port": 25566');
    });

    it('formats JSON5 while preserving comments and its numeric syntax', async () => {
        const numbers = ['0x20000000000001', '+9007199254740993', '.12345678901234567890', '1.', '-Infinity', 'NaN'];
        const text = `// Server settings\n{values:[${numbers.join(',')}],port:25565 /* Keep this port */}\n`;
        const formatted = await formatFileContents(text, 'config.json5');

        expect(formatted).not.toBe(text);
        expect(formatted).toContain('// Server settings');
        expect(formatted).toContain('/* Keep this port */');
        for (const number of numbers) expect(formatted).toContain(number);
        expect(await formatFileContents(formatted, 'config.json5')).toBe(formatted);
    });

    it('preserves YAML scalar tokens, tags and schema-dependent values', async () => {
        const fields = [
            'id: 9007199254740993',
            'hex: 0x20000000000001',
            'octal: 010',
            'float: 1.12345678901234567890',
            'negative_zero: -0.0',
            'timestamp: 2026-09-29T12:34:56.123456789Z',
            'custom: !custom 0010',
        ];
        const text = 'server:\n' + fields.map((field) => `    ${field}\n`).join('');
        const formatted = await formatFileContents(text, 'config.yaml');

        expect(formatted).not.toBe(text);
        for (const field of fields) expect(formatted).toContain(`  ${field}`);
        expect(parseDocument(formatted, { version: '1.1' }).toJS()).toEqual(
            parseDocument(text, { version: '1.1' }).toJS(),
        );
        expect(await formatFileContents(formatted, 'config.yaml')).toBe(formatted);
    });

    it('preserves explicit YAML 1.1 scalar syntax', async () => {
        const text = '%YAML 1.1\n---\nserver:\n    enabled: YES\n    timestamp: 2026-09-29T12:34:56.123456789Z\n';
        const formatted = await formatFileContents(text, 'config.yaml');

        expect(formatted).toContain('%YAML 1.1');
        expect(formatted).toContain('  enabled: YES');
        expect(formatted).toContain('  timestamp: 2026-09-29T12:34:56.123456789Z');
    });

    it('formats YAML streams while preserving every document and comment', async () => {
        const text = '# First document\nserver:\n    port: 25565\n---\n# Second document\nserver:\n    port: 25566\n';
        const formatted = await formatFileContents(text, 'config.yaml');

        expect(formatted).toContain('# First document');
        expect(formatted).toContain('# Second document');
        expect(parseAllDocuments(formatted).map((document) => document.toJS())).toEqual(
            parseAllDocuments(text).map((document) => document.toJS()),
        );
    });

    it.each([
        'server:\n    port: 25565\n...\n',
        'server:\n    port: 25565\n...\n# Final comment\n',
        'server:\n    port: 25565\n... # End of document\n',
        '%YAML 1.1\n%TAG !e! tag:example.com,2026:\n---\nserver:\n    value: !e!thing YES\n...\n# Final comment\n',
        '# First\n---\nserver:\n    port: 25565\n...\n# Middle\n---\nserver:\n    port: 25566\n...\n# Last\n',
        '\uFEFFserver:\r\n    port: 25565\r\n...\r\n# Final comment\r\n',
        'server:\r    port: 25565\r...\r# Final comment\r',
    ])('leaves YAML with explicit document-end markers unchanged', async (text) => {
        const formatted = await formatFileContents(text, 'config.yaml');

        expect(formatted).toBe(text);
        expect(parseAllDocuments(formatted).length).toBe(parseAllDocuments(text).length);
    });

    it('formats YAML ellipsis keys and scalar values that are not document-end markers', async () => {
        const text = 'server:\n    ...: value\n    message: ...\n';

        expect(await formatFileContents(text, 'config.yaml')).toBe('server:\n  ...: value\n  message: ...\n');
    });

    it.each(['', '\n'])('preserves the existing JSON final-newline behaviour: %j', async (newline) => {
        expect(await formatFileContents('{"port":25565}' + newline, 'config.json')).toBe('{ "port": 25565 }' + newline);
    });

    it.each(['\n', '\r\n', '\r'])('preserves YAML line separators: %j', async (newline) => {
        const text = ['server:', '    port: 25565', ''].join(newline);

        expect(await formatFileContents(text, 'config.yaml')).toBe(['server:', '  port: 25565', ''].join(newline));
    });

    it.each(['config.json', 'config.json5', 'config.yaml'])(
        'preserves the BOM and absent final newline in %s',
        async (filename) => {
            const text = '\uFEFF' + (filename.endsWith('.yaml') ? 'server:\n    port: 25565' : '{"port":25565}');
            const formatted = await formatFileContents(text, filename);

            expect(formatted).not.toBe(text);
            expect(formatted.startsWith('\uFEFF')).toBe(true);
            expect(/[\r\n]$/.test(formatted)).toBe(false);
            expect(await formatFileContents(formatted, filename)).toBe(formatted);
        },
    );

    it.each(['', '# Only a comment\n'])('does not introduce YAML content into empty documents: %j', async (text) => {
        expect(await formatFileContents(text, 'config.yaml')).toBe(text);
    });

    it.each([
        ['config.json', '{"port":'],
        ['config.json', '{"port":25565,}'],
        ['config.json', '{"port":undefined}'],
        ['config.json5', '{\n// Keep this comment\nport:\n}\n'],
        ['config.yaml', '# Keep this comment\nserver: [\n'],
        ['config.yml', 'port: 25565\nport: 25566\n'],
        ['config.toml', '[server\nport=25565'],
        ['server.properties', '# Keep this comment\nserver-port=25565\n'],
    ])('leaves malformed or unsupported content unchanged in %s', async (filename, text) => {
        expect(await formatFileContents(text, filename)).toBe(text);
    });
});
