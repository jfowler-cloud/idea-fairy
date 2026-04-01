import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  server: {
    port: 3000,
    open: true,
  },
  // E2E build uses a separate entry that bypasses Cognito auth
  ...(mode === 'e2e' ? {
    resolve: {
      alias: {
        // Replace aws-amplify/auth with a stub so fetchAuthSession() returns
        // fake credentials without needing a real Cognito session.
        'aws-amplify/auth': path.resolve(__dirname, 'src/test/e2e-auth-stub.ts'),
        // Replace Bedrock SDK with a stub that returns a fake streaming response.
        '@aws-sdk/client-bedrock-runtime': path.resolve(__dirname, 'src/test/e2e-bedrock-stub.ts'),
      },
    },
    build: {
      rollupOptions: {
        input: { index: 'e2e.html' },
        output: {
          entryFileNames: 'assets/[name]-[hash].js',
        },
      },
    },
  } : {}),
}))
