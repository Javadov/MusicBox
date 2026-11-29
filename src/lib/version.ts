/** Den här telefonens appversion (commit på Vercel, se vite.config.ts). */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'test'
