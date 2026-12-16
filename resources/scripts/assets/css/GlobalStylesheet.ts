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

    .pyro-sidebar-anim-toggle,
    [data-pyro-subnav-routes-wrapper] > a,
    [data-pyro-subnav-routes-wrapper] > li {
        animation: pyro-sidebar-in 220ms both cubic-bezier(0.16, 1, 0.3, 1);
    }
    [data-pyro-subnav-routes-wrapper] > *:nth-child(1) { animation-delay: 0ms; }
    [data-pyro-subnav-routes-wrapper] > *:nth-child(2) { animation-delay: 20ms; }
    [data-pyro-subnav-routes-wrapper] > *:nth-child(3) { animation-delay: 40ms; }
    [data-pyro-subnav-routes-wrapper] > *:nth-child(4) { animation-delay: 60ms; }
    .pyro-sidebar-anim-toggle,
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

    @media (prefers-reduced-motion: reduce) {
        .skeleton-anim-2,
        [data-pyro-subnav-routes-wrapper] > a,
        [data-pyro-subnav-routes-wrapper] > li,
        .pyro-sidebar-anim-logo,
        .pyro-sidebar-anim-toggle,
        .pyro-sidebar-anim-footer,
        [cmdk-overlay],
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

    .pyro-mobile-nav, [cmdk-root] {
        --control-focus: rgb(255 255 255 / 60%);
    }

    [cmdk-root] input[cmdk-input]:focus-visible {
        outline: none;
    }

    [cmdk-overlay] {
        position: fixed;
        inset: 0;
        z-index: 9998;
        background: rgb(0 0 0 / 30%);
        animation: cmdk-overlay-in 160ms ease-out;

        &[data-state='closed'] {
            animation: cmdk-overlay-out 120ms ease-in forwards;
        }
    }

    [cmdk-dialog] {
        position: fixed;
        top: min(14dvh, 144px);
        inset-inline: 0;
        margin-inline: auto;
        width: min(768px, 100% - 24px);
        z-index: 9999;
        outline: none;
        transform-origin: center top;
        animation: cmdk-content-in 180ms cubic-bezier(0.16, 1, 0.3, 1);

        &[data-state='closed'] {
            animation: cmdk-content-out 120ms ease-in forwards;
        }
    }

    [cmdk-root] {
        display: flex;
        flex-direction: column;
        height: min(504px, 80dvh);
        overflow: hidden;
        border-radius: 16px;
        border: 1px solid rgb(255 255 255 / 10%);
        background: rgb(0 0 0 / 52%);
        backdrop-filter: blur(28px) saturate(140%);
        box-shadow: 0 18px 70px rgb(0 0 0 / 55%);
        font-family: Inter, system-ui, sans-serif;
        font-size: 14px;
        font-weight: 400;
        color: rgb(255 255 255 / 72%);
    }

    [cmdk-input] {
        width: 100%;
        height: 50px;
        flex-shrink: 0;
        padding: 0 16px;
        font-size: 16px;
        background: transparent;
        border: 0;
        border-bottom: 1px solid rgb(255 255 255 / 8%);
        color: #fafafa;

        &::placeholder {
            color: rgb(255 255 255 / 46%) !important;
        }
    }

    [cmdk-list] {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        overscroll-behavior: contain;
        scroll-padding-block: 4px;
        scrollbar-width: thin;
        scrollbar-color: rgb(255 255 255 / 15%) transparent;
        padding-bottom: 4px;
    }

    [cmdk-group-heading] {
        padding: 8px 15px 5px;
        color: rgb(255 255 255 / 49%);
        font-size: 13px;
        line-height: 18px;
        user-select: none;
    }

    [cmdk-item] {
        display: flex;
        align-items: center;
        gap: 8px;
        min-height: 35px;
        padding: 0 10px;
        margin-inline: 4px;
        border-radius: 10px;
        cursor: pointer;
        user-select: none;

        &[data-selected='true'] {
            background: rgb(255 255 255 / 7%);
            color: #f5f5f5;
        }

        &[data-disabled='true'] {
            color: rgb(255 255 255 / 35%);
            cursor: not-allowed;
        }

        svg {
            width: 15px;
            height: 15px;
            flex-shrink: 0;
        }

        .cmdk-item-trailing {
            margin-left: auto;
            opacity: 0.65;
        }

        .cmdk-server-copy {
            min-width: 0;
            display: flex;
            align-items: baseline;
            gap: 8px;

            > span,
            > small {
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            > small {
                flex: 1 2 auto;
                color: rgb(255 255 255 / 42%);
                font-size: 13px;
            }
        }
    }

    [cmdk-empty] {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 10px;
        height: 90px;
        color: #a1a1aa;
    }

    .cmdk-footer {
        flex-shrink: 0;
        display: flex;
        gap: 2px;
        margin-inline: 4px;
        padding-block: 4px;
        border-top: 1px solid rgb(255 255 255 / 8%);
        overflow-x: auto;
        scrollbar-width: none;

        button {
            cursor: pointer;
            height: 32px;
            padding-inline: clamp(8px, 2.5vw, 12px);
            border-radius: 10px;
            color: rgb(255 255 255 / 50%);

            &:hover, &[aria-pressed='true'] {
                color: #ededed;
                background: rgb(255 255 255 / 7%);
            }
        }
    }

    @media (pointer: coarse) {
        [cmdk-item], .cmdk-footer button {
            min-height: 44px;
        }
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
