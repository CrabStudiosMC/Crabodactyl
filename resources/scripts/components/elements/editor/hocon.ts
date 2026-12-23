import { StreamLanguage } from '@codemirror/language';

export const hocon = StreamLanguage.define({
    name: 'hocon',
    languageData: { commentTokens: { line: '#' } },
    startState: () => ({ multiline: false }),
    token(stream, state) {
        if (state.multiline || stream.match('"""')) {
            state.multiline = !stream.match(/^.*?"""+/);
            if (state.multiline) stream.skipToEnd();
            return 'string';
        }
        if (stream.eatSpace()) return null;
        if (stream.match('#') || stream.match('//')) {
            stream.skipToEnd();
            return 'comment';
        }
        if (stream.match(/^\$\{[^}]*\}?/)) return 'variableName';
        if (stream.match(/^(?:\+=|=|:)/)) return 'operator';
        if (stream.match(/^[{}[\],]/)) return 'punctuation';

        const quoted = stream.match(/^"(?:[^"\\]|\\.)*"?/);
        if (!quoted && !stream.match(/^[\w.-]+/)) {
            stream.next();
            return null;
        }
        if (stream.match(/^\s*(?:\+=|=|:|\{)/, false)) return 'propertyName';
        if (quoted) return 'string';
        const word = stream.current();
        if (/^(true|false|null)$/.test(word)) return 'atom';
        if (/^-?\d+(\.\d+)?([eE]-?\d+)?$/.test(word)) return 'number';
        return word === 'include' ? 'keyword' : 'string';
    },
});
