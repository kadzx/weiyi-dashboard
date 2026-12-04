/// <reference types="vite/client" />

declare module '*.vue' {
  const component: import('vue').Component
  export default component
}

interface Window {
  electronAPI: import('../../shared/ipc-channels').DesktopApi
}
