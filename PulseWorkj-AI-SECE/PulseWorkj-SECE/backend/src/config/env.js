import "../../src/config/env.js";
if (!process.env.JWT_SECRET || !process.env.GEMINI_API_KEY) {
    try {
        process.loadEnvFile?.();
    } catch {
        // Ignore missing .env file when environment variables are provided externally.
    }
}
