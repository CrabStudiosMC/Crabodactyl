import { LanguageDescription, LanguageSupport, StreamLanguage } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import type { ChangeSpec, TransactionSpec } from '@codemirror/state';
import { ChangeSet, EditorState, Text } from '@codemirror/state';

export const json5Language = LanguageDescription.of({
    name: 'JSON5',
    extensions: ['json5'],
    async load() {
        const { json } = await import('@codemirror/legacy-modes/mode/javascript');
        return new LanguageSupport(
            StreamLanguage.define({
                ...json,
                name: 'json5',
                languageData: {
                    ...json.languageData,
                    commentTokens: { line: '//', block: { open: '/*', close: '*/' } },
                },
            }),
        );
    },
});

export const hoconLanguage = LanguageDescription.of({
    name: 'HOCON',
    extensions: ['hocon', 'conf'],
    async load() {
        const { hocon } = await import('./hocon');
        return new LanguageSupport(hocon);
    },
});

export function findLanguageByFilename(filename: string, content = ''): LanguageDescription | undefined {
    const basename = filename.split(/[\\/]/).pop() ?? '';
    const extension = /\.([^.]+)$/.exec(basename)?.[1]?.toLowerCase();
    if (extension === 'json5') return json5Language;

    const known =
        LanguageDescription.matchFilename(languages, basename) ??
        languages.find((language) => extension !== undefined && language.extensions.includes(extension));
    if (extension === 'hocon') return hoconLanguage;
    if (known || extension !== 'conf') return known;

    // .conf is shared by many formats. Look for a MiniMOTD path or structured HOCON settings.
    const sample = content.slice(0, 8192);
    if (/(?:^|[\\/])minimotd[\\/]/i.test(filename)) return hoconLanguage;
    if (/^[ \t]*[\w.-]+[ \t]*[=:][ \t]*(?:\[|\{|\$\{)/m.test(sample)) return hoconLanguage;
    const nested = /^[ \t]*[\w.-]+[ \t]*\{/m.test(sample) && /^[ \t]*[\w.-]+[ \t]*=/m.test(sample);
    return nested ? hoconLanguage : undefined;
}

export function detectLineSeparator(content: string): string {
    const separators = new Set(content.match(/\r\n|\r|\n/g));
    const [separator] = separators;
    // Keep mixed endings as literal characters instead of silently normalising them.
    return separators.size === 1 ? (separator ?? '\n') : '\n';
}

export function detectIndentation(content: string, language?: string): string {
    let spaces = Infinity;
    let tabs = false;
    for (const line of content.split(/\r\n|\r|\n/)) {
        const indentation = /^([ \t]+)\S/.exec(line)?.[1];
        if (!indentation) continue;
        if (/^\t+$/.test(indentation)) {
            tabs = true;
        } else if (/^ +$/.test(indentation)) {
            spaces = Math.min(spaces, indentation.length);
        }
    }
    if (tabs && language !== 'YAML') return '\t';
    return ' '.repeat(Number.isFinite(spaces) ? spaces : language === 'YAML' ? 2 : 4);
}

export function contentUpdate(state: EditorState, content: string): TransactionSpec {
    const before = state.doc.toString();
    const after = state.toText(content).toString();
    const changes: ChangeSpec[] = [];

    if (before.replace(/\s/g, '') === after.replace(/\s/g, '')) {
        // Formatting usually changes only whitespace. Separate changes retain
        // selections inside the unchanged tokens, including multiple cursors.
        let from = 0;
        let next = 0;
        while (from < before.length || next < after.length) {
            if (before.charAt(from) === after.charAt(next)) {
                from++;
                next++;
                continue;
            }
            let to = from;
            let end = next;
            while (/\s/.test(before.charAt(to))) to++;
            while (/\s/.test(after.charAt(end))) end++;
            changes.push({ from, to, insert: Text.of(after.slice(next, end).split('\n')) });
            from = to;
            next = end;
        }
    } else {
        let from = 0;
        while (from < before.length && from < after.length && before[from] === after[from]) from++;
        let to = before.length;
        let end = after.length;
        while (to > from && end > from && before[to - 1] === after[end - 1]) {
            to--;
            end--;
        }
        if (from !== to || from !== end)
            changes.push({ from, to, insert: Text.of(after.slice(from, end).split('\n')) });
    }

    return { changes: ChangeSet.of(changes, state.doc.length, state.lineBreak) };
}
