import type { Plugin, Printer } from 'prettier';

// Best-effort pretty-print for known structured formats. Leave malformed files unchanged.
export const formatFileContents = async (text: string, filename: string): Promise<string> => {
    const lower = filename.toLowerCase();
    const parser = lower.endsWith('.json')
        ? 'json'
        : lower.endsWith('.json5')
          ? 'json5'
          : lower.endsWith('.yaml') || lower.endsWith('.yml')
            ? 'yaml'
            : undefined;

    // Object-based TOML serialisation loses comments, float types and date precision.
    if (parser === undefined) return text;
    // Prettier can turn document-end markers followed by comments into extra documents.
    if (parser === 'yaml' && /^(?:\uFEFF)?\.\.\.(?:[ \t]|$)/m.test(text)) return text;

    try {
        // Validate strict JSON without using its potentially rounded parsed values.
        if (parser === 'json') JSON.parse(text.replace(/^\uFEFF/, ''));

        const { format } = await import('prettier/standalone');
        const plugins: Plugin[] = [];
        if (parser === 'yaml') {
            plugins.push(await import('prettier/plugins/yaml'));
        } else {
            const [babel, estreeModule] = await Promise.all([
                import('prettier/plugins/babel'),
                import('prettier/plugins/estree'),
            ]);
            // The bundled estree plugin's declarations omit its exported printer.
            const estree = estreeModule.default as Plugin & { printers: { estree: Printer } };
            plugins.push(babel, {
                ...estree,
                printers: {
                    estree: {
                        ...estree.printers.estree,
                        print(path, options, print, args) {
                            // Preserve exact numeric tokens rather than normalising JavaScript numbers.
                            const node = path.node;
                            return node.type === 'NumericLiteral'
                                ? node.extra.raw
                                : estree.printers.estree.print(path, options, print, args);
                        },
                    },
                },
            });
        }

        const formatted = await format(text, {
            parser,
            plugins,
            tabWidth: parser === 'yaml' ? 2 : 4,
            endOfLine: 'auto',
        });
        return /[\r\n]$/.test(text) ? formatted : formatted.replace(/(?:\r\n|\r|\n)$/, '');
    } catch {
        // Leave malformed input alone; the linter (or daemon) will surface the error.
    }
    return text;
};
