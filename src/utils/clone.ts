/** 复制可持久化的 JSON 数据，同时兼容 Vue 代理及缺少 structuredClone 的浏览器。 */
export function cloneData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
