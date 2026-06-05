/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_API_PROXY_TARGET?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

// Injected by vite.config.ts `define`: the git short SHA of the build, set by
// scripts/deploy-crm3.sh via VITE_COMMIT ('dev' for a plain local build).
declare const __APP_COMMIT__: string;
