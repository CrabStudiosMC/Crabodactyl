// Modified by Crabodactyl.
import { createGlobalStyle } from 'styled-components';

export default createGlobalStyle`
    // * {
    //     min-width: 0
    // }

    html, body, #app {
        position: relative;
        height: 100%;
        width: 100%;
        overflow: hidden;
        --tw-bg-opacity: 1;
        background-color: rgb(0 0 0 / var(--tw-bg-opacity));
        font-family: "Plus Jakarta Sans", sans-serif;
        --tw-text-opacity: 1;
        color: rgb(255 255 255 / var(--tw-text-opacity));
    }

    button {
        user-select: none;
    }

    form {
        margin: 0;
    }

    textarea, select, input, button {
        outline: none;
    }

    /* Keep keyboard focus inside the control, including in clipped menus and toolbars. */
    :is(button, a[href], [role='button'], input):focus-visible,
    [tabindex='0']:not([contenteditable]):focus-visible {
        outline: 2px solid var(--control-focus, var(--color-brand));
        outline-offset: -2px;
    }

    :is(.bg-brand, [role='checkbox'][data-state='checked'], [role='switch'][data-state='checked']):focus-visible {
        --control-focus: white;
    }

    /* Radix moves focus on hover, when the row background already shows the selection. */
    [role^='menuitem'][data-highlighted]:focus-visible {
        outline: 1px solid transparent;
        outline-offset: -1px;
    }

    [role^='menuitem'][data-highlighted]:focus-visible:not(:hover) {
        outline-color: rgb(255 255 255 / 45%);
    }

    /* The inset edge covers a field's existing border without changing its size.
       Only the main input or select trigger lends focus to its containing field.
       Auxiliary buttons (e.g. next match) keep their own keyboard indicator. */
    :is(textarea, select, input:not([type='checkbox'], [type='radio'], [type='range'], [type='file'])):focus-visible,
    [data-focus-field]:has(> :is(input, button[aria-haspopup='menu']):focus-visible),
    [data-focus-field]:has(> button[aria-haspopup='menu'][aria-expanded='true']) {
        outline: 1px solid var(--control-focus, var(--color-brand));
        outline-offset: -1px;
    }

    [data-focus-field] > :is(input, button[aria-haspopup='menu']):focus-visible {
        outline: none;
    }

    input[type=number]::-webkit-outer-spin-button,
    input[type=number]::-webkit-inner-spin-button {
        -webkit-appearance: none !important;
        margin: 0;
    }

    input[type=number] {
        -moz-appearance: textfield !important;
    }

    /* Scroll Bar Style */
    ::-webkit-scrollbar {
        background: none;
        width: 10px;
        height: 16px;
    }

    ::-webkit-scrollbar-thumb {
        border: solid 0 rgb(0 0 0 / 0%);
        border-right-width: 3px;
        border-left-width: 3px;
        -webkit-border-radius: 9px 4px;
        -webkit-box-shadow: inset 0 0 0 3px hsl(0deg 0% 30%);
    }

    ::-webkit-scrollbar-track-piece {
        margin: 4px 0;
    }

    ::-webkit-scrollbar-thumb:horizontal {
        border-right-width: 0;
        border-left-width: 0;
        border-top-width: 4px;
        border-bottom-width: 4px;
        -webkit-border-radius: 4px 9px;
    }

    ::-webkit-scrollbar-corner {
        background: transparent;
    }

    @keyframes list-anim {
        0% {
            transform: translateY(-10px) scale(0.99);
            opacity: 0;
        }

        100% {
            transform: none;
            opacity: 1;
        }
    }

    .skeleton-anim-2 {
        animation: list-anim 420ms both;
        animation-timing-function: linear(0,0.01,0.04 1.6%,0.161 3.3%,0.816 9.4%,1.046,1.189 14.4%,1.231,1.254 17%,1.259,1.257 18.6%,1.236,1.194 22.3%,1.057 27%,0.999 29.4%,0.955 32.1%,0.942,0.935 34.9%,0.933,0.939 38.4%,1 47.3%,1.011,1.017 52.6%,1.016 56.4%,1 65.2%,0.996 70.2%,1.001 87.2%,1);
    }

    /* Soft staggered entrance for sidebar items. Triggers each time the sidebar
       mounts — so the dashboard→server flash is replaced by items rolling in. */
    @keyframes pyro-sidebar-in {
        0% { opacity: 0; transform: translateY(-6px); }
        100% { opacity: 1; transform: none; }
    }

    @keyframes pyro-mobile-menu-in {
        0% { opacity: 0; transform: translateY(-12px); }
        100% { opacity: 1; transform: none; }
    }

    [data-pyro-subnav-routes-wrapper] > a,
    [data-pyro-subnav-routes-wrapper] > li {
        animation: pyro-sidebar-in 220ms both cubic-bezier(0.16, 1, 0.3, 1);
    }
    [data-pyro-subnav-routes-wrapper] > *:nth-child(1) { animation-delay: 0ms; }
    [data-pyro-subnav-routes-wrapper] > *:nth-child(2) { animation-delay: 20ms; }
    [data-pyro-subnav-routes-wrapper] > *:nth-child(3) { animation-delay: 40ms; }
    [data-pyro-subnav-routes-wrapper] > *:nth-child(4) { animation-delay: 60ms; }
    [data-pyro-subnav-routes-wrapper] > *:nth-child(5) { animation-delay: 80ms; }
    [data-pyro-subnav-routes-wrapper] > *:nth-child(6) { animation-delay: 100ms; }
    [data-pyro-subnav-routes-wrapper] > *:nth-child(7) { animation-delay: 120ms; }
    [data-pyro-subnav-routes-wrapper] > *:nth-child(8) { animation-delay: 140ms; }
    [data-pyro-subnav-routes-wrapper] > *:nth-child(n+9) { animation-delay: 160ms; }

    .pyro-sidebar-anim-logo {
        animation: pyro-sidebar-in 220ms 0ms both cubic-bezier(0.16, 1, 0.3, 1);
    }
    .pyro-sidebar-anim-footer {
        animation: pyro-sidebar-in 220ms 160ms both cubic-bezier(0.16, 1, 0.3, 1);
    }

    .pyro-mobile-menu-anim {
        animation: pyro-mobile-menu-in 180ms both ease-out;
    }

    @media (prefers-reduced-motion: reduce) {
        .skeleton-anim-2,
        [data-pyro-subnav-routes-wrapper] > a,
        [data-pyro-subnav-routes-wrapper] > li,
        .pyro-sidebar-anim-logo,
        .pyro-sidebar-anim-footer,
        .pyro-mobile-menu-anim,
        [data-cmdk-overlay],
        [cmdk-dialog],
        [cmdk-root] {
            animation: none !important;
            opacity: 1;
            transform: none;
        }
    }

    /* Animated progress stripes — used for the software stepper bar. */
    @keyframes pyro-progress-stripes {
        from { background-position: 0 0; }
        to { background-position: 24px 0; }
    }
    @keyframes pyro-progress-shimmer {
        0% { transform: translateX(-100%); }
        100% { transform: translateX(200%); }
    }
    @keyframes pyro-step-pulse {
        0%, 100% { box-shadow: 0 0 0 0 rgba(var(--color-brand-rgb, 88, 132, 245), 0.55); }
        50% { box-shadow: 0 0 0 6px rgba(var(--color-brand-rgb, 88, 132, 245), 0); }
    }

    @keyframes cmdk-overlay-in {
        from { opacity: 0; }
        to { opacity: 1; }
    }
    @keyframes cmdk-overlay-out {
        from { opacity: 1; }
        to { opacity: 0; }
    }
    @keyframes cmdk-content-in {
        from { opacity: 0; transform: translateY(-8px) scale(0.96); }
        to { opacity: 1; transform: translateY(0) scale(1); }
    }
    @keyframes cmdk-content-out {
        from { opacity: 1; transform: translateY(0) scale(1); }
        to { opacity: 0; transform: translateY(-4px) scale(0.97); }
    }

    /* Radix sets data-state on the Dialog elements which cmdk wraps; use it
       for open/close transitions. The overlay div the library renders gets
       a cmdk-overlay data-attribute that we backdrop-blur on. */
    [data-cmdk-overlay] {
        position: fixed;
        inset: 0;
        z-index: 9998;
        background: rgba(0, 0, 0, 0.72);
        animation: cmdk-overlay-in 180ms ease-out;

        &[data-state='closed'] {
            animation: cmdk-overlay-out 140ms ease-in forwards;
        }
    }

    [cmdk-dialog] {
        position: fixed;
        inset: 0;
        z-index: 9999;
        display: flex;
        align-items: flex-start;
        justify-content: center;
        padding: 12vh 16px 16px;
        background: transparent;
        animation: cmdk-overlay-in 180ms ease-out;

        &[data-state='closed'] {
            animation: cmdk-overlay-out 140ms ease-in forwards;
        }
    }

    [cmdk-root] {
        width: 100%;
        max-width: 640px;
        max-height: min(620px, 76vh);
        border-radius: 14px;
        overflow: hidden;
        outline: none;
        background: #111111;
        border: 1px solid #2a2a2a;
        box-shadow: 0 24px 64px rgba(0, 0, 0, 0.58);
        display: flex;
        flex-direction: column;
        will-change: transform, opacity;
        transform-origin: center top;
        animation: cmdk-content-in 200ms cubic-bezier(0.16, 1, 0.3, 1);

        &[data-state='closed'] {
            animation: cmdk-content-out 150ms ease-in forwards;
        }
    }

    .cmdk-search {
        border-radius: 13px 13px 0 0;
        min-height: 58px;
        flex-shrink: 0;
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 0 16px;
        border-bottom: 1px solid #252525;

        > svg {
            width: 19px;
            height: 19px;
            flex-shrink: 0;
            color: #a1a1aa;
        }

        > kbd {
            flex-shrink: 0;
        }
    }

    [cmdk-input] {
        width: 100%;
        font-size: 15px;
        font-weight: 500;
        padding: 0;
        background: transparent;
        border: 0;
        color: #fafafa;
        outline: none;
        caret-color: var(--color-brand);

        &::placeholder {
            color: #71717a;
            font-weight: 400;
        }
    }

    [cmdk-list] {
        min-height: 0;
        height: min(430px, calc(var(--cmdk-list-height) + 14px));
        max-height: min(430px, calc(76vh - 104px));
        overflow: auto;
        overscroll-behavior: contain;
        padding: 7px 0;
        scroll-padding-block-start: 8px;
        scroll-padding-block-end: 8px;
        transition: height 120ms ease;
    }

    [cmdk-group-heading] {
        user-select: none;
        font-size: 11px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: #71717a;
        padding: 12px 20px 5px;
        display: flex;
        align-items: center;
    }

    [cmdk-item] {
        content-visibility: auto;
        cursor: pointer;
        min-height: 42px;
        font-size: 14px;
        font-weight: 500;
        display: flex;
        align-items: center;
        gap: 11px;
        padding: 0 12px;
        border-radius: 7px;
        margin: 2px 8px;
        user-select: none;
        color: #d4d4d8;
        transition: background 120ms ease, color 120ms ease;
        position: relative;

        &[data-selected='true'] {
            background: #242424;
            color: #ffffff;

            svg {
                color: #ffffff;
            }
        }

        &[data-disabled='true'] {
            color: #52525b;
            cursor: not-allowed;

            svg {
                color: #52525b;
            }
        }

        &:active {
            background: rgba(255, 255, 255, 0.08);
        }

        svg {
            width: 17px;
            height: 17px;
            flex-shrink: 0;
            color: #a1a1aa;
            transition: color 120ms ease;
        }

        .cmdk-item-trailing {
            width: 14px;
            height: 14px;
            margin-left: auto;
            color: #71717a;
        }

        .cmdk-server-copy {
            min-width: 0;
            display: flex;
            flex: 1;
            flex-direction: column;
            gap: 1px;

            > span,
            > small {
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            > small {
                color: #71717a;
                font-size: 11px;
                font-weight: 400;
            }
        }
    }

    [cmdk-separator] {
        height: 1px;
        margin: 7px 12px;
        background: #252525;
    }

    [cmdk-empty] {
        font-size: 13px;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 10px;
        height: 80px;
        white-space: pre-wrap;
        color: #71717a;
    }

    .cmdk-footer {
        min-height: 38px;
        flex-shrink: 0;
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 16px;
        padding: 0 14px;
        border-top: 1px solid #252525;
        color: #71717a;
        font-size: 11px;

        > span {
            display: inline-flex;
            align-items: center;
            gap: 5px;
        }
    }

    [cmdk-root] kbd {
        min-width: 24px;
        height: 22px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 0 5px;
        border: 1px solid #343434;
        border-radius: 5px;
        background: #1b1b1b;
        color: #a1a1aa;
        font-family: inherit;
        font-size: 10px;
        font-weight: 600;
        line-height: 1;
    }

    input::placeholder {
        color: #ffffff55 !important;
    }

    /* Thinner OverlayScrollbars handles to match the rest of the UI. */
    .os-theme-light,
    .os-theme-dark {
        --os-size: 6px;
        --os-padding-perpendicular: 1px;
        --os-padding-axis: 2px;
        --os-handle-border-radius: 8px;
        --os-handle-min-size: 24px;
    }
`;
