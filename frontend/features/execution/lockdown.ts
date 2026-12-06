/**
 * A Python script can reach its worker's JavaScript scope through Pyodide's `js` module. The scripts may
 * come from an imported project or from the assistant, so once the interpreter has loaded, the ways that
 * scope could reach the network, this app's API or the browser's storage are removed. Every run gets a new
 * worker, so nothing needs to be restored.
 */
export const BLOCKED = ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'WebTransport', 'EventSource', 'RTCPeerConnection',
  'BroadcastChannel', 'Worker', 'SharedWorker', 'importScripts', 'indexedDB', 'caches', 'cookieStore']
export const BLOCKED_NAVIGATOR = ['sendBeacon', 'storage', 'serviceWorker']

/** Remove `names` from an object and its prototypes. Throws if one stays reachable, so no script runs half-isolated. */
export function lockdown(scope: object, names: string[] = BLOCKED): void {
  for (const name of names) {
    if (!(name in scope)) continue
    for (let target: object | null = scope; target && target !== Object.prototype; target = Object.getPrototypeOf(target)) {
      if (Object.prototype.hasOwnProperty.call(target, name)) Reflect.deleteProperty(target, name)
    }
    if (name in scope) Reflect.defineProperty(scope, name, { value: undefined, writable: false, configurable: false })
    if ((scope as Record<string, unknown>)[name] !== undefined) throw new Error(`Could not isolate the Python interpreter (${name} is still available)`)
  }
}
