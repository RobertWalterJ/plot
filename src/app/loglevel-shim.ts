// dxf-parser pulls in `loglevel`, which saves its level under the shared
// `loglevel` localStorage key. This origin is shared with other apps, so the
// build replaces it with this silent stand-in (see vite.config.ts).
const noop = () => {};
const log = { trace: noop, debug: noop, info: noop, warn: noop, error: noop, log: noop, setLevel: noop, setDefaultLevel: noop, getLevel: () => 4, enableAll: noop, disableAll: noop };
export default log;
