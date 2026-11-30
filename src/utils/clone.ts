/** Vue 响应式代理不能直接 structuredClone。 */
export function cloneData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
