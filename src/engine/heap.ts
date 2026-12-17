/** Binary min-heap keyed by number, for Dijkstra. */
export class MinHeap<T> {
  private keys: number[] = []
  private items: T[] = []

  get size() {
    return this.items.length
  }

  push(key: number, item: T) {
    this.keys.push(key)
    this.items.push(item)
    let i = this.items.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (this.keys[p] <= this.keys[i]) break
      this.swap(i, p)
      i = p
    }
  }

  pop(): [number, T] | undefined {
    if (!this.items.length) return undefined
    const top: [number, T] = [this.keys[0], this.items[0]]
    const lastKey = this.keys.pop()!
    const lastItem = this.items.pop()!
    if (this.items.length) {
      this.keys[0] = lastKey
      this.items[0] = lastItem
      let i = 0
      for (;;) {
        const l = 2 * i + 1
        const r = l + 1
        let m = i
        if (l < this.keys.length && this.keys[l] < this.keys[m]) m = l
        if (r < this.keys.length && this.keys[r] < this.keys[m]) m = r
        if (m === i) break
        this.swap(i, m)
        i = m
      }
    }
    return top
  }

  private swap(a: number, b: number) {
    ;[this.keys[a], this.keys[b]] = [this.keys[b], this.keys[a]]
    ;[this.items[a], this.items[b]] = [this.items[b], this.items[a]]
  }
}
