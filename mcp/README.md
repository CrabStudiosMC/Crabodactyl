# Crabodactyl MCP

Copy the endpoint from **API Keys** and add it to your agent as a **Streamable HTTP** server. Use the panel’s HTTPS URL ending in `/mcp` and supply a personal API key in the `Authorization` header as a bearer token. Store the key in the agent’s secret settings. Use a dedicated key so you can revoke it independently.

The panel checks the caller on each request. Tools operate on owned and shared servers through the client API. The default tool set includes file writes, console commands, account changes and key management. Review destructive tool calls before approving them.

## Network access

Agents only need to reach the panel. The panel needs HTTP and WebSocket access to Elytra on the configured internal node address, falling back to the regular address. Set `APP_URL` to the public panel origin. Forward `/mcp` and `/mcp/transfers/*` through any external reverse proxy, preserve the authorisation header and disable caching and request logging for transfer URLs.

File and backup downloads and multipart uploads use private, single-use panel links. Anyone with the link can make that transfer for two minutes without a key. Keep links private. A restart invalidates pending links. If you run multiple replicas, send each transfer to the same worker that issued it. Request a fresh link after an interrupted transfer. Multipart requests are limited to 100 MiB including overhead, subject to lower proxy and node limits.

## Installation

The stock panel image includes the worker and Nginx configuration. Custom Nginx sites need the include from `mcp/nginx-location.conf` in their public server block.

For a manual install, run `bun --no-env-file mcp/dist/crabodactyl-mcp.js` under a process supervisor as the web user. Include `mcp/nginx-api.conf` inside Nginx’s HTTP block and `mcp/nginx-location.conf` in the panel server block. Adjust the PHP-FPM address and application root to your installation. Keep the worker on loopback and the internal API socket accessible only to local services. The release archive includes the bundle. To build from source, run `bun install --frozen-lockfile --ignore-scripts` and `bun run build` inside `mcp/`.

Optional worker environment variables are `MCP_READ_ONLY=true` to remove write tools and `MCP_ALLOWED_SERVERS` for a comma-separated list of server UUIDs or short IDs. These settings only affect MCP. The key retains its ordinary client API permissions.
