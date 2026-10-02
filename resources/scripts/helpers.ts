// Modified by Crabodactyl.
export const randomInt = (low: number, high: number) => Math.floor(Math.random() * (high - low) + low);

export const cleanDirectoryPath = (path: string) => path.replace(/(\/(\/*))|(^$)/g, '/');

export function fileBitsToString(mode: string, directory: boolean): string {
    const m = parseInt(mode, 8);

    let buf = '';
    'dalTLDpSugct?'.split('').forEach((c, i) => {
        if ((m & (1 << (32 - 1 - i))) !== 0) {
            buf = buf + c;
        }
    });

    if (buf.length === 0) {
        // If the file is directory, make sure it has the directory flag.
        if (directory) {
            buf = 'd';
        } else {
            buf = '-';
        }
    }

    'rwxrwxrwx'.split('').forEach((c, i) => {
        if ((m & (1 << (9 - 1 - i))) !== 0) {
            buf = buf + c;
        } else {
            buf = buf + '-';
        }
    });

    return buf;
}

/**
 * URL-encodes the segments of a path.
 * This allows to use the path as part of a URL while preserving the slashes.
 * @param path the path to encode
 */
export function encodePathSegments(path: string): string {
    return path
        .split('/')
        .map((s) => encodeURIComponent(s))
        .join('/');
}

/** Read the encoded URL directly: router parameters have already been decoded. */
export function getEditorFilename(pathname: string): string {
    const path = /^\/server\/[^/]+\/files\/(?:edit|new)(?:\/(.*))?$/.exec(pathname)?.[1] ?? '';
    return path
        .split('/')
        .map((segment) => {
            try {
                return decodeURIComponent(segment);
            } catch {
                return segment;
            }
        })
        .join('/');
}

/** Server paths use POSIX separators; a backslash is part of a filename. */
export function joinServerPath(...paths: string[]): string {
    const path = paths.filter(Boolean).join('/');
    const absolute = path.startsWith('/');
    const segments: string[] = [];
    for (const segment of path.split('/')) {
        if (segment === '' || segment === '.') continue;
        if (segment === '..' && segments.length > 0 && segments[segments.length - 1] !== '..') {
            segments.pop();
        } else if (segment !== '..' || !absolute) {
            segments.push(segment);
        }
    }
    const result = `${absolute ? '/' : ''}${segments.join('/')}` || '.';
    return path.endsWith('/') && result !== '/' ? `${result}/` : result;
}

export function dirnameServerPath(path: string): string {
    const absolute = path.startsWith('/');
    let end = -1;
    let trailingSlash = true;
    for (let i = path.length - 1; i > 0; i--) {
        if (path[i] === '/') {
            if (!trailingSlash) {
                end = i;
                break;
            }
        } else {
            trailingSlash = false;
        }
    }
    if (end < 0) return absolute ? '/' : '.';
    return absolute && end === 1 ? '//' : path.slice(0, end);
}

export function hashToPath(hash: string): string {
    return hash.length > 0 ? decodeURIComponent(hash.substr(1)) : '/';
}
