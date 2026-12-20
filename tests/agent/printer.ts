import { EventEmitter, once } from "node:events";
import { createServer, type AddressInfo, type Socket } from "node:net";

export const SAMPLE = 'root = Card([Text("Test receipt")])';

export async function fakePrinter() {
  const events = new EventEmitter();
  const jobs: Buffer[] = [];
  const sockets = new Set<Socket>();
  let connections = 0;
  const server = createServer((socket) => {
    connections++;
    sockets.add(socket);
    const chunks: Buffer[] = [];
    socket.on("data", (chunk) => chunks.push(chunk));
    socket.on("error", () => socket.destroy());
    socket.on("close", () => sockets.delete(socket));
    socket.on("end", () => {
      jobs.push(Buffer.concat(chunks));
      events.emit("job");
      socket.end();
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    uri: `tcp://127.0.0.1:${(server.address() as AddressInfo).port}`,
    jobs,
    get connections() {
      return connections;
    },
    nextJob: () => once(events, "job"),
    close: () =>
      new Promise<void>((resolve, reject) => {
        for (const socket of sockets) socket.destroy();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
