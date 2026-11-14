import type { FileSearchResult } from '@/api/server/files/searchFiles';

export interface FileSearchTreeRow {
    path: string;
    name: string;
    depth: number;
    isFile: boolean;
    match?: FileSearchResult;
    ancestorHasNext: boolean[];
    isLast: boolean;
}

interface TreeNode {
    path: string;
    name: string;
    isFile: boolean;
    match?: FileSearchResult;
    children: Map<string, TreeNode>;
}

export function buildFileSearchTree(results: FileSearchResult[], root: string): FileSearchTreeRow[] {
    const rootSegments = root.split('/').filter(Boolean);
    const rootPath = `/${rootSegments.join('/')}`;
    const tree: TreeNode = {
        path: rootPath,
        name: rootPath,
        isFile: false,
        children: new Map(),
    };
    let hasMatches = false;

    for (const result of results) {
        const segments = result.path.split('/').filter(Boolean);
        if (!rootSegments.every((segment, index) => segments[index] === segment)) continue;

        let node = tree;
        for (const name of segments.slice(rootSegments.length)) {
            let child = node.children.get(name);
            if (!child) {
                child = {
                    path: `${node.path === '/' ? '' : node.path}/${name}`,
                    name,
                    isFile: false,
                    children: new Map(),
                };
                node.children.set(name, child);
            }
            node = child;
        }
        node.isFile = result.is_file;
        node.match = result;
        hasMatches = true;
    }

    if (!hasMatches) return [];

    // Compact only structural directories, leaving actual matches and the root visible.
    const compact = (node: TreeNode): void => {
        for (const child of node.children.values()) compact(child);
        if (node === tree) return;

        while (!node.isFile && !node.match && node.children.size === 1) {
            const child = node.children.values().next().value!;
            if (child.isFile || child.match) break;
            node.name += `/${child.name}`;
            node.path = child.path;
            node.children = child.children;
        }
    };
    compact(tree);

    const rows: FileSearchTreeRow[] = [];
    const flatten = (node: TreeNode, depth: number, isLast: boolean, ancestorHasNext: boolean[]): void => {
        rows.push({
            path: node.path,
            name: node.name,
            depth,
            isFile: node.isFile,
            match: node.match,
            isLast,
            ancestorHasNext,
        });
        const children = [...node.children.values()].sort(
            (a, b) => Number(a.isFile) - Number(b.isFile) || a.name.localeCompare(b.name),
        );
        children.forEach((child, index) => {
            flatten(child, depth + 1, index === children.length - 1, depth === 0 ? [] : [...ancestorHasNext, !isLast]);
        });
    };
    flatten(tree, 0, true, []);

    return rows;
}
