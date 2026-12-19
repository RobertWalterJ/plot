/**
 * Version and build details for the About panel. Vite fills the constants at build time
 * (vite.config.ts); tests and tools that run the source directly get the fallbacks.
 */
declare const __PLOT_VERSION__: string | undefined;
declare const __PLOT_BUILD_DATE__: string | undefined;
declare const __PLOT_COMMIT__: string | undefined;

export interface BuildInfo { version: string; buildDate: string; commit: string }

export const BUILD_INFO: BuildInfo = {
  version: typeof __PLOT_VERSION__ === 'string' ? __PLOT_VERSION__ : 'development',
  buildDate: typeof __PLOT_BUILD_DATE__ === 'string' ? __PLOT_BUILD_DATE__ : 'not built',
  commit: typeof __PLOT_COMMIT__ === 'string' ? __PLOT_COMMIT__ : 'local',
};

/** Source repository, for the source code, issues and the licence. */
export const SOURCE_URL = 'https://github.com/RobertWalterJ/plot';
