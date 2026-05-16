// Modified by Crabodactyl.
// Flash messages are now surfaced as sonner toasts globally via the
// flash store (see state/flashes.ts). This component stays around as a
// no-op so the dozens of existing <FlashMessageRender byKey="..." />
// call sites keep compiling — they just don't render anything.
const FlashMessageRender = (_: { byKey?: string }) => null;

export default FlashMessageRender;
