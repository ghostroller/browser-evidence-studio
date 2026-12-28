import { createServer } from 'node:net';
import { randomUUID } from 'node:crypto';

const [key, portText] = process.argv.slice(2);
const port = Number(portText);
if (!/^[a-f0-9]{64}$/.test(key || '') || !Number.isInteger(port) || port < 1024 || port > 65535)
  process.exit(2);
/** @typedef {{token:string, mode:'read'|'write', sockets:Set<import('node:net').Socket>}} LeaseGroup */
/** @type {Map<string, LeaseGroup>} */
const groups = new Map();
/** @type {ReturnType<typeof setTimeout> | undefined} */
let idleTimer;
const server = createServer((socket) => {
  clearTimeout(idleTimer);
  let buffer = '',
    admitted = false;
  /** @type {LeaseGroup | undefined} */
  let group;
  const timeout = setTimeout(() => socket.destroy(), 2000);
  socket.on('error', () => {});
  socket.on('data', (bytes) => {
    if (admitted) {
      socket.destroy();
      return;
    }
    buffer += bytes.toString('utf8');
    if (buffer.length > 4096) {
      socket.destroy();
      return;
    }
    if (!buffer.includes('\n')) return;
    clearTimeout(timeout);
    /** @type {unknown} */
    let request;
    try {
      request = JSON.parse(buffer.slice(0, buffer.indexOf('\n')));
    } catch {
      socket.destroy();
      return;
    }
    if (
      typeof request !== 'object' ||
      request === null ||
      !('key' in request) ||
      request.key !== key ||
      !('mode' in request) ||
      (request.mode !== 'read' && request.mode !== 'write')
    ) {
      socket.destroy();
      return;
    }
    if ('join' in request && request.join) {
      if (typeof request.join !== 'string') {
        socket.destroy();
        return;
      }
      group = groups.get(request.join);
      if (!group || (group.mode !== 'write' && request.mode === 'write')) {
        socket.end(
          JSON.stringify({ error: 'The inherited checkout lease is no longer active.' }) + '\n',
        );
        return;
      }
    } else {
      if (
        [...groups.values()].some((item) => item.mode === 'write') ||
        (request.mode === 'write' && groups.size)
      ) {
        socket.end(
          JSON.stringify({
            error:
              'This checkout has an active build or runtime. Use another worktree or close its owned processes first.',
          }) + '\n',
        );
        return;
      }
      group = { token: randomUUID(), mode: request.mode, sockets: new Set() };
      groups.set(group.token, group);
    }
    admitted = true;
    group.sockets.add(socket);
    socket.write(JSON.stringify({ key, mode: group.mode, token: group.token }) + '\n');
  });
  socket.once('close', () => {
    clearTimeout(timeout);
    if (admitted && group) {
      group.sockets.delete(socket);
      if (!group.sockets.size) groups.delete(group.token);
    }
    if (!groups.size) idleTimer = setTimeout(() => server.close(), 500);
  });
});
server.on('error', (error) => {
  if (!('code' in error) || error.code !== 'EADDRINUSE')
    process.stderr.write('Checkout lease coordinator could not listen.\n');
  process.exitCode = 1;
});
server.listen(port, '127.0.0.1', () => {
  idleTimer = setTimeout(() => {
    if (!groups.size) server.close();
  }, 3000);
});
