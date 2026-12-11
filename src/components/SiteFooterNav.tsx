/**
 * Compatibility re-export. Main's FooterNav is the canonical footer
 * navigation: it is not rendered at all while any test — mock,
 * practice or WAEC — is in progress, and returns when the test
 * ends. This path was added on the WAEC branch before FooterNav
 * landed on main; keep it pointing at the one implementation.
 */
export { default } from "./FooterNav";
