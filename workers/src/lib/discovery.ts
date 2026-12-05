import { SUPPORTED_PROTOCOL_VERSIONS } from '@modelcontextprotocol/sdk/types.js'
import { SERVER_INFO } from './mcp'

// MCP Server Cards (SEP-2127). Paths, media types and headers follow docs/discovery.md in
// https://github.com/modelcontextprotocol/experimental-ext-server-card.
const SERVER_CARD_PATH = '/mcp/server-card'

// Public metadata, so any origin may read it.
const CORS_HEADERS = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Methods': 'GET',
	'Access-Control-Allow-Headers': 'Content-Type, If-None-Match',
	'Access-Control-Expose-Headers': 'ETag'
}

const DOCUMENTS: Record<string, { type: string; body: (url: URL) => unknown }> = {
	'/.well-known/ai-catalog.json': {
		type: 'application/ai-catalog+json',
		body: ({ origin, hostname }) => ({
			specVersion: '1.0',
			entries: [
				{
					identifier: `urn:air:${hostname}:mcp:${SERVER_INFO.name}`,
					type: 'application/mcp-server-card+json',
					url: `${origin}${SERVER_CARD_PATH}`
				}
			]
		})
	},
	[SERVER_CARD_PATH]: {
		type: 'application/mcp-server-card+json',
		body: ({ origin, hostname }) => ({
			$schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
			// Card names are reverse-DNS, so spotify-organiser.pages.dev serves dev.pages.spotify-organiser/spotify-organiser.
			name: `${hostname.split('.').reverse().join('.')}/${SERVER_INFO.name}`,
			version: SERVER_INFO.version,
			title: 'Spotify Organiser',
			description:
				'Tidy Spotify playlists, manage your library, control playback and find the tracks you skip most.',
			websiteUrl: origin,
			repository: { url: 'https://github.com/hyldmo/spotify-organizer', source: 'github', subfolder: 'workers' },
			icons: [{ src: `${origin}/static/favicon.png`, mimeType: 'image/png', sizes: ['180x180'] }],
			remotes: [
				{
					type: 'streamable-http',
					url: `${origin}/mcp`,
					supportedProtocolVersions: SUPPORTED_PROTOCOL_VERSIONS
				}
			]
		})
	}
}

/** Answers the public discovery paths, and returns undefined for every other path. */
export function serveDiscovery(request: Request): Promise<Response> | undefined {
	const url = new URL(request.url)
	const document = DOCUMENTS[url.pathname]
	return document ? respond(request, document.type, document.body(url)) : undefined
}

async function respond(request: Request, type: string, body: unknown) {
	if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS })
	if (request.method !== 'GET' && request.method !== 'HEAD') {
		return new Response(null, { status: 405, headers: { ...CORS_HEADERS, Allow: 'GET, HEAD, OPTIONS' } })
	}
	const json = JSON.stringify(body)
	const digest = new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(json)))
	const etag = `"${Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')}"`
	// Fresh for an hour, then clients revalidate with the ETag.
	const headers = { ...CORS_HEADERS, 'Cache-Control': 'public, max-age=3600', ETag: etag }
	const ifNoneMatch = request.headers.get('If-None-Match')?.split(',')
	if (ifNoneMatch?.some(tag => ['*', etag].includes(tag.trim().replace(/^W\//, '')))) {
		return new Response(null, { status: 304, headers })
	}
	return new Response(request.method === 'HEAD' ? null : json, { headers: { ...headers, 'Content-Type': type } })
}
