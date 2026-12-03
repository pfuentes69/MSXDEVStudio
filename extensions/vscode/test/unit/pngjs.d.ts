// pngjs (a root devDependency, used by the icon script) ships no types; the
// thumbnail test uses it as an independent PNG decoder, and needs only this.
declare module 'pngjs' {
  export class PNG {
    width: number
    height: number
    data: Buffer
    static sync: { read(buffer: Buffer): PNG }
  }
}
