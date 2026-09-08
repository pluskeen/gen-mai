// vite.config.js 的测试环境是 'node'，没有浏览器的 localStorage。
// treeStore.js / historyService.js 等核心逻辑直接依赖 localStorage，
// 用这个内存实现挂到 globalThis 上即可复用，无需引入 jsdom。
class MemoryStorage {
  #store = new Map()

  getItem(key) {
    return this.#store.has(key) ? this.#store.get(key) : null
  }

  setItem(key, value) {
    this.#store.set(key, String(value))
  }

  removeItem(key) {
    this.#store.delete(key)
  }

  clear() {
    this.#store.clear()
  }

  get length() {
    return this.#store.size
  }

  key(index) {
    return [...this.#store.keys()][index] ?? null
  }

  keys() {
    return [...this.#store.keys()]
  }
}

// 真实浏览器的 localStorage 支持 Object.keys(localStorage) 枚举所有键
// （authStore.js 的 deleteAccount 用它批量清理 zu_pu_ 前缀的数据），
// 但 MemoryStorage 实例本身没有可枚举的自有属性，需要用 Proxy 补上
// ownKeys/getOwnPropertyDescriptor，让 Object.keys()/for...in 也能工作。
function createEnumerableProxy(storage) {
  return new Proxy(storage, {
    // 私有字段 #store 依赖 this 的类品牌校验；通过 Proxy 调用方法时 this 会
    // 变成 proxy 本身导致校验失败，所以取方法时统一 bind 回真实的 target。
    get(target, prop) {
      // 用 target 作为 receiver（而非默认的 proxy），避免 getter（如 length）
      // 内部访问私有字段时因 this 变成 proxy 而触发品牌校验失败。
      const value = Reflect.get(target, prop, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
    ownKeys(target) {
      return target.keys()
    },
    getOwnPropertyDescriptor(target, prop) {
      if (typeof prop === 'string' && target.keys().includes(prop)) {
        return { enumerable: true, configurable: true, value: target.getItem(prop) }
      }
      return Reflect.getOwnPropertyDescriptor(target, prop)
    },
  })
}

const MOCK_MARKER = Symbol.for('zupu.localStorageMock')

/** 确保 globalThis.localStorage 可用；已存在则直接复用（避免重复安装） */
export function installLocalStorageMock() {
  if (typeof globalThis.localStorage === 'undefined' || !globalThis.localStorage?.[MOCK_MARKER]) {
    const storage = new MemoryStorage()
    storage[MOCK_MARKER] = true
    globalThis.localStorage = createEnumerableProxy(storage)
  }
  return globalThis.localStorage
}
