/**
 * Next.js instrumentation hook — boots the trading engine singleton when the
 * server starts so scanning begins without waiting for the first request.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { getEngine } = await import("./lib/engine");
    getEngine();
  }
}
