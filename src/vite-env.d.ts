/// <reference types="vite/client" />

// Strongly-type the Vite-injected env vars we read in app code.
interface ImportMetaEnv {
  readonly VITE_WC_PROJECT_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
