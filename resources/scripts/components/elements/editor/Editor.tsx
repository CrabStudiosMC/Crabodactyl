// Modified by Crabodactyl.
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { json, jsonParseLinter } from '@codemirror/lang-json';
import { yaml } from '@codemirror/lang-yaml';
import {
    LanguageDescription,
    LanguageSupport,
    bracketMatching,
    defaultHighlightStyle,
    foldGutter,
    foldKeymap,
    indentOnInput,
    indentUnit,
    syntaxHighlighting,
} from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { lintKeymap, linter } from '@codemirror/lint';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import type { Extension } from '@codemirror/state';
import { Compartment, EditorState } from '@codemirror/state';
import {
    EditorView,
    crosshairCursor,
    drawSelection,
    dropCursor,
    highlightActiveLine,
    highlightActiveLineGutter,
    highlightSpecialChars,
    keymap,
    lineNumbers,
    rectangularSelection,
} from '@codemirror/view';
import { indentationMarkers } from '@replit/codemirror-indentation-markers';
import type { CSSProperties } from 'react';
import { useEffect, useRef, useState } from 'react';

import { propertiesLanguage } from './properties';
import { ayuMirageHighlightStyle, ayuMirageTheme } from './theme';

const PROPERTIES_EXTENSIONS = new Set(['properties', 'ini', 'in']);
const JSON_EXTENSIONS = new Set(['json', 'json5']);
const YAML_EXTENSIONS = new Set(['yaml', 'yml']);

function findLanguageByFilename(filename: string): LanguageDescription | undefined {
    const language = LanguageDescription.matchFilename(languages, filename);
    if (language !== null) {
        return language;
    }

    return undefined;
}

/**
 * Override certain language loaders with our own implementations when the
 * stock one from `@codemirror/language-data` produces unstyled tokens against
 * our theme, or when we want to bundle a linter alongside the language.
 */
function loadLanguageSupport(language: LanguageDescription): Promise<LanguageSupport> {
    const ext = language.extensions ?? [];
    if (ext.some((e) => PROPERTIES_EXTENSIONS.has(e))) {
        return Promise.resolve(propertiesLanguage);
    }
    if (ext.some((e) => JSON_EXTENSIONS.has(e))) {
        // Bundle the JSON parse linter so syntax errors surface as red squiggles.
        return Promise.resolve(new LanguageSupport(json().language, [linter(jsonParseLinter())]));
    }
    if (ext.some((e) => YAML_EXTENSIONS.has(e))) {
        // The YAML language pack ships its own parser-driven diagnostics.
        return Promise.resolve(yaml());
    }
    return language.load();
}

const defaultExtensions: Extension = [
    ayuMirageTheme,
    syntaxHighlighting(ayuMirageHighlightStyle),

    lineNumbers(),
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    history(),
    foldGutter(),
    drawSelection(),
    dropCursor(),
    EditorState.allowMultipleSelections.of(true),
    indentOnInput(),
    indentationMarkers({
        thickness: 1,
        activeThickness: 1,
        colors: {
            light: 'rgba(255,255,255,0.08)',
            dark: 'rgba(255,255,255,0.08)',
            activeLight: 'rgba(255,255,255,0.18)',
            activeDark: 'rgba(255,255,255,0.18)',
        },
    }),
    syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
    bracketMatching(),
    closeBrackets(),
    autocompletion(),
    rectangularSelection(),
    crosshairCursor(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    keymap.of([
        ...closeBracketsKeymap,
        ...defaultKeymap,
        ...searchKeymap,
        ...historyKeymap,
        ...foldKeymap,
        ...completionKeymap,
        ...lintKeymap,
        indentWithTab,
    ]),
    EditorState.tabSize.of(4),
    indentUnit.of('\t'),
];

export interface EditorProps {
    // DOM
    className?: string;
    style?: CSSProperties;

    // CodeMirror Config
    extensions?: Extension[];
    language?: LanguageDescription;

    // Options
    filename?: string;
    initialContent?: string;
    /** Wrap long lines instead of horizontal scrolling. */
    wordWrap?: boolean;

    // ?
    fetchContent?: (callback: () => Promise<string>) => void;
    /** Receives a setter that replaces the editor's current document. Useful
     *  for injecting reformatted content after a save without remounting the
     *  editor (which would lose undo history + cursor position). */
    bindSetContent?: (setter: (content: string) => void) => void;

    // Events
    onContentSaved?: () => void;
    /** Fires on every document edit with the editor's full current content.
     *  Used to persist an unsaved draft so it survives a page refresh. */
    onContentChanged?: (content: string) => void;
    onLanguageChanged?: (language: LanguageDescription | undefined) => void;
}

export default function Editor(props: EditorProps) {
    const ref = useRef<HTMLDivElement>(null);

    const [view, setView] = useState<EditorView>();

    const [languageConfig] = useState(new Compartment());

    const [keybindings] = useState(new Compartment());

    // Compartment for runtime-toggleable view options. Reconfiguring keeps
    // the document/history intact instead of recreating the editor.
    const [wordWrapConfig] = useState(new Compartment());

    // Compartment holding the optional doc-change listener so we can swap the
    // callback without recreating the editor state.
    const [changeListener] = useState(new Compartment());

    const [languageSupport, setLanguageSupport] = useState<LanguageSupport>();

    const createEditorState = () =>
        EditorState.create({
            doc: props.initialContent,
            extensions: [
                defaultExtensions,
                props.extensions === undefined ? [] : props.extensions,
                languageConfig.of(languageSupport ?? []),
                wordWrapConfig.of(props.wordWrap ? EditorView.lineWrapping : []),
                changeListener.of([]),
                keybindings.of([]),
            ],
        });

    useEffect(() => {
        if (ref.current === null) {
            return;
        }

        if (view === undefined) {
            const __editorView = new EditorView({
                state: createEditorState(),
                parent: ref.current,
            });
            setView(__editorView);
        } else {
            // Fully replace the state whenever the initial content changes, this prevents any unrelated
            // history (for undo and redo) from being tracked.
            view.setState(createEditorState());
        }

        return () => {
            if (view === undefined) {
                return;
            }

            view.destroy();
            setView(undefined);
        };
    }, [ref, view, props.initialContent]);

    useEffect(() => {
        if (view === undefined) {
            return;
        }

        const language = props.language ?? findLanguageByFilename(props.filename ?? '');
        if (language === undefined) {
            return;
        }

        void loadLanguageSupport(language).then((support) => {
            setLanguageSupport(support);
        });

        if (props.onLanguageChanged !== undefined) {
            props.onLanguageChanged(language);
        }
    }, [view, props.filename, props.language]);

    useEffect(() => {
        if (languageSupport === undefined || view === undefined) {
            return;
        }

        view.dispatch({
            effects: languageConfig.reconfigure(languageSupport),
        });
    }, [view, languageSupport]);

    useEffect(() => {
        if (view === undefined) return;
        view.dispatch({
            effects: wordWrapConfig.reconfigure(props.wordWrap ? EditorView.lineWrapping : []),
        });
    }, [view, props.wordWrap]);

    useEffect(() => {
        if (props.fetchContent === undefined) {
            return;
        }

        if (!view) {
            props.fetchContent(async () => {
                throw new Error('no editor session has been configured');
            });
            return;
        }

        view.dispatch({
            scrollIntoView: true,
        });
    }, [view, props.fetchContent]);

    useEffect(() => {
        if (props.fetchContent === undefined) {
            return;
        }

        if (!view) {
            props.fetchContent(async () => {
                throw new Error('no editor session has been configured');
            });
            return;
        }

        const { onContentSaved } = props;
        if (onContentSaved !== undefined) {
            view.dispatch({
                effects: keybindings.reconfigure(
                    keymap.of([
                        {
                            key: 'Mod-s',
                            run() {
                                onContentSaved();
                                return true;
                            },
                        },
                    ]),
                ),
            });
        }

        props.fetchContent(async () => view.state.doc.toJSON().join('\n'));
    }, [view, props.fetchContent, props.onContentSaved]);

    useEffect(() => {
        if (!view || !props.bindSetContent) return;
        props.bindSetContent((next) => {
            view.dispatch({
                changes: { from: 0, to: view.state.doc.length, insert: next },
            });
        });
    }, [view, props.bindSetContent]);

    useEffect(() => {
        if (view === undefined) return;

        const { onContentChanged } = props;
        view.dispatch({
            effects: changeListener.reconfigure(
                onContentChanged === undefined
                    ? []
                    : EditorView.updateListener.of((update) => {
                          if (update.docChanged) {
                              onContentChanged(update.state.doc.toJSON().join('\n'));
                          }
                      }),
            ),
        });
    }, [view, props.onContentChanged]);

    return <div ref={ref} className={props.className} style={props.style} />;
}
