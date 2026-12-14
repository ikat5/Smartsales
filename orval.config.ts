import { defineConfig, defineTransformer } from 'orval'

const input = './contracts/openapi.yaml'
const out = 'src/shared/api/generated'
const backendOut = `${out}/backend`

/** The backend spec lists full paths (/api/v1/...), but http() already adds env.apiBaseUrl. */
const stripApiPrefix = defineTransformer((spec) => ({
  ...spec,
  paths: Object.fromEntries(
    Object.entries(spec.paths ?? {}).map(([path, item]) => [path.replace(/^\/api\/v1/, ''), item]),
  ),
}))

export default defineConfig({
  client: {
    input,
    output: {
      mode: 'tags-split',
      target: `${out}/endpoints`,
      schemas: `${out}/model`,
      client: 'react-query',
      headers: true,
      urlEncodeParameters: true,
      httpClient: 'fetch',
      clean: [`${out}/endpoints`, `${out}/model`],
      mock: { generators: [{ type: 'msw', baseUrl: '*/api/v1', delay: false }] },
      override: {
        mutator: { path: 'src/shared/api/http.ts', name: 'http' },
        fetch: { includeHttpResponseReturnType: false },
        query: { signal: true },
      },
    },
  },
  // Backend (FastAPI) contract, the source of truth. Features move to it one at a time.
  backend: {
    input: { target: './contracts/openapi.json', override: { transformer: stripApiPrefix } },
    output: {
      mode: 'tags-split',
      target: `${backendOut}/endpoints`,
      schemas: `${backendOut}/model`,
      client: 'react-query',
      // http() sets If-Match from the stored ETag, so header parameters are left out.
      headers: false,
      urlEncodeParameters: true,
      httpClient: 'fetch',
      clean: [`${backendOut}/endpoints`, `${backendOut}/model`],
      mock: { generators: [{ type: 'msw', baseUrl: '*/api/v1', delay: false }] },
      override: {
        mutator: { path: 'src/shared/api/http.ts', name: 'http' },
        fetch: { includeHttpResponseReturnType: false },
        query: { signal: true },
      },
    },
  },
  zod: {
    input,
    output: {
      mode: 'tags-split',
      target: `${out}/zod`,
      client: 'zod',
      fileExtension: '.zod.ts',
      clean: [`${out}/zod`],
    },
  },
})
