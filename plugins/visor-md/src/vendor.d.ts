declare module 'markdown-it-deflist' { const plugin: import('markdown-it').PluginSimple; export default plugin; }
declare module 'markdown-it-emoji' { export const full: import('markdown-it').PluginSimple; }
declare module 'markdown-it-footnote' { const plugin: import('markdown-it').PluginSimple; export default plugin; }
declare module 'markdown-it-mark' { const plugin: import('markdown-it').PluginSimple; export default plugin; }
declare module 'markdown-it-sub' { const plugin: import('markdown-it').PluginSimple; export default plugin; }
declare module 'markdown-it-sup' { const plugin: import('markdown-it').PluginSimple; export default plugin; }
declare module '@vscode/markdown-it-katex' { type Plugin = import('markdown-it').PluginWithOptions<Record<string, unknown>>; const plugin: Plugin | { default: Plugin }; export default plugin; }
declare module 'virtual:export-css' { const css: string; export default css; }
