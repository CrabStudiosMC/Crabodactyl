# Crabodactyl MCP

Copy the HTTPS endpoint ending in `/mcp` from **API Credentials** and add it to your agent as a **Streamable HTTP** server.

- **OAuth** — choose dynamic client registration (DCR) in clients such as ChatGPT. Leave the client ID and secret blank. Sign in to the panel and check the return address before approving. Use **Revoke access** under **API Credentials** to disconnect a client. OAuth clients can manage servers but cannot change account security or manage API and SSH keys.
- **Personal API key** — supply a dedicated key as a bearer token in the `Authorization` header. Store the key in the agent’s secret settings. This option also enables the account security and key management tools.

The panel checks the caller on each request. Tools operate on owned and shared servers through the client API. Review destructive tool calls before approving them.

### OAuth clients

Discover the server through the `WWW-Authenticate` challenge. Register exact HTTPS or local loopback redirect URIs. Use the authorisation code flow with S256 PKCE, the `mcp` scope and the advertised `resource` on authorisation, token exchange and refresh. The token endpoint accepts public clients and client secrets via Basic authentication or form data. Access tokens last one hour. Save the new refresh token after each refresh. Reusing an older token revokes the connection. Connections expire after 30 days without refresh.

## Network access

Agents only need to reach the panel. The panel needs HTTP and WebSocket access to Elytra on the configured internal node address, falling back to the regular address. Set `APP_URL` to the public panel origin. Forward `/.well-known/oauth-*`, `/oauth/*`, `/mcp` and `/mcp/transfers/*` through any external reverse proxy, preserve the authorisation header and disable caching and request logging for transfer URLs.

File and backup downloads and multipart uploads use private, single-use panel links. Anyone with the link can make that transfer for two minutes without a key. Keep links private. A restart invalidates pending links. If you run multiple replicas, send each transfer to the same worker that issued it. Request a fresh link after an interrupted transfer. Multipart requests are limited to 100 MiB including overhead, subject to lower proxy and node limits.

## Installation

Run the panel migrations when upgrading. The stock panel image includes the worker and Nginx configuration. Custom Nginx sites need the include from `mcp/nginx-location.conf` in their public server block.

For a manual install, run `bun --no-env-file mcp/dist/crabodactyl-mcp.js` under a process supervisor as the web user. Include `mcp/nginx-api.conf` inside Nginx’s HTTP block and `mcp/nginx-location.conf` in the panel server block. Adjust the PHP-FPM address and application root to your installation. Keep the worker on loopback and the internal API socket accessible only to local services. The release archive includes the bundle. To build from source, run `bun install --frozen-lockfile --ignore-scripts` and `bun run build` inside `mcp/`.

Optional worker environment variables are `MCP_READ_ONLY=true` to remove write tools and `MCP_ALLOWED_SERVERS` for a comma-separated list of server UUIDs or short IDs. These settings only affect MCP. The key retains its ordinary client API permissions.
