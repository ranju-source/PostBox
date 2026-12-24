import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { CHANNELS, type EventName, type MenuCommand } from '../shared/channels.ts';
import type { ContractApi, IpcReply, PostboxApi } from '../shared/ipc.ts';

async function call(channel: string, input: unknown): Promise<unknown> {
  const reply = (await ipcRenderer.invoke(channel, input)) as IpcReply;
  if (reply.ok) return reply.value;
  throw new Error(reply.message);
}

function listen(event: EventName, listener: (value: unknown) => void): () => void {
  const handler = (_event: unknown, value: unknown) => listener(value);
  ipcRenderer.on(event, handler);
  return () => void ipcRenderer.off(event, handler);
}

const calls = Object.fromEntries(
  Object.entries(CHANNELS).map(([group, methods]) => [
    group,
    Object.fromEntries(
      methods.map((method) => [method, (input: unknown) => call(`${group}:${method}`, input)]),
    ),
  ]),
) as unknown as ContractApi;

const { files, ...others } = calls;

const api: PostboxApi = {
  ...others,
  files: {
    pick: files.pick,
    fromDrop: (dropped) =>
      files.accept(dropped.map((file) => webUtils.getPathForFile(file)).filter((path) => path !== '')),
  },
  onMenu: (listener) => listen('menu', (command) => listener(command as MenuCommand)),
  onFlush: (listener) => listen('flush', () => listener()),
};

contextBridge.exposeInMainWorld('postbox', api);
