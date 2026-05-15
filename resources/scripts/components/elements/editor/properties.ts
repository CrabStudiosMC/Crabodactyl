import { LanguageSupport, StreamLanguage } from '@codemirror/language';
import { properties } from '@codemirror/legacy-modes/mode/properties';
import { tags as t } from '@lezer/highlight';

/**
 * The bundled `.properties` legacy mode emits four CodeMirror-5-style token
 * types — `comment`, `header`, `def`, and `quote`. Only `comment` and `header`
 * have a default Lezer tag mapping; `def` lands on `definition(variableName)`
 * (which most themes don't style) and `quote` has no mapping at all, so keys
 * and values render as the default text color.
 *
 * Override the token table so keys land on `propertyName` and values on
 * `string`, both of which our editor theme actually colors.
 */
export const propertiesLanguage = new LanguageSupport(
    StreamLanguage.define({
        ...properties,
        tokenTable: {
            def: t.propertyName,
            quote: t.string,
            header: t.heading,
        },
    }),
);
