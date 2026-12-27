const frames = { autoAttach: true, waitForDebuggerOnStart: false, flatten: true, filter: [{ type: 'iframe' }] };

export function darken(contents: Electron.WebContents): void {
  const engine = contents.debugger;
  const dim = async (session?: string) => {
    await engine.sendCommand('Emulation.setAutoDarkModeOverride', { enabled: true }, session);
    await engine.sendCommand('Target.setAutoAttach', frames, session);
    if (!contents.isDestroyed()) contents.invalidate();
  };
  const follow = (_event: Electron.Event, method: string, { sessionId }: { sessionId: string }) => {
    if (method === 'Target.attachedToTarget') dim(sessionId).catch(() => undefined);
  };
  engine.attach('1.3');
  engine.on('message', follow);
  engine.once('detach', () => engine.off('message', follow));
  dim().catch(() => undefined);
}
