import type { Plugin } from 'vite'
export function curriculumImportPlugin(importer?: (bytes: Uint8Array, filename: string) => Promise<unknown>): Plugin
export function importCurriculum(bytes: Uint8Array, filename: string): Promise<unknown>
