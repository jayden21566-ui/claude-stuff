import { getEngine } from "@/lib/engine";
import { eventBus } from "@/lib/events";

export const dynamic = "force-dynamic";

/** Server-Sent Events feed: relays engine events to the dashboard. */
export async function GET() {
  getEngine(); // ensure the engine loop is running

  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | null = null;
  let ping: NodeJS.Timeout | null = null;

  const stream = new ReadableStream({
    start(controller) {
      const send = (event: string, data: unknown) => {
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
          );
        } catch {
          // Stream already closed by the client.
        }
      };
      send("hello", { connectedAt: Date.now() });
      unsubscribe = eventBus.subscribe((e) => send(e.type, e.payload));
      ping = setInterval(() => send("ping", Date.now()), 15_000);
    },
    cancel() {
      unsubscribe?.();
      if (ping) clearInterval(ping);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
