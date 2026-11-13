/** 复制演示数据。页面上的对象可能是响应式代理，不能直接 structuredClone。 */
export function cloneData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
