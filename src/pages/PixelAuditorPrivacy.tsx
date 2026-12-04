/**
 * Legacy shim — the Pixel Auditor privacy policy is no longer a
 * hand-written page. It is rendered from the extension's console
 * record by ExtensionPrivacy at /privacy/:slug (the App route for
 * /privacy/pixel-auditor now resolves through that pattern). This
 * file remains only so older references to its path resolve to the
 * same page component.
 */
export { default } from './ExtensionPrivacy';
