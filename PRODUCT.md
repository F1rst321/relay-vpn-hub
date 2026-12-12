# Relay

<!-- impeccable:product-schema 1 -->

## Platform
web

Desktop Windows application with a local web renderer, not a hosted website.

## Stack
Delegated by the user: Electron, local HTML/CSS/JavaScript, sing-box for TUN routing. Deliver a Windows .exe.

## Users
Russian-speaking user who wants to import VPN services by link without knowing their protocol.

## Product Purpose
A hub for saved VPN connections with per-application exclusions. The user selects which Windows applications and explicitly entered website domains should access the internet without the VPN.

## Capabilities and Constraints
Import VPN links and subscriptions; create SOCKS5 / HTTP(S) proxy profiles; discover installed/running applications and manually add .exe paths. Apps can use the active tunnel, direct internet, or an adjustable default route. The Sites page accepts pasted HTTP(S) URLs, IDN hostnames and multiple entries, strips URL paths and routes each entered host plus all subdomains directly using domain_suffix, direct DNS rules and HTTP/TLS/QUIC sniffing. It does not discover affiliated domains automatically; unrelated service domains must be entered separately. Saving site rules restarts an active tunnel; existing connections should be reopened. User explicitly chose ordinary direct access while the VPN is off, without a kill switch.

Subscription endpoints returning an HTML browser page can be retried in Happ-compatible content-negotiation mode. Literal base64/XOR button wrappers are inspected statically without evaluating remote JavaScript, and supported happ://crypt5 or happ://add sources are resolved locally. Crypt5 interoperability uses local RSA and Noble ChaCha20-Poly1305 because Electron BoringSSL lacks the required native cipher; bundled protocol key data is functional format-compatibility data, not a user subscription secret. Direct crypt5 and the main Add VPN flow are supported; unknown variants still fail clearly. If a provider requests a missing HWID, one retry supplies a stable anonymous installation ID scoped to that provider origin, persisted through subscription-device-id. Server device limits are respected; this is not a device-limit bypass. Source URLs and compatibility metadata are kept in encrypted settings; public renderer state omits URLs. Manual refresh adds new profiles and preserves existing connections on errors. A user-authorized personal subscription may be staged in a one-use DPAPI-encrypted import file outside the repository and consumed at the next launch; credentials must never be embedded into distributable code or artifacts.

Zapret has a dedicated tab: ZIP import, official GitHub release downloads verified against published SHA-256, restricted ALT strategy parameters, YouTube WS settings and HTTPS strategy tests. User subsequently limited Zapret to YouTube and Discord: broad Game Filter / IPSet and unrelated profiles are disabled, domain filters are scoped to those services, generic STUN processing is removed. While Zapret is active, YouTube/Discord domain traffic and Discord processes bypass the VPN, with priority above per-app VPN rules. Other sites in the same browser keep their route. VPN restarts on scope transitions; fallback removes the bypass and forces both services through the selected backup.

The hub owns and stops only the processes it launches. It runs in the Windows tray. automation.autoStart independently controls opt-in Relay sign-in startup through an elevated Windows task; zapretAutoStart controls launching the last stored Zapret ALT strategy when Relay starts. The separate automation.enabled flag authorizes fallback monitoring. Opt-in automatic protection starts/updates Zapret and falls back to the selected VPN/proxy after three consecutive failed Discord checks or an unexpected owned Zapret exit. No automatic return from fallback. HTTPS checks do not prove Discord voice/UDP reliability. Domain classification is limited when a browser hides names with both private DoH and ECH.

Incoming `relay://import?url=…` links accept a percent-encoded HTTPS subscription URL and stage the import form until the user clicks “Импортировать”. Windows protocol registration uses the actual portable executable path (`PORTABLE_EXECUTABLE_FILE`, falling back to `process.execPath`); Relay does not take over `happ://`. The in-app provider page uses a separate sandboxed WebContentsView, with no provider preload, beneath a local Relay toolbar. “Добавить в Relay” fetches the original launch HTTPS source through the supported static/local decoding flow and does not change the provider’s ordinary browser page. Import does not automatically connect the VPN. The toolbar belongs to Relay; remote provider content does not.

Transfer from Happ has explicit buttons for read-only local discovery, exported JSON/text files and clipboard. Users review candidates before importing. Opaque databases cannot be silently decoded; internal localhost bridges are skipped. The older Transfer clipboard path still reports encrypted links as unsupported even though the main Add VPN/subscription flow supports supported crypt5 wrappers. No promise of universal migration from protected formats.

Informational VLESS/VMess/Trojan/Shadowsocks placeholders with loopback or unspecified addresses at port 1 are rejected. Stored placeholders are removed, their existing subscription URL is refreshed once during migration, and real profiles are preserved. A private live import check recorded 13 unique actual servers from 16 accepted configurations and three unsupported XHTTP configurations, with no VPN activated and no credentials placed in source. These counts validate that import, not reachability or working tunnels.

Actual TUN/Zapret operation requires administrator rights and valid server details for VPN/proxy. Credentials are not supplied. Driver-level routing and actual scheduled-task execution are not claimed tested by the mock lifecycle tests.

The Relay 0.1.6 planet is a local Three.js PBR model built from an editable Blender source. It uses a geographic Solar System Scope map (CC BY 4.0, attribution shipped); artist-derived normal relief is not scientific elevation data. A 2.1-second eased turn and color/light transition follows actual connection state; connecting keeps a warm target and does not imply success. OS/user reduced motion applies the final state immediately without rotation. Rendering pauses while hidden or offscreen; bundled Blender off/on PNGs provide a static approximation when WebGL is unavailable or lost. The fixed model IPC and embedded textures require no HTTP asset requests. Visual test fixtures demonstrate appearance, not an actual VPN connection.

Appearance includes three incoming-page animations (slide 320ms, depth 440ms, orbit 520ms), plus none; slide is the default. WAAPI cancels previous navigation animations, and OS/user reduced motion skips them. Animations never fabricate connection success.

## Open Decisions
VPN provider and protocol are unknown. Support common sing-box connection links first; unsupported links must produce clear errors.

## Brand Commitments
The user approved Relay Cosmos after reviewing the black-and-white cosmic preview. This replaces the earlier Liquid Glass identity: near-black space, white typography and sparse stars. A later explicit user request replaces the original silver sphere with realistic Mars inside the same two orbital paths: sand/gold with upper-left light while VPN is off, then an eased turn to red/orange with right-side light and deep shadows only after the actual connection becomes connected. Keep Windows Segoe UI, restrained neutral surfaces and readable VPN/direct routing states. Custom button colors, a light theme, denser surfaces and reduced motion remain optional user preferences. Success/error colors describe actual states and stay independent from the chosen appearance color. Historical internal Potok identifiers are not product branding.
