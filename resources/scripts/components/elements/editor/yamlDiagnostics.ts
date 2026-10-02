import type { Diagnostic } from '@codemirror/lint';
import { parseAllDocuments } from 'yaml';

export function yamlDiagnostics(content: string): Diagnostic[] {
    return parseAllDocuments(content, { prettyErrors: false }).flatMap((document) =>
        document.errors.map((error) => ({
            from: Math.min(error.pos[0], content.length),
            to: Math.min(error.pos[1], content.length),
            severity: 'error' as const,
            message: error.message,
        })),
    );
}
