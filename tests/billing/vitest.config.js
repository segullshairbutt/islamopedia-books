import { defineConfig } from "vitest/config";

// A fixed time zone, because the date filters use local days.
process.env.TZ = "Asia/Karachi";

export default defineConfig({
    server: { fs: { allow: ["../.."] } },
    test: { restoreMocks: true, unstubGlobals: true },
});
