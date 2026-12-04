import { defineConfig } from 'orval'

const input = './contracts/openapi.yaml'
const out = 'src/shared/api/generated'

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
