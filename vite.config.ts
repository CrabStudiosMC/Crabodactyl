// Modified by Crabodactyl.
import react from '@vitejs/plugin-react-swc';
import * as child from 'child_process';
import fs from 'fs';
import laravel from 'laravel-vite-plugin';
import million from 'million/compiler';
import { fileURLToPath } from 'node:url';
import path from 'path';
import { dirname, resolve } from 'pathe';
import { defineConfig } from 'vite';
import manifestSRI from 'vite-plugin-manifest-sri';

import packageJson from './package.json';

function getLaravelAppVersion() {
    try {
        const configPath = path.resolve(__dirname, 'config/app.php');
        const configContent = fs.readFileSync(configPath, 'utf8');

        const versionMatch = configContent.match(/'version'\s*=>\s*'(.*?)'/);

        if (versionMatch && versionMatch[1]) {
            return versionMatch[1];
        }

        // Fallback to package.json version if not found in Laravel config
        return packageJson.version;
    } catch (error) {
        console.error('Error reading Laravel config:', error);
        return packageJson.version;
    }
}

const laravelVersion = getLaravelAppVersion();

let branchName;
let commitHash;

try {
    branchName = child.execSync('git rev-parse --abbrev-ref HEAD').toString().trimEnd();
    commitHash = child.execSync('git rev-parse HEAD').toString().trimEnd();
} catch (error) {
    console.error('Error executing git command:', error);
    branchName = 'unknown';
    commitHash = 'unknown';
}

export default defineConfig({
    build: {
        // Inline assets <4 KB as data URIs to drop a handful of HTTP requests
        // from the critical path (the few SVGs in resources/scripts/assets).
        assetsInlineLimit: 4096,
        emptyOutDir: true,

        // default manifest location is in .vite/manifest.json
        // laravel looks in public/build/manifest.json
        manifest: 'manifest.json',

        outDir: 'public/build',

        rollupOptions: {
            input: path.resolve('resources/scripts/index.tsx'),
            output: {
                manualChunks(id: string) {
                    // Vite's runtime helpers — the __vitePreload module-preload
                    // helper and the CommonJS interop shim — are VIRTUAL modules
                    // that live outside node_modules. Left unassigned, Rollup can
                    // strand them inside a lazy leaf chunk: it parked
                    // __vitePreload in vendor-codemirror, so the entry and every
                    // dynamic-import() site statically imported that ~534 KB-gzip
                    // CodeMirror chunk just to reach a one-line helper — dragging
                    // the editor onto first paint (the login page included). Pin
                    // the helpers to the always-eager vendor chunk so the leaf
                    // chunks (codemirror/xterm/…) stay genuinely lazy.
                    if (id.includes('vite/preload-helper') || id.includes('commonjsHelpers')) return 'vendor';

                    if (!id.includes('node_modules')) return undefined;

                    // pnpm rewrites node_modules paths to
                    //   .../node_modules/.pnpm/<pkg>@<ver>/node_modules/<pkg>/...
                    // The previous "split on the first node_modules/ and take
                    // the first segment" strategy returned ".pnpm" for every
                    // dependency, collapsing the entire vendor graph into one
                    // ~1MB-gzipped chunk. Take the LAST node_modules/ segment
                    // (the real package name, scoped or otherwise) instead.
                    const segments = id.split('node_modules/');
                    const tail = segments[segments.length - 1] ?? '';
                    const parts = tail.split('/');
                    const pkg = parts[0]?.startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0];
                    if (!pkg) return undefined;

                    // ONLY split out genuinely leaf-shaped libraries — ones
                    // that nothing else in our vendor graph depends on. If
                    // a UI library both imports React and is imported back
                    // by another React-using lib in the catch-all, the
                    // resulting cross-chunk cycle leaves React's exports
                    // undefined when the dependent chunk evaluates, which
                    // bombs every page with
                    // "Cannot read properties of undefined (reading 'useLayoutEffect')".
                    // ES modules tolerate intra-chunk cycles via hoisting
                    // but not cross-chunk ones — so radix / headlessui /
                    // motion / overlayscrollbars / react-router / styled /
                    // easy-peasy and React itself all stay in the
                    // catch-all vendor chunk to keep their cycles internal.
                    //
                    // The libs below are safe to split because they're
                    // pure leaves (codemirror, xterm, chartjs, icons,
                    // date-fns) AND most of them are only imported by
                    // lazy-loaded routes, so isolating them keeps initial
                    // bundle size down.
                    if (
                        pkg.startsWith('@codemirror') ||
                        pkg.startsWith('@lezer') ||
                        pkg.startsWith('@replit/codemirror')
                    )
                        return 'vendor-codemirror';
                    if (pkg.startsWith('@xterm')) return 'vendor-xterm';
                    if (pkg === 'date-fns' || pkg === '@date-fns/tz') return 'vendor-datefns';
                    if (pkg === '@gravity-ui/icons') return 'vendor-icons';

                    // Exact route-only leaves. Keep this an allowlist: broad
                    // per-package splitting recreated the React cross-chunk
                    // cycles described above. These packages are imported only
                    // behind lazy account/server screens, so moving them out of
                    // the catch-all prevents the entry from downloading them.
                    if (pkg === 'formik' || pkg === 'yup') return 'vendor-forms';
                    if (pkg === 'qrcode.react') return 'vendor-account-security';
                    if (pkg === 'cronstrue') return 'vendor-schedules';
                    if (pkg === 'prettier') return 'vendor-prettier';
                    if (pkg === 'yaml' || pkg === 'smol-toml') return 'vendor-file-formats';
                    if (pkg.startsWith('d3-') || pkg === 'internmap') return 'vendor-dither';

                    // Everything else funnels into a single shared vendor chunk
                    // — better than ~250 tiny per-package chunks under HTTP/1.
                    return 'vendor';
                },
            },
        },
    },

    define: {
        'import.meta.env.VITE_PYRODACTYL_VERSION': JSON.stringify(laravelVersion),
        'import.meta.env.VITE_COMMIT_HASH': JSON.stringify(commitHash),
        'import.meta.env.VITE_BRANCH_NAME': JSON.stringify(branchName),
        'import.meta.env.VITE_PYRODACTYL_BUILD_NUMBER': JSON.stringify(packageJson.buildNumber),
        'process.env': {},
        'process.platform': null,
        'process.version': null,
        'process.versions': null,
    },

    plugins: [
        laravel('resources/scripts/index.tsx'),
        manifestSRI(),
        million.vite({
            auto: {
                // Skip optimization on tiny components — the threshold gates
                // Million's compiler on JSX complexity (0.05 ≈ "meaningful
                // render cost"). 0.01 wrapped near every component and added
                // bundle bytes without a perceivable runtime win.
                threshold: 0.05,
            },
            filter: {
                // Dither Kit composes raw SVG children dynamically. Million's block
                // transform creates those nodes in the HTML namespace, which makes
                // React warn about valid SVG tags such as <g> on every chart render.
                exclude: ['node_modules/**/*.{jsx,tsx,ts,js,mjs,cjs}', /[\\/]components[\\/]dither-kit[\\/]/],
            },
            telemetry: false,
        }),
        react({
            plugins: [
                [
                    '@swc/plugin-styled-components',
                    {
                        pure: true,
                        namespace: 'pyrodactyl',
                    },
                ],
            ],
        }),
    ],

    resolve: {
        dedupe: ['react', 'react-dom', 'react/jsx-runtime'],
        alias: {
            '@': resolve(dirname(fileURLToPath(import.meta.url)), 'resources', 'scripts'),
            '@dither': resolve(dirname(fileURLToPath(import.meta.url)), 'components', 'dither-kit'),
            '@definitions': resolve(
                dirname(fileURLToPath(import.meta.url)),
                'resources',
                'scripts',
                'api',
                'definitions',
            ),
            '@feature': resolve(
                dirname(fileURLToPath(import.meta.url)),
                'resources',
                'scripts',
                'components',
                'server',
                'features',
            ),
        },
    },

    server: {
        warmup: {
            clientFiles: [
                'resources/scripts/index.tsx',
                'resources/scripts/routers/DashboardRouter.tsx',
                'resources/scripts/components/dashboard/DashboardContainer.tsx',
                'resources/scripts/routers/ServerRouter.tsx',
            ],
        },
    },
});
