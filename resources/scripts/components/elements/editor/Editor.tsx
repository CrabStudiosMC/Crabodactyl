// Modified by Crabodactyl.
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab, isolateHistory } from '@codemirror/commands';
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

import { contentUpdate, detectIndentation, detectLineSeparator, findLanguageByFilename } from './editorState';
import { propertiesLanguage } from './properties';
import { ayuMirageHighlightStyle, ayuMirageTheme } from './theme';
import { yamlDiagnostics } from './yamlDiagnostics';

const PROPERTIES_EXTENSIONS = new Set(['properties', 'ini', 'in']);
const JSON_EXTENSIONS = new Set(['json']);
const YAML_EXTENSIONS = new Set(['yaml', 'yml']);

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
        return Promise.resolve(
            new LanguageSupport(yaml().language, [linter((view) => yamlDiagnostics(view.state.doc.toString()))]),
        );
    }
    return language.load();
}

const defaultExtensions: Extension = [
    ayuMirageTheme,
    syntaxHighlighting(ayuMirageHighlightStyle),

    lineNumbers(),
    EditorView.contentAttributes.of({ tabindex: '0' }),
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
    /** Prevent document edits while retaining selection and search. */
    readOnly?: boolean;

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
    const viewRef = useRef<EditorView | null>(null);
    const propsRef = useRef(props);
    propsRef.current = props;
    const [view, setView] = useState<EditorView>();
    const [languageConfig] = useState(() => new Compartment());
    const [keybindings] = useState(() => new Compartment());
    const [wordWrapConfig] = useState(() => new Compartment());
    const [changeListener] = useState(() => new Compartment());
    const [indentationConfig] = useState(() => new Compartment());
    const [readOnlyConfig] = useState(() => new Compartment());
    const [customExtensions] = useState(() => new Compartment());
    const initialContent = props.initialContent ?? '';
    const { onLanguageChanged, fetchContent, onContentSaved, bindSetContent, onContentChanged } = props;
    const detectedLanguage = findLanguageByFilename(props.filename ?? '', initialContent);
    const language = props.language ?? detectedLanguage;

    useEffect(() => {
        if (ref.current === null) return;
        const options = propsRef.current;
        const current = new EditorView({
            state: EditorState.create({
                doc: initialContent,
                extensions: [
                    defaultExtensions,
                    EditorState.lineSeparator.of(detectLineSeparator(initialContent)),
                    EditorView.clipboardInputFilter.of((text, state) => text.replace(/\r\n?|\n/g, state.lineBreak)),
                    customExtensions.of(options.extensions ?? []),
                    languageConfig.of([]),
                    wordWrapConfig.of(options.wordWrap ? EditorView.lineWrapping : []),
                    indentationConfig.of(
                        indentUnit.of(
                            detectIndentation(
                                initialContent,
                                (options.language ?? findLanguageByFilename(options.filename ?? '', initialContent))
                                    ?.name,
                            ),
                        ),
                    ),
                    readOnlyConfig.of([
                        EditorState.readOnly.of(options.readOnly ?? false),
                        EditorView.editable.of(!options.readOnly),
                    ]),
                    changeListener.of([]),
                    keybindings.of([]),
                ],
            }),
            parent: ref.current,
        });
        viewRef.current = current;
        setView(current);

        return () => {
            viewRef.current = null;
            current.destroy();
        };
    }, [
        initialContent,
        customExtensions,
        languageConfig,
        wordWrapConfig,
        indentationConfig,
        readOnlyConfig,
        changeListener,
        keybindings,
    ]);

    useEffect(() => {
        onLanguageChanged?.(detectedLanguage);
    }, [detectedLanguage, onLanguageChanged]);

    useEffect(() => {
        if (!view) return;
        let cancelled = false;
        view.dispatch({
            effects: [
                languageConfig.reconfigure([]),
                indentationConfig.reconfigure(indentUnit.of(detectIndentation(view.state.sliceDoc(), language?.name))),
            ],
        });
        if (language) {
            void loadLanguageSupport(language)
                .then((support) => {
                    if (!cancelled && viewRef.current === view) {
                        view.dispatch({ effects: languageConfig.reconfigure(support) });
                    }
                })
                .catch((error) => {
                    if (!cancelled) console.error('Failed to load editor language', error);
                });
        }
        return () => {
            cancelled = true;
        };
    }, [view, language, languageConfig, indentationConfig]);

    useEffect(() => {
        view?.dispatch({
            effects: [
                wordWrapConfig.reconfigure(props.wordWrap ? EditorView.lineWrapping : []),
                readOnlyConfig.reconfigure([
                    EditorState.readOnly.of(props.readOnly ?? false),
                    EditorView.editable.of(!props.readOnly),
                ]),
                customExtensions.reconfigure(props.extensions ?? []),
            ],
        });
    }, [view, props.wordWrap, props.readOnly, props.extensions, wordWrapConfig, readOnlyConfig, customExtensions]);

    useEffect(() => {
        fetchContent?.(async () => {
            if (!viewRef.current) throw new Error('no editor session has been configured');
            return viewRef.current.state.sliceDoc();
        });
    }, [fetchContent]);

    useEffect(() => {
        if (!view) return;
        view.dispatch({
            effects: keybindings.reconfigure(
                onContentSaved
                    ? keymap.of([
                          {
                              key: 'Mod-s',
                              run() {
                                  if (!props.readOnly) onContentSaved();
                                  return true;
                              },
                          },
                      ])
                    : [],
            ),
        });
    }, [view, onContentSaved, props.readOnly, keybindings]);

    useEffect(() => {
        bindSetContent?.((next) => {
            const current = viewRef.current;
            if (!current || current.state.sliceDoc() === next) return;
            current.dispatch({ ...contentUpdate(current.state, next), annotations: isolateHistory.of('full') });
        });
    }, [bindSetContent]);

    useEffect(() => {
        if (view === undefined) return;

        view.dispatch({
            effects: changeListener.reconfigure(
                onContentChanged === undefined
                    ? []
                    : EditorView.updateListener.of((update) => {
                          if (update.docChanged) {
                              onContentChanged(update.state.sliceDoc());
                          }
                      }),
            ),
        });
    }, [view, onContentChanged, changeListener]);

    return <div ref={ref} className={props.className} style={props.style} />;
}
