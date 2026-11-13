export function wait(ms = 240) {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms)
  })
}
