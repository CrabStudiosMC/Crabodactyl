// Modified by Crabodactyl.
import styled, { css } from 'styled-components';

const MainSidebar = styled.nav<{ $collapsed?: boolean }>`
    width: ${(p) => (p.$collapsed ? '76px' : '300px')};
    flex-direction: column;
    shrink: 0;
    border-radius: 8px;
    overflow-x: hidden;
    padding: ${(p) => (p.$collapsed ? '32px 16px 16px' : '32px 32px 16px')};
    margin-right: 8px;
    border-width: 1px;
    border-style: solid;
    border-color: rgba(255, 255, 255, 0.08);
    transition:
        width 200ms ease,
        padding 200ms ease;
    user-select: none;
    background: rgba(0, 0, 0, 0.6);
    position: relative;

    & > .pyro-subnav-routes-wrapper {
        display: flex;
        flex-direction: column;
        font-size: 14px;
        gap: 4px;

        & > a {
            display: flex;
            position: relative;
            padding: 8px 0;
            gap: 8px;
            font-weight: 600;
            min-height: 36px;
            -webkit-tap-highlight-color: transparent;
            user-select: none;
            user-drag: none;
            -ms-user-drag: none;
            -moz-user-drag: none;
            -webkit-user-drag: none;
            transition:
                color 150ms ease,
                fill 150ms ease;

            &.active {
                color: var(--color-brand);
                fill: var(--color-brand);
            }
        }
    }

    ${(p) =>
        p.$collapsed
            ? css`
                  & .pyro-sidebar-collapse-hide {
                      display: none !important;
                  }
                  & .pyro-sidebar-collapse-show {
                      display: flex;
                  }
                  & .pyro-sidebar-logo-link {
                      justify-content: center;
                      width: 100%;
                  }
                  & .pyro-sidebar-logo-img {
                      height: 40px;
                  }
                  & > .pyro-subnav-routes-wrapper > a {
                      justify-content: center;
                  }
                  & .pyro-sidebar-user-trigger {
                      justify-content: center;
                      width: fit-content;
                      margin-left: auto;
                      margin-right: auto;
                      padding-left: 6px;
                      padding-right: 6px;
                  }
                  & .pyro-sidebar-user-option {
                      justify-content: center;
                      padding-left: 6px;
                      padding-right: 6px;
                  }
              `
            : css`
                  & .pyro-sidebar-collapse-show {
                      display: none;
                  }
              `}
`;

export default MainSidebar;
