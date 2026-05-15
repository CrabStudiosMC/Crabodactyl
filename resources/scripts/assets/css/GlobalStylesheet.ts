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

    textarea, select, input, button, button:focus, button:focus-visible {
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
            transform: translateY(-22px) scale(0.98);
            opacity: 0;
        }

        100% {
            transform: none;
            opacity: 1;
        }
    }

    .skeleton-anim-2 {
        animation: list-anim 1.5s both;
        animation-timing-function: linear(0,0.01,0.04 1.6%,0.161 3.3%,0.816 9.4%,1.046,1.189 14.4%,1.231,1.254 17%,1.259,1.257 18.6%,1.236,1.194 22.3%,1.057 27%,0.999 29.4%,0.955 32.1%,0.942,0.935 34.9%,0.933,0.939 38.4%,1 47.3%,1.011,1.017 52.6%,1.016 56.4%,1 65.2%,0.996 70.2%,1.001 87.2%,1);
        will-change: transform;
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
        animation: pyro-sidebar-in 320ms both;
        animation-timing-function: linear(0,0.01,0.04 1.6%,0.161 3.3%,0.816 9.4%,1.046,1.189 14.4%,1.231,1.254 17%,1.259,1.257 18.6%,1.236,1.194 22.3%,1.057 27%,0.999 29.4%,0.955 32.1%,0.942,0.935 34.9%,0.933,0.939 38.4%,1 47.3%,1.011,1.017 52.6%,1.016 56.4%,1 65.2%,0.996 70.2%,1.001 87.2%,1);
        will-change: transform, opacity;
    }
    [data-pyro-subnav-routes-wrapper] > *:nth-child(1) { animation-delay: 40ms; }
    [data-pyro-subnav-routes-wrapper] > *:nth-child(2) { animation-delay: 60ms; }
    [data-pyro-subnav-routes-wrapper] > *:nth-child(3) { animation-delay: 80ms; }
    [data-pyro-subnav-routes-wrapper] > *:nth-child(4) { animation-delay: 100ms; }
    [data-pyro-subnav-routes-wrapper] > *:nth-child(5) { animation-delay: 120ms; }
    [data-pyro-subnav-routes-wrapper] > *:nth-child(6) { animation-delay: 140ms; }
    [data-pyro-subnav-routes-wrapper] > *:nth-child(7) { animation-delay: 160ms; }
    [data-pyro-subnav-routes-wrapper] > *:nth-child(8) { animation-delay: 180ms; }
    [data-pyro-subnav-routes-wrapper] > *:nth-child(9) { animation-delay: 200ms; }
    [data-pyro-subnav-routes-wrapper] > *:nth-child(10) { animation-delay: 220ms; }
    [data-pyro-subnav-routes-wrapper] > *:nth-child(11) { animation-delay: 240ms; }
    [data-pyro-subnav-routes-wrapper] > *:nth-child(12) { animation-delay: 260ms; }
    [data-pyro-subnav-routes-wrapper] > *:nth-child(13) { animation-delay: 280ms; }
    [data-pyro-subnav-routes-wrapper] > *:nth-child(14) { animation-delay: 300ms; }

    .pyro-sidebar-anim-logo {
        animation: pyro-sidebar-in 320ms 0ms both;
        animation-timing-function: linear(0,0.01,0.04 1.6%,0.161 3.3%,0.816 9.4%,1.046,1.189 14.4%,1.231,1.254 17%,1.259,1.257 18.6%,1.236,1.194 22.3%,1.057 27%,0.999 29.4%,0.955 32.1%,0.942,0.935 34.9%,0.933,0.939 38.4%,1 47.3%,1.011,1.017 52.6%,1.016 56.4%,1 65.2%,0.996 70.2%,1.001 87.2%,1);
    }
    .pyro-sidebar-anim-footer {
        animation: pyro-sidebar-in 320ms 320ms both;
        animation-timing-function: linear(0,0.01,0.04 1.6%,0.161 3.3%,0.816 9.4%,1.046,1.189 14.4%,1.231,1.254 17%,1.259,1.257 18.6%,1.236,1.194 22.3%,1.057 27%,0.999 29.4%,0.955 32.1%,0.942,0.935 34.9%,0.933,0.939 38.4%,1 47.3%,1.011,1.017 52.6%,1.016 56.4%,1 65.2%,0.996 70.2%,1.001 87.2%,1);
    }

    [cmdk-dialog] {
        position: fixed;
        width: 100%;
        height: 100%;
        inset: 0;
        z-index: 9999;
        display: flex;
        align-items: flex-start;
        -webkit-box-pack: center;
        justify-content: center;
        padding: calc(13vh - -0.19px) 16px 16px;
        background: #00000055;
    }

    [cmdk-root] {
        max-width: 640px;
        width: 100%;
        border-radius: 16px;
        overflow: hidden;
        padding: 0;
        outline: none;
        background: radial-gradient(124.75% 124.75% at 50.01% -10.55%, rgba(46, 46, 46, 0.3) 0%, rgb(26, 26, 26, 0.2) 100%);
        backdrop-filter: blur(20px);
        box-shadow: rgba(0, 0, 0, 0.5) 0px 16px 70px;
        position: relative;
        display: flex;
        flex-direction: column;
        flex-shrink: 1;
        -webkit-box-flex: 1;
        flex-grow: 1;
        min-width: min-content;
        will-change: transform;
        transform-origin: center center;
    }

    [cmdk-input] {
        border: none;
        width: 100%;
        font-size: 18px;
        font-weight: bold;
        padding: 20px;
        outline: none;
        background: transparent;
        border-bottom: 1px solid #3a3a3a44;
        color: #eee;
        border-radius: 0;
        caret-color: var(--color-brand);
        margin: 0;

        &::placeholder {
            color: #444;
        }
    }

    [cmdk-item] {
        content-visibility: auto;
        font-weight: bold;
        cursor: pointer;
        height: 48px;
        font-size: 14px;
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 0 16px;
        border-radius: 12px;
        user-select: none;
        will-change: background, color;
        transition: all 150ms ease;
        transition-property: none;
        position: relative;
        margin-left: 8px;
        margin-right: 8px;

        &[data-selected='true'] {
            background: #3a3a3add;
            box-shadow: rgba(0, 0, 0, 0.1) 0px 4px 12px;

            svg {
                color: #fff;
            }

            /* &:after {
                content: '';
                position: absolute;
                left: 0;
                z-index: 123;
                width: 3px;
                height: 100%;
                background: var(--color-brand);
            } */
        }

        &[data-disabled='true'] {
            color: #444;
            cursor: not-allowed;
        }

        &[data-disabled='true'] svg {
            color: #444;
        }

        &:active {
            transition-property: background;
            background: #3a3a3add;
        }

        svg {
            width: 16px;
            height: 16px;
            color: #ddd;
        }
    }

    [cmdk-list] {
        height: min(300px, var(--cmdk-list-height));
        max-height: 400px;
        overflow: auto;
        overscroll-behavior: contain;
        transition: 100ms ease;
        transition-property: height;
    }

    [cmdk-list] {
        scroll-padding-block-start: 8px;
        scroll-padding-block-end: 8px;
    }

    [cmdk-group-heading] {
        user-select: none;
        font-size: 12px;
        color: var(--gray11);
        padding: 0 16px;
        margin-top: 8px;
        margin-bottom: 4px;
        display: flex;
        align-items: center;
    }

    [cmdk-empty] {
        font-size: 14px;
        display: flex;
        align-items: center;
        justify-content: center;
        height: 64px;
        white-space: pre-wrap;
        color: var(--gray11);
    }

    input::placeholder {
        color: #ffffff55 !important;
    }
`;
