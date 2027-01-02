import { createServer } from 'node:http';
import { once } from 'node:events';
import next from 'next';

export async function startPortal(port) {
  const app = next({ dev: false, hostname: '127.0.0.1', port });
  await app.prepare();
  const server = createServer(app.getRequestHandler());
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  return {
    address: 'http://127.0.0.1:' + port + '/',
    async close() {
      await new Promise(resolve => server.close(resolve));
      await app.close();
    },
  };
}
